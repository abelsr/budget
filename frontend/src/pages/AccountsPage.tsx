import { useState } from "react"
import { CalendarClock, ChevronRight, CreditCard, Landmark, PiggyBank, Plus, Wallet } from "lucide-react"

import { InstalmentPlanSheet } from "@/components/InstalmentPlanSheets"
import { AccountFormSheet } from "@/components/AccountFormSheet"
import { AccountCard } from "@/components/AccountCard"
import { Card, EmptyState, PageHeader } from "@/components/ui/surface"
import { formatMoney } from "@/lib/format"
import { useAccounts, useInstalmentPlans } from "@/lib/queries"
import type { Account, AccountKind, InstalmentPlan } from "@/lib/types"

const kindMeta: Record<AccountKind, { label: string; icon: typeof Wallet }> = {
  cash: { label: "Efectivo", icon: Wallet },
  debit: { label: "Débito", icon: Landmark },
  credit: { label: "Crédito", icon: CreditCard },
  savings: { label: "Ahorro", icon: PiggyBank },
}

/** Cuentas del hogar con sus saldos. */
export function AccountsPage() {
  const { data: accounts = [] } = useAccounts()
  const sharedAccounts = accounts.filter((account) => !account.isPersonal)
  const personalAccounts = accounts.filter((account) => account.isPersonal)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<Account | undefined>()

  function openCreate() {
    setEditingAccount(undefined)
    setSheetOpen(true)
  }

  function openEdit(account: Account) {
    setEditingAccount(account)
    setSheetOpen(true)
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4 lg:max-w-4xl">
      <PageHeader
        title="Cuentas"
        action={
          // Etiqueta explícita: el "+" flotante global registra movimientos, no cuentas.
          <button
            type="button"
            onClick={openCreate}
            className="pressable flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground"
          >
            <Plus size={16} strokeWidth={2.5} aria-hidden="true" />
            Nueva cuenta
          </button>
        }
      />

      {accounts.length === 0 ? (
        <Card className="flex min-h-[calc(100dvh-12rem)] flex-col items-center justify-center md:min-h-[calc(100dvh-14rem)]">
          <EmptyState
            icon={<Wallet size={26} />}
            title="Sin cuentas"
            hint="Una cuenta es dónde vive tu dinero: efectivo, débito, crédito o ahorro. Crea la primera para empezar a registrar."
            action={
              <button
                onClick={openCreate}
                className="pressable rounded-full bg-primary px-5 py-2.5 text-[14px] font-semibold text-primary-foreground"
              >
                Crear cuenta
              </button>
            }
          />
        </Card>
      ) : (
        <>
          <SummaryCard accounts={sharedAccounts} />
          <div className="space-y-6">
            <AccountSection title="Del hogar" accounts={sharedAccounts} onEdit={openEdit} />
            <AccountSection title="Personales" accounts={personalAccounts} onEdit={openEdit} empty="Crea una cuenta personal para llevarla en privado." />
          </div>
        </>
      )}

      <AccountFormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        account={editingAccount}
      />
    </div>
  )
}

/** Total del hogar separado en lo disponible y lo que se debe en tarjetas. */
function SummaryCard({ accounts }: { accounts: Account[] }) {
  const total = accounts.reduce((sum, account) => sum + account.balance, 0)
  const available = accounts.filter((account) => account.kind !== "credit").reduce((sum, account) => sum + account.balance, 0)
  const cardDebt = accounts.filter((account) => account.kind === "credit").reduce((sum, account) => sum + Math.min(0, account.balance), 0)
  return (
    <Card className="p-4 sm:p-5">
      <p className="text-[12px] font-medium text-muted-foreground">Saldo del hogar</p>
      <p className={`tnum mt-1 text-[30px] leading-none font-semibold tracking-tight ${total < 0 ? "text-expense" : ""}`}>{formatMoney(total)}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-secondary px-3 py-2.5">
          <p className="text-[11px] font-medium text-muted-foreground">Disponible</p>
          <p className="tnum mt-1 truncate text-[16px] font-semibold">{formatMoney(available)}</p>
        </div>
        <div className="rounded-xl bg-secondary px-3 py-2.5">
          <p className="text-[11px] font-medium text-muted-foreground">Deuda en tarjetas</p>
          <p className={`tnum mt-1 truncate text-[16px] font-semibold ${cardDebt < 0 ? "text-expense" : ""}`}>{formatMoney(cardDebt)}</p>
        </div>
      </div>
    </Card>
  )
}

function AccountSection({ title, accounts, onEdit, empty }: { title: string; accounts: Account[]; onEdit: (account: Account) => void; empty?: string }) {
  const { data: plans = [] } = useInstalmentPlans()
  const [planSheetPlanId, setPlanSheetPlanId] = useState<string | null>(null)
  // Con tarjeta definida → widget tipo wallet; sin ella, una fila compacta.
  const cards = accounts.filter((account) => account.lastFour)
  const others = accounts.filter((account) => !account.lastFour)
  const plansFor = (account: Account) => plans.filter((plan) => plan.accountId === account.id)

  return (
    <section>
      <h2 className="mb-2 px-1 text-[13px] font-semibold text-muted-foreground">{title}</h2>
      {accounts.length === 0 ? (
        <p className="rounded-[1.25rem] border border-dashed border-border px-4 py-5 text-[13px] text-muted-foreground">{empty ?? "Aún no hay cuentas compartidas."}</p>
      ) : (
        <div className="space-y-4">
          {cards.length > 0 && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {cards.map((account) => (
                <div key={account.id} className="flex flex-col gap-1.5">
                  <AccountCard account={account} onClick={() => onEdit(account)} />
                  <CreditDetails account={account} plans={plansFor(account)} onOpenPlan={setPlanSheetPlanId} />
                </div>
              ))}
            </div>
          )}
          {others.length > 0 && (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-border">
                {others.map((account) => (
                  <li key={account.id}>
                    <AccountRow account={account} onClick={() => onEdit(account)} />
                    {account.kind === "credit" && <div className="px-4 pb-3"><CreditDetails account={account} plans={plansFor(account)} onOpenPlan={setPlanSheetPlanId} /></div>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
      <InstalmentPlanSheet
        open={planSheetPlanId !== null}
        onOpenChange={(open) => {
          if (!open) setPlanSheetPlanId(null)
        }}
        planId={planSheetPlanId}
      />
    </section>
  )
}

function AccountRow({ account, onClick }: { account: Account; onClick: () => void }) {
  const meta = kindMeta[account.kind]
  const Icon = meta.icon
  // El tipo sólo aporta si no es literalmente el nombre.
  const detail = [account.bank, account.name !== meta.label ? meta.label : null].filter(Boolean).join(" · ")
  return (
    <button type="button" onClick={onClick} className="pressable flex w-full min-w-0 items-center gap-3 px-4 py-3.5 text-left hover:bg-secondary/50">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
        <Icon size={18} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[15px] font-medium">{account.name}</span>
          {account.isPersonal && <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">Personal</span>}
        </span>
        {detail && <span className="block truncate text-[12px] text-muted-foreground">{detail}</span>}
      </span>
      <span className={`tnum shrink-0 text-[15px] font-semibold ${account.balance < 0 ? "text-expense" : ""}`}>{formatMoney(account.balance)}</span>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  )
}

/** Fecha de corte/pago y planes MSI de una tarjeta de crédito. */
function CreditDetails({ account, plans, onOpenPlan }: { account: Account; plans: InstalmentPlan[]; onOpenPlan: (id: string) => void }) {
  return (
    <>
      {account.kind === "credit" && account.statementDay != null && account.nextPaymentDueDate != null && (
        <p className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground">
          <CalendarClock size={12} aria-hidden="true" />
          Corte {account.statementDay} · Pago {new Date(`${account.nextPaymentDueDate}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short" })}
        </p>
      )}
      {plans.map((plan) => (
        <button
          key={plan.id}
          type="button"
          onClick={() => onOpenPlan(plan.id)}
          aria-label={`Ver plan MSI de ${account.name}`}
          className="pressable flex items-center justify-between rounded-xl bg-primary/8 px-3 py-2 text-[12px] font-medium text-primary"
        >
          <span className="flex items-center gap-1.5">
            <CreditCard size={13} aria-hidden="true" />
            MSI {plan.months} meses{plan.status === "paused" ? " · pausado" : ""}
          </span>
          <span className="tnum">{plan.paidCount}/{plan.months}</span>
        </button>
      ))}
    </>
  )
}
