"""Lazy, idempotent financial alert generation for self-hosted deployments."""

from datetime import date

from sqlalchemy import case, extract, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Account, Alert, Budget, Category, InstalmentPlan, RecurringRule, SavingsGoal, Transaction, TransactionSplit
from app.services.account_balances import account_balance, balance_sums
from app.services.card_calendar import next_statement_date, next_unpaid_due, payment_due_date

OVERDUE_RULE_DAYS = 3
#: How many days before a due date the lead alert fires.
CARD_DUE_LEAD_DAYS = 3
INSTALMENT_DUE_LEAD_DAYS = 3


def _create_once(
    db: Session, *, household_id: str, user_id: str | None, kind: str,
    message: str, payload: dict, dedupe_key: str,
) -> bool:
    """The unique constraint, rather than a prior read, closes concurrent races."""
    try:
        with db.begin_nested():
            db.add(Alert(
                household_id=household_id, user_id=user_id, kind=kind,
                message=message, payload=payload, dedupe_key=dedupe_key,
            ))
            db.flush()
        return True
    except IntegrityError:
        return False


def _effective_budgets(budgets: list[Budget], month: date) -> dict[str, Budget]:
    result = {budget.category_id: budget for budget in budgets if budget.month is None}
    result.update({budget.category_id: budget for budget in budgets if budget.month == month})
    return result


def _budget_spend(db: Session, household_id: str, category_ids: list[str], today: date) -> dict[str, float]:
    if not category_ids:
        return {}
    filters = (
        Transaction.household_id == household_id,
        Transaction.deleted_at.is_(None),
        Account.owner_id.is_(None),
        Transaction.type == "expense",
        extract("year", Transaction.date) == today.year,
        extract("month", Transaction.date) == today.month,
    )
    simple = db.execute(
        select(Transaction.category_id, func.sum(Transaction.amount))
        .join(Account)
        .where(*filters, Transaction.is_split.is_(False), Transaction.category_id.in_(category_ids))
        .group_by(Transaction.category_id)
    ).all()
    split = db.execute(
        select(TransactionSplit.category_id, func.sum(TransactionSplit.amount))
        .join(Transaction, Transaction.id == TransactionSplit.transaction_id)
        .join(Account, Account.id == Transaction.account_id)
        .where(*filters, Transaction.is_split.is_(True), TransactionSplit.category_id.in_(category_ids))
        .group_by(TransactionSplit.category_id)
    ).all()
    amounts: dict[str, float] = {}
    for category_id, amount in [*simple, *split]:
        amounts[category_id] = amounts.get(category_id, 0) + float(amount)
    return amounts


BUDGET_ALERT_KINDS = ("budget_warning", "budget_exceeded")
_LEGACY_CATEGORY_PHRASE = "de esta categoría"


def category_names(db: Session, category_ids: list[str]) -> dict[str, str]:
    if not category_ids:
        return {}
    return dict(db.execute(
        select(Category.id, Category.name).where(Category.id.in_(category_ids))
    ).all())


def present_budget_alerts(db: Session, alerts: list[Alert]) -> list[tuple[Alert, str, dict]]:
    """Prepara las alertas para responder: ``(alerta, mensaje, payload)``.

    - Oculta el ``budget_warning`` de una categoría/mes que ya tiene
      ``budget_exceeded`` (antes se veían las dos).
    - Añade ``category_name`` al payload de las alertas de presupuesto y, en
      las filas antiguas cuyo mensaje decía "de esta categoría", lo sustituye
      por el nombre (sin reescribir la fila guardada).
    """
    exceeded = {
        (alert.payload.get("category_id"), alert.payload.get("month"))
        for alert in alerts if alert.kind == "budget_exceeded"
    }
    budget_alerts = [alert for alert in alerts if alert.kind in BUDGET_ALERT_KINDS]
    names = category_names(db, list({
        alert.payload["category_id"] for alert in budget_alerts
        if isinstance(alert.payload.get("category_id"), str)
    }))
    result = []
    for alert in alerts:
        message, payload = alert.message, alert.payload
        if alert.kind in BUDGET_ALERT_KINDS:
            key = (payload.get("category_id"), payload.get("month"))
            if alert.kind == "budget_warning" and key in exceeded:
                continue
            name = payload.get("category_name") or names.get(payload.get("category_id"))
            if name:
                payload = {**payload, "category_name": name}
                message = message.replace(_LEGACY_CATEGORY_PHRASE, f'de "{name}"')
        result.append((alert, message, payload))
    return result


def generate_alerts(db: Session, household_id: str, today: date | None = None) -> int:
    """Persist newly applicable alerts and return how many were created."""
    today = today or date.today()
    created = 0
    month = today.replace(day=1)

    budgets = db.scalars(select(Budget).where(Budget.household_id == household_id)).all()
    effective = _effective_budgets(budgets, month)
    spent = _budget_spend(db, household_id, list(effective), today)
    names = category_names(db, list(effective))
    for category_id, budget in effective.items():
        amount = float(budget.amount)
        if amount <= 0:
            continue
        percentage = spent.get(category_id, 0) / amount * 100
        period = month.isoformat()
        name = names.get(category_id, "esta categoría")
        payload = {"category_id": category_id, "category_name": name, "month": period}
        # "Superó" reemplaza a "ya alcanzó": al pasar del 100% no se crea el
        # aviso del 75%, y si ya existía, list_alerts lo oculta.
        if percentage >= 100:
            if _create_once(
                db, household_id=household_id, user_id=None, kind="budget_exceeded",
                message=f"El presupuesto de \"{name}\" superó su límite ({percentage:.0f}%).",
                payload=payload,
                dedupe_key=f"budget_exceeded:{category_id}:{period}",
            ):
                created += 1
        elif percentage >= 75 and _create_once(
            db, household_id=household_id, user_id=None, kind="budget_warning",
            message=f"El presupuesto de \"{name}\" ya alcanzó {percentage:.0f}%.",
            payload=payload,
            dedupe_key=f"budget_warning:{category_id}:{period}",
        ):
            created += 1

    overdue_before = today.fromordinal(today.toordinal() - OVERDUE_RULE_DAYS)
    rules = db.execute(
        select(RecurringRule, Account.owner_id)
        .join(Account, Account.id == RecurringRule.account_id)
        .where(RecurringRule.household_id == household_id, RecurringRule.active.is_(True), RecurringRule.next_run_date <= overdue_before)
    ).all()
    for rule, owner_id in rules:
        if _create_once(
            db, household_id=household_id, user_id=owner_id, kind="recurring_overdue",
            message=f"Una regla recurrente está vencida desde el {rule.next_run_date.isoformat()}.",
            payload={"recurring_rule_id": rule.id}, dedupe_key=f"recurring_overdue:{rule.id}:{rule.next_run_date.isoformat()}",
        ):
            created += 1

    for account in db.scalars(select(Account).where(
        Account.household_id == household_id, Account.kind == "credit",
        Account.statement_day.is_not(None), Account.payment_due_days.is_not(None),
        Account.owner_id.is_(None),
    )):
        due = payment_due_date(next_statement_date(account.statement_day, today), account.payment_due_days)
        if not (0 <= (due - today).days <= CARD_DUE_LEAD_DAYS):
            continue
        sums = balance_sums(db, household_id, Account.id == account.id).get(account.id, {})
        outstanding = max(0.0, -account_balance(account.opening_balance, sums))
        if _create_once(
            db, household_id=household_id, user_id=None, kind="card_payment_due",
            message=f"El pago de la tarjeta \"{account.name}\" vence el {due.isoformat()} (≈ {outstanding:,.2f}).",
            payload={"account_id": account.id, "due_date": due.isoformat(), "estimated_amount": round(outstanding, 2)},
            dedupe_key=f"card_due:{account.id}:{due.isoformat()}",
        ):
            created += 1

    for plan in db.scalars(select(InstalmentPlan).where(
        InstalmentPlan.household_id == household_id, InstalmentPlan.status == "active",
    )):
        nxt = next_unpaid_due(plan)
        if nxt is None or not (0 <= (nxt[0] - today).days <= INSTALMENT_DUE_LEAD_DAYS):
            continue
        if _create_once(
            db, household_id=household_id, user_id=None, kind="instalment_due",
            message=f"Vence el instalado {plan.paid_count + 1}/{plan.months} ({nxt[1]:,.2f}) el {nxt[0].isoformat()}.",
            payload={"plan_id": plan.id, "source_transaction_id": plan.source_transaction_id, "due_date": nxt[0].isoformat()},
            dedupe_key=f"instalment_due:{plan.id}:{nxt[0].isoformat()}",
        ):
            created += 1

    goals = db.scalars(select(SavingsGoal).where(
        SavingsGoal.household_id == household_id, SavingsGoal.archived.is_(False),
        SavingsGoal.current_amount >= SavingsGoal.target_amount,
    )).all()
    for goal in goals:
        if _create_once(
            db, household_id=household_id, user_id=None, kind="goal_reached",
            message=f"La meta \"{goal.name}\" ya fue alcanzada.", payload={"goal_id": goal.id},
            dedupe_key=f"goal_reached:{goal.id}",
        ):
            created += 1

    balance = func.coalesce(func.sum(case(
        (Transaction.type == "income", Transaction.amount),
        (Transaction.type == "expense", -Transaction.amount),
        (Transaction.transfer_direction == "inflow", Transaction.amount),
        else_=-Transaction.amount,
    )), 0)
    accounts = db.execute(
        select(Account, balance.label("balance"))
        .outerjoin(Transaction, (Transaction.account_id == Account.id) & Transaction.deleted_at.is_(None))
        .where(Account.household_id == household_id)
        .group_by(Account.id)
        .having(Account.opening_balance + balance < 0)
    ).all()
    for account, current_balance in accounts:
        if _create_once(
            db, household_id=household_id, user_id=account.owner_id, kind="negative_balance",
            message=f"La cuenta \"{account.name}\" tiene saldo negativo.",
            payload={"account_id": account.id, "balance": float(current_balance) + float(account.opening_balance)},
            dedupe_key=f"negative_balance:{account.id}",
        ):
            created += 1

    if created:
        db.commit()
    return created
