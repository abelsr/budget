"""MCP tools: what an assistant (Claude, etc.) can read and do in the budget.

Every tool runs as the user who authorized the connection and reuses the
same route functions as the REST API, so household isolation, personal
account privacy and validation are exactly the app's. Write tools need the
``budget:write`` scope (the user can grant read-only on the consent page).
"""

import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager
import datetime as dt
from typing import Annotated, Any, Literal, TypeVar
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from mcp.server.mcpserver import Context, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field, ValidationError
from sqlalchemy.orm import Session

from app.api.routes import accounts as accounts_routes
from app.api.routes import budgets as budgets_routes
from app.api.routes import categories as categories_routes
from app.api.routes import goals as goals_routes
from app.api.routes import recurring as recurring_routes
from app.api.routes import summary as summary_routes
from app.api.routes import transactions as transactions_routes
from app.database import get_db
from app.models import User
from app.schemas.transactions import TransactionCreate
from app.services.oauth import AccessContext

ACCESS_SCOPE_KEY = "budget.access"

mcp = MCPServer(
    name="budget",
    title="Finanzas Familiares",
    instructions=(
        "Household budget of the signed-in user. Amounts are in the household currency "
        "(see get_overview). Months are 'YYYY-MM' and dates 'YYYY-MM-DD'. Categories and "
        "accounts can be given by name or id. Expense amounts are positive numbers. "
        "Call get_overview first to learn the accounts, the currency and today's date. "
        "Before add_transaction or add_transfer, confirm the amount, account and category "
        "with the user unless they were explicit."
    ),
)

_app: FastAPI | None = None
T = TypeVar("T")

READ = ToolAnnotations(readOnlyHint=True, openWorldHint=False)
WRITE = ToolAnnotations(readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False)

Month = Annotated[str | None, Field(description="Month as YYYY-MM; current month when omitted", pattern=r"^\d{4}-\d{2}$")]


def bind_app(app: FastAPI) -> None:
    """Tools open DB sessions through the app's get_db (and its test overrides)."""
    global _app
    _app = app


@contextmanager
def _session() -> Iterator[Session]:
    provider = _app.dependency_overrides.get(get_db, get_db) if _app else get_db
    gen = provider()
    db = next(gen)
    try:
        yield db
    finally:
        gen.close()


def _access(ctx: Context) -> AccessContext:
    request = ctx.request_context.request
    access = getattr(request, "scope", {}).get(ACCESS_SCOPE_KEY) if request is not None else None
    if not isinstance(access, AccessContext):
        raise ToolError("Not authenticated")
    return access


def _run(ctx: Context, fn: Callable[[Session, User], T], *, write: bool = False) -> T:
    access = _access(ctx)
    if write and not access.can_write():
        raise ToolError("This connection is read-only. The user can reconnect and allow writing.")
    with _session() as db:
        user = db.get(User, access.user_id)
        if user is None or user.household_id is None:
            raise ToolError("The user does not belong to a household yet.")
        try:
            return fn(db, user)
        except HTTPException as exc:
            db.rollback()
            detail = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
            raise ToolError(detail) from None
        except ValidationError as exc:
            db.rollback()
            raise ToolError("; ".join(e["msg"] for e in exc.errors())) from None


def _check_month(month: str | None) -> None:
    if month is not None and (not re.fullmatch(r"\d{4}-\d{2}", month) or not 1 <= int(month[5:]) <= 12):
        raise ToolError("month must be YYYY-MM")


class _Names:
    """Id ↔ name lookups for the user's visible categories and accounts."""

    def __init__(self, db: Session, user: User) -> None:
        self.categories = categories_routes.list_categories(db=db, user=user)
        self.accounts = accounts_routes.list_accounts(db=db, user=user)
        self.category_name = {c.id: c.name for c in self.categories}
        self.account_name = {a.id: a.name for a in self.accounts}

    @staticmethod
    def _find(items: list, value: str, label: str, extra: Callable[[Any], bool] = lambda _: True):
        wanted = value.strip().casefold()
        candidates = [i for i in items if extra(i)]
        for item in candidates:
            if item.id == value:
                return item
        exact = [i for i in candidates if i.name.casefold() == wanted]
        if len(exact) == 1:
            return exact[0]
        partial = [i for i in candidates if wanted in i.name.casefold()]
        if len(partial) == 1:
            return partial[0]
        names = ", ".join(sorted(i.name for i in candidates)) or "none"
        problem = "is ambiguous" if len(exact) > 1 or len(partial) > 1 else "was not found"
        raise ToolError(f"{label} '{value}' {problem}. Options: {names}")

    def category(self, value: str, kind: str | None = None):
        return self._find(
            self.categories, value, "Category", lambda c: c.active and (kind is None or c.type == kind)
        )

    def account(self, value: str):
        return self._find(self.accounts, value, "Account")


def _currency(user: User) -> str:
    return user.household.currency_code if user.household else "MXN"


def _tx(tx, names: _Names) -> dict:
    out = {
        "id": tx.id,
        "date": tx.date.isoformat(),
        "type": tx.type,
        "amount": tx.amount,
        "category": names.category_name.get(tx.category_id) if tx.category_id else None,
        "account": names.account_name.get(tx.account_id, tx.account_id),
        "note": tx.note,
        "author": tx.author_name,
    }
    if tx.type == "transfer":
        out["direction"] = tx.transfer_direction
        out["counterpartyAccount"] = tx.counterparty_account_name
    if tx.is_split:
        out["splits"] = [{"category": names.category_name.get(s.category_id), "amount": s.amount} for s in tx.splits]
    return out


# ------------------------------------------------------------------ read --
@mcp.tool(annotations=READ)
def get_overview(ctx: Context) -> dict:
    """Household name, currency, today's date, accounts with balances and this month's totals."""

    def run(db: Session, user: User) -> dict:
        names = _Names(db, user)
        month = summary_routes.get_month_summary(db=db, user=user, month=None)
        return {
            "household": user.household.name if user.household else None,
            "user": user.name,
            "currency": _currency(user),
            "today": dt.date.today().isoformat(),
            "accounts": [
                {"name": a.name, "kind": a.kind, "balance": a.balance, "personal": a.is_personal}
                for a in names.accounts
            ],
            "thisMonth": {"income": month.income, "expense": month.expense, "net": round(month.income - month.expense, 2)},
        }

    return _run(ctx, run)


@mcp.tool(annotations=READ)
def list_accounts(ctx: Context) -> list[dict]:
    """Accounts the user can see, with current balance. Credit cards include statement and payment due dates."""

    def run(db: Session, user: User) -> list[dict]:
        return [
            {
                "id": a.id,
                "name": a.name,
                "kind": a.kind,
                "balance": a.balance,
                "bank": a.bank,
                "personal": a.is_personal,
                "nextStatementDate": a.next_statement_date,
                "nextPaymentDueDate": a.next_payment_due_date,
            }
            for a in accounts_routes.list_accounts(db=db, user=user)
        ]

    return _run(ctx, run)


@mcp.tool(annotations=READ)
def list_categories(
    ctx: Context,
    type: Annotated[Literal["expense", "income"] | None, Field(description="Only this kind")] = None,
) -> list[dict]:
    """Active categories of the household (name, id and whether they are for expenses or income)."""

    def run(db: Session, user: User) -> list[dict]:
        return [
            {"id": c.id, "name": c.name, "type": c.type}
            for c in categories_routes.list_categories(db=db, user=user)
            if c.active and (type is None or c.type == type)
        ]

    return _run(ctx, run)


@mcp.tool(annotations=READ)
def get_month_summary(ctx: Context, month: Month = None) -> dict:
    """Income, expenses and spending by category for one month (shared accounts only, like the dashboard)."""
    _check_month(month)

    def run(db: Session, user: User) -> dict:
        names = _Names(db, user)
        summary = summary_routes.get_month_summary(db=db, user=user, month=month)
        total = summary.expense or 1
        return {
            "month": month or dt.date.today().strftime("%Y-%m"),
            "currency": _currency(user),
            "income": summary.income,
            "expense": summary.expense,
            "net": round(summary.income - summary.expense, 2),
            "byCategory": [
                {
                    "category": names.category_name.get(c.category_id, "Sin categoría"),
                    "total": c.total,
                    "share": round(c.total / total * 100, 1),
                }
                for c in summary.by_category
            ],
        }

    return _run(ctx, run)


@mcp.tool(annotations=READ)
def get_monthly_trend(
    ctx: Context,
    from_month: Annotated[str, Field(description="First month, YYYY-MM", pattern=r"^\d{4}-\d{2}$")],
    to_month: Annotated[str, Field(description="Last month, YYYY-MM (inclusive)", pattern=r"^\d{4}-\d{2}$")],
) -> dict:
    """Income, expense and net per month over a range (at most 24 months), plus spending by category for the range."""
    _check_month(from_month)
    _check_month(to_month)
    start = dt.date(int(from_month[:4]), int(from_month[5:]), 1)
    end_month = dt.date(int(to_month[:4]), int(to_month[5:]), 1)
    if (end_month.year - start.year) * 12 + end_month.month - start.month >= 24:
        raise ToolError("The range can cover at most 24 months")
    end = dt.date(end_month.year + 1, 1, 1) if end_month.month == 12 else dt.date(end_month.year, end_month.month + 1, 1)
    end = dt.date.fromordinal(end.toordinal() - 1)

    def run(db: Session, user: User) -> dict:
        names = _Names(db, user)
        report = summary_routes.get_range_summary(db=db, user=user, from_date=start, to_date=end)
        return {
            "currency": _currency(user),
            "monthly": [m.model_dump() for m in report.monthly],
            "byCategory": [
                {"category": names.category_name.get(c.category_id, "Sin categoría"), "total": c.total}
                for c in report.by_category
            ],
        }

    return _run(ctx, run)


@mcp.tool(annotations=READ)
def search_transactions(
    ctx: Context,
    month: Month = None,
    from_date: Annotated[dt.date | None, Field(description="From this date (YYYY-MM-DD); not with month")] = None,
    to_date: Annotated[dt.date | None, Field(description="Up to this date (YYYY-MM-DD), inclusive; not with month")] = None,
    text: Annotated[str | None, Field(description="Text contained in the note", max_length=200)] = None,
    category: Annotated[str | None, Field(description="Category name or id")] = None,
    account: Annotated[str | None, Field(description="Account name or id")] = None,
    type: Annotated[Literal["expense", "income", "transfer"] | None, Field(description="Only this type")] = None,
    limit: Annotated[int, Field(ge=1, le=200)] = 50,
    offset: Annotated[int, Field(ge=0)] = 0,
) -> dict:
    """Transactions, newest first. Without filters returns the latest ones. Transfers are only included with type='transfer'."""
    _check_month(month)

    def run(db: Session, user: User) -> dict:
        names = _Names(db, user)
        rows = transactions_routes.list_transactions(
            db=db,
            user=user,
            limit=limit,
            offset=offset,
            month=month,
            q=text,
            category_id=names.category(category).id if category else None,
            account_id=names.account(account).id if account else None,
            member_id=None,
            transaction_type=type,
            include_transfers=False,
            from_date=from_date,
            to_date=to_date,
        )
        return {
            "currency": _currency(user),
            "count": len(rows),
            "hasMore": len(rows) == limit,
            "transactions": [_tx(tx, names) for tx in rows],
        }

    return _run(ctx, run)


@mcp.tool(annotations=READ)
def get_budget_status(ctx: Context, month: Month = None) -> dict:
    """Monthly budgets by category: amount budgeted, available (with rollover), spent and percentage used."""
    _check_month(month)

    def run(db: Session, user: User) -> dict:
        names = _Names(db, user)
        rows = budgets_routes.get_budgets_status(db=db, user=user, month=month)
        return {
            "month": month or dt.date.today().strftime("%Y-%m"),
            "currency": _currency(user),
            "budgets": [
                {
                    "category": names.category_name.get(b.category_id, b.category_id),
                    "budget": b.budget,
                    "available": b.available,
                    "spent": b.spent,
                    "percentage": b.percentage,
                }
                for b in rows
            ],
        }

    return _run(ctx, run)


@mcp.tool(annotations=READ)
def list_savings_goals(ctx: Context) -> list[dict]:
    """Savings goals with progress, target date and the monthly contribution needed to reach them."""

    def run(db: Session, user: User) -> list[dict]:
        return [
            {
                "name": g.name,
                "target": g.target_amount,
                "saved": g.current_amount,
                "remaining": g.remaining,
                "progressPct": g.progress_pct,
                "targetDate": g.target_date.isoformat() if g.target_date else None,
                "completed": g.is_completed,
                "planStatus": g.plan_status,
                "requiredMonthlyContribution": g.required_monthly_contribution,
            }
            for g in goals_routes.list_goals(db=db, user=user)
            if not g.archived
        ]

    return _run(ctx, run)


@mcp.tool(annotations=READ)
def list_recurring(ctx: Context) -> list[dict]:
    """Recurring income and expenses (subscriptions, rent, salary…) with their frequency and next date."""

    def run(db: Session, user: User) -> list[dict]:
        names = _Names(db, user)
        return [
            {
                "type": r.type,
                "amount": r.amount,
                "category": names.category_name.get(r.category_id),
                "account": names.account_name.get(r.account_id),
                "frequency": r.frequency,
                "nextDate": r.next_run_date.isoformat(),
                "note": r.note,
            }
            for r in recurring_routes.list_rules(db=db, user=user)
            if r.active
        ]

    return _run(ctx, run)


# ----------------------------------------------------------------- write --
@mcp.tool(annotations=WRITE)
def add_transaction(
    ctx: Context,
    type: Annotated[Literal["expense", "income"], Field(description="expense or income")],
    amount: Annotated[float, Field(gt=0, description="Positive amount in the household currency")],
    category: Annotated[str, Field(description="Category name or id (must match the type)")],
    account: Annotated[str, Field(description="Account name or id")],
    date: Annotated[dt.date | None, Field(description="YYYY-MM-DD; today when omitted")] = None,
    note: Annotated[str | None, Field(description="Short description, e.g. the merchant", max_length=500)] = None,
) -> dict:
    """Record an expense or an income."""

    def run(db: Session, user: User) -> dict:
        names = _Names(db, user)
        payload = TransactionCreate(
            client_id=uuid4(),
            type=type,
            amount=amount,
            category_id=names.category(category, type).id,
            account_id=names.account(account).id,
            date=date or dt.date.today(),
            note=note,
        )
        tx = transactions_routes.create_transaction(payload=payload, db=db, user=user)
        return {"created": _tx(tx, names), "currency": _currency(user)}

    return _run(ctx, run, write=True)


@mcp.tool(annotations=WRITE)
def add_transfer(
    ctx: Context,
    amount: Annotated[float, Field(gt=0, description="Positive amount")],
    from_account: Annotated[str, Field(description="Source account name or id")],
    to_account: Annotated[str, Field(description="Destination account name or id (e.g. a credit card to pay it)")],
    date: Annotated[dt.date | None, Field(description="YYYY-MM-DD; today when omitted")] = None,
    note: Annotated[str | None, Field(max_length=500)] = None,
) -> dict:
    """Move money between two accounts, e.g. paying a credit card from a debit account."""

    def run(db: Session, user: User) -> dict:
        names = _Names(db, user)
        payload = TransactionCreate(
            client_id=uuid4(),
            type="transfer",
            amount=amount,
            source_account_id=names.account(from_account).id,
            destination_account_id=names.account(to_account).id,
            date=date or dt.date.today(),
            note=note,
        )
        tx = transactions_routes.create_transaction(payload=payload, db=db, user=user)
        return {"created": _tx(tx, names), "currency": _currency(user)}

    return _run(ctx, run, write=True)
