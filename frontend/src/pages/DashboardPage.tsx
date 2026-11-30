import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { motion } from "motion/react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CreditCard,
  Eye,
  EyeOff,
  Landmark,
  MoreHorizontal,
  Plus,
  PiggyBank,
  X,
  Wallet,
} from "lucide-react"

import { TicketScannerButton } from "@/components/TicketScanner"
import { useQuickAdd } from "@/components/AddTransactionSheet"
import { BudgetBar } from "@/components/BudgetBar"
import { BudgetFormSheet } from "@/components/BudgetFormSheet"
import { TransactionItem } from "@/components/TransactionItem"
import { CategoryIcon } from "@/components/CategoryIcon"
import { SavingsGoalContributionSheet, SavingsGoalFormSheet } from "@/components/SavingsGoalSheets"
import { useAuth } from "@/lib/auth"
import { CHART_OTHER, CHART_PALETTE_LIGHT, seriesColor } from "@/lib/chart-colors"
import { formatMoney, formatMoneyCompact, formatShortDate, formatWeekdayShort, monthLabel, toISODate } from "@/lib/format"
import {
  useAccounts,
  useBudgetsStatus,
  useCategories,
  useForecast,
  useHousehold,
  useMembers,
  useMonthSummary,
  useRangeSummary,
  useTransactions,
  useUpdateGoal,
  type RangeSummary,
} from "@/lib/queries"
import { useTheme } from "@/lib/theme"
import type { Account, Budget, BudgetStatus, Category, Forecast, Member, SavingsGoal, Transaction } from "@/lib/types"

const kindIcon = { cash: Wallet, debit: Landmark, credit: CreditCard, savings: PiggyBank }
const kindLabel = { cash: "Efectivo", debit: "Débito", credit: "Crédito", savings: "Ahorro" }
const MAX_SLICES = 4
const MAX_UPCOMING_ROWS = 4
const ANALYTICS_MONTHS = 6
const DISMISSED_GOAL_CELEBRATIONS_KEY = "ff-dismissed-goal-celebrations"
const BALANCES_VISIBLE_KEY = "ff-balances-visible"

const container = {
  hidden: {},
  show: { transition: { staggerChildren: 0.04 } },
}
const item = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.25 } },
}

export function DashboardPage() {
  const [balancesVisible, setBalancesVisible] = useBalancesVisible()
  const { session } = useAuth()
  const { data: household } = useHousehold()
  const { data: accounts = [] } = useAccounts()
  const { data: categories = [] } = useCategories()
  const { data: members = [] } = useMembers()
  const { data: transactions = [] } = useTransactions()
  const { data: summary } = useMonthSummary()
  const { data: budgetStatuses = [] } = useBudgetsStatus()
  const { data: forecast } = useForecast()
  const slices = useSlices(summary?.byCategory, categories)
  const concealed = !balancesVisible

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="flex flex-col gap-3 lg:gap-4">
      <motion.header variants={item} className="px-1">
        <p className="text-[13px] font-medium text-muted-foreground">{monthLabel()}</p>
        <h1 className="mt-0.5 text-[26px] leading-tight font-semibold tracking-[-0.02em]">Hola, {firstName(session?.name) || "de nuevo"}</h1>
      </motion.header>

      <div className="grid gap-3 lg:grid-cols-12 lg:gap-4">
        <div className="flex min-w-0 flex-col gap-3 lg:col-span-5 lg:gap-4">
          <BalanceCard accounts={accounts} householdName={household?.name} visible={balancesVisible} onVisibilityChange={() => setBalancesVisible(!balancesVisible)} />
          <QuickActions />
        </div>
        <div className="min-w-0 lg:col-span-7"><SpendingCard expense={summary?.expense ?? 0} slices={slices} statuses={budgetStatuses} concealed={concealed} /></div>

        <div className="min-w-0 lg:col-span-7"><AnalyticsCard concealed={concealed} /></div>
        <div className="min-w-0 lg:col-span-5"><AccountsCard accounts={accounts} concealed={concealed} /></div>

        <div className="min-w-0 lg:col-span-5"><RecentCard transactions={transactions} categories={categories} accounts={accounts} members={members} concealed={concealed} /></div>
        <div className="min-w-0 lg:col-span-7"><ForecastCard forecast={forecast} concealed={concealed} /></div>
      </div>
    </motion.div>
  )
}

/** Balance visibility survives reloads; storage failures fall back to visible. */
function useBalancesVisible(): [boolean, (visible: boolean) => void] {
  const [visible, setVisible] = useState(() => {
    try {
      return localStorage.getItem(BALANCES_VISIBLE_KEY) !== "false"
    } catch {
      return true
    }
  })
  function update(next: boolean) {
    setVisible(next)
    try {
      localStorage.setItem(BALANCES_VISIBLE_KEY, String(next))
    } catch {
      // Private browsing: keep the in-memory value only.
    }
  }
  return [visible, update]
}

export function BudgetsCard({ budgets, categories, concealed }: { budgets: Budget[]; categories: Category[]; concealed: boolean }) {
  const [month, setMonth] = useState(currentMonth())
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Budget | undefined>()
  const { data: statuses = [] } = useBudgetsStatus(month)
  const monthName = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric" }).format(new Date(`${month}-01T12:00:00`))
  function edit(budget?: Budget) { setEditing(budget); setFormOpen(true) }
  function effectiveBudget(categoryId: string) { return budgets.find((budget) => budget.categoryId === categoryId && budget.month?.slice(0, 7) === month) ?? budgets.find((budget) => budget.categoryId === categoryId && budget.month === null) }
  return <motion.section variants={item} className="dashboard-card p-3.5 lg:p-4">
    <div className="flex items-start justify-between gap-3"><div><h2 className="text-[13px] font-semibold">Presupuestos</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Límites y disponibilidad por categoría.</p></div><button onClick={() => edit()} className="pressable flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-label="Crear presupuesto"><Plus size={17} /></button></div>
    <div className="mt-3 flex items-center justify-between gap-3"><p className="capitalize text-[12px] font-medium">{monthName}</p><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="rounded-lg bg-secondary px-2 py-1 text-[11px] outline-none" aria-label="Mes de presupuestos" /></div>
    {statuses.length === 0 ? <button onClick={() => edit()} className="mt-4 w-full rounded-2xl border border-dashed border-border px-4 py-5 text-left text-[13px] text-muted-foreground">Crea un presupuesto para saber cuánto llevas gastado.</button> : <ul className="mt-4 space-y-3">{statuses.map((status) => <BudgetRow key={status.categoryId} status={status} category={categories.find((category) => category.id === status.categoryId)} budget={effectiveBudget(status.categoryId)} concealed={concealed} onEdit={edit} />)}</ul>}
    <BudgetFormSheet open={formOpen} onOpenChange={setFormOpen} budget={editing} defaultMonth={month} />
  </motion.section>
}

function BudgetRow({ status, category, budget, concealed, onEdit }: { status: BudgetStatus; category?: Category; budget?: Budget; concealed: boolean; onEdit: (budget?: Budget) => void }) {
  const carries = status.available > status.budget
  return <li><button type="button" onClick={() => onEdit(budget)} className="w-full rounded-xl text-left focus-visible:outline-2 focus-visible:outline-primary"><div className="mb-1.5 flex items-center justify-between gap-3"><span className="flex min-w-0 items-center gap-2"><CategoryIcon icon={category?.icon ?? "tag"} color={category?.color ?? "#64748b"} size={14} className="size-6" /><span className="truncate text-[12px] font-medium">{category?.name ?? "Categoría"}</span></span><span className="tnum shrink-0 text-[11px] text-muted-foreground">{concealed ? "••••" : `${formatMoney(status.spent)} de ${formatMoney(status.available)}`}</span></div><BudgetBar percentage={status.percentage} />{carries && <p className="mt-1 text-[10px] text-muted-foreground">Incluye {concealed ? "••••" : formatMoney(status.available - status.budget)} acumulados.</p>}</button></li>
}

function currentMonth() { const today = new Date(); return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}` }

function firstName(name?: string) {
  return name?.trim().split(/\s+/)[0] || ""
}

function maskedMoney(amount: number, concealed: boolean) {
  return concealed ? "••••••" : formatMoney(amount)
}

/** Large money figure with the cents dimmed ("$13,984" + ".73"). */
function HeroMoney({ amount, concealed, className = "" }: { amount: number; concealed: boolean; className?: string }) {
  if (concealed) return <span className={`tnum ${className}`}>••••••••</span>
  const text = formatMoney(amount)
  const dot = text.lastIndexOf(".")
  return <span className={`tnum ${className}`}>{dot === -1 ? text : <>{text.slice(0, dot)}<span className="money-cents">{text.slice(dot)}</span></>}</span>
}

function BalanceCard({ accounts, householdName, visible, onVisibilityChange }: { accounts: Account[]; householdName?: string; visible: boolean; onVisibilityChange: () => void }) {
  const shared = accounts.filter((account) => !account.isPersonal)
  const householdTotal = shared.reduce((sum, account) => sum + account.balance, 0)
  const personalTotal = accounts.reduce((sum, account) => sum + account.balance, 0)
  const cards = accounts.filter((account) => account.kind === "credit" && account.lastFour)

  return (
    <motion.section variants={item} className="hero-card flex min-h-44 flex-col p-5 lg:min-h-48">
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-white/75">Saldo del hogar</p>
          <p className="mt-1.5 truncate text-[34px] font-semibold leading-none tracking-tight lg:text-[36px]">
            <HeroMoney amount={householdTotal} concealed={!visible} />
          </p>
        </div>
        <button type="button" onClick={onVisibilityChange} aria-label={visible ? "Ocultar saldos" : "Mostrar saldos"} aria-pressed={!visible} className="pressable -mr-1.5 -mt-1.5 flex size-10 shrink-0 items-center justify-center rounded-full text-white/85 hover:bg-white/10">
          {visible ? <Eye size={18} /> : <EyeOff size={18} />}
        </button>
      </div>
      {accounts.some((account) => account.isPersonal) && <p className="tnum relative mt-2 text-[12px] text-white/75">Incluyendo tus cuentas: {visible ? formatMoney(personalTotal) : "••••••••"}</p>}
      <div className="relative mt-auto flex items-end justify-between gap-3 pt-6">
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-white/60">Hogar</p>
          <p className="truncate text-[14px] font-semibold tracking-wide">{householdName ?? "…"}</p>
        </div>
        <p className="tnum shrink-0 text-[12px] text-white/75">
          {cards.length > 0 ? cards.slice(0, 2).map((card) => `•••• ${card.lastFour}`).join("  ") : `${shared.length} ${shared.length === 1 ? "cuenta" : "cuentas"}`}
        </p>
      </div>
    </motion.section>
  )
}

function QuickActions() {
  const openQuickAdd = useQuickAdd()
  const actions = [
    { label: "Gasto", icon: ArrowUpRight, type: "expense" as const },
    { label: "Ingreso", icon: ArrowDownLeft, type: "income" as const },
    { label: "Transferir", icon: ArrowLeftRight, type: "transfer" as const },
  ]
  return (
    <motion.nav variants={item} aria-label="Acciones rápidas" className="grid grid-cols-4 gap-2">
      {actions.map(({ label, icon: Icon, type }) => (
        <button key={type} type="button" onClick={() => openQuickAdd(type)} className="quick-action pressable">
          <Icon size={20} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
      <TicketScannerButton variant="action" />
    </motion.nav>
  )
}

/** Month spend split by category, daily pace, and how much of the budgets is used. */
function SpendingCard({ expense, slices, statuses, concealed }: { expense: number; slices: Slice[]; statuses: BudgetStatus[]; concealed: boolean }) {
  const today = new Date()
  const dailyAverage = expense / today.getDate()
  const budgeted = statuses.reduce((sum, status) => sum + status.available, 0)
  const spentInBudgets = statuses.reduce((sum, status) => sum + status.spent, 0)
  const budgetShare = budgeted > 0 ? Math.round((spentInBudgets / budgeted) * 100) : null
  const budgetTone = budgetShare === null ? "" : budgetShare >= 100 ? "text-expense" : budgetShare >= 80 ? "text-warning" : "text-income"
  return (
    <motion.section variants={item} className="dashboard-card flex h-full flex-col p-4 lg:p-5">
      <CardHeading title="Gasto del mes" href="/app/reportes" label="Ver reporte" />
      <div className="mt-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <HeroMoney amount={expense} concealed={concealed} className="text-[28px] font-semibold leading-none tracking-tight" />
        <span className="tnum text-[13px] text-muted-foreground">{concealed ? "" : `≈ ${formatMoney(dailyAverage)} / día`}</span>
      </div>
      {slices.length === 0 ? (
        <p className="mt-4 text-[13px] text-muted-foreground">Registra un gasto y aquí verás en qué se va tu dinero.</p>
      ) : (
        <>
          <div className="mt-4 flex h-3 gap-1" role="img" aria-label={`Reparto del gasto: ${slices.map((slice) => `${slice.name} ${Math.round(slice.share * 100)}%`).join(", ")}`}>
            {slices.map((slice) => <span key={slice.id} className="h-full min-w-1.5 rounded-full" style={{ flexGrow: slice.share, backgroundColor: slice.color }} />)}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5">
            {slices.map((slice) => (
              <li key={slice.id} className="flex min-w-0 items-center gap-2 text-[12px]">
                <span className="h-3.5 w-1 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{slice.name}</span>
                <span className="tnum shrink-0 font-medium">{concealed ? "••••" : formatMoneyCompact(slice.total)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-auto pt-4">
        {budgetShare === null ? (
          <Link to="/app/presupuestos" className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2.5 text-[12px] font-medium">
            <span>Define presupuestos para medir tu ritmo</span>
            <Plus size={15} aria-hidden="true" />
          </Link>
        ) : (
          <Link to="/app/presupuestos" className="flex items-center justify-between gap-3 rounded-xl bg-secondary px-3 py-2.5 text-[12px]">
            <span className="text-muted-foreground">Presupuestos usados</span>
            <span className="tnum font-semibold">
              {concealed ? "••••" : `${formatMoneyCompact(spentInBudgets)} de ${formatMoneyCompact(budgeted)}`}
              <span className={`ml-2 ${budgetTone}`}>{budgetShare}%</span>
            </span>
          </Link>
        )}
      </div>
    </motion.section>
  )
}

/** Income vs expenses for the last six months, from the server-side range summary. */
function AnalyticsCard({ concealed }: { concealed: boolean }) {
  const [from, to] = useMemo(() => {
    const now = new Date()
    return [toISODate(new Date(now.getFullYear(), now.getMonth() - (ANALYTICS_MONTHS - 1), 1)), toISODate(now)]
  }, [])
  const { data, isLoading, isError } = useRangeSummary(from, to)
  const rows = useMemo(() => analyticsRows(data), [data])
  const current = rows[rows.length - 1]
  const net = current ? current.income - current.expense : 0
  return (
    <motion.section variants={item} className="dashboard-card flex h-full flex-col p-4 lg:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">Ingresos vs gastos</h2>
        <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-medium text-muted-foreground">Últimos {ANALYTICS_MONTHS} meses</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
        <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-income" aria-hidden="true" />Ingresos</span>
        <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-expense" aria-hidden="true" />Gastos</span>
        {current && <span className="tnum ml-auto text-muted-foreground">Neto este mes <span className={`font-semibold ${concealed ? "text-foreground" : net >= 0 ? "text-income" : "text-expense"}`}>{concealed ? "••••" : `${net >= 0 ? "+" : "−"}${formatMoneyCompact(Math.abs(net))}`}</span></span>}
      </div>
      {isLoading ? (
        <div className="mt-3 h-40 animate-pulse rounded-xl bg-secondary" />
      ) : isError ? (
        <p className="flex h-40 items-center justify-center text-[13px] text-muted-foreground">No pudimos cargar el historial.</p>
      ) : rows.every((row) => row.income === 0 && row.expense === 0) ? (
        <p className="flex h-40 items-center justify-center text-[13px] text-muted-foreground">Aún no hay movimientos en estos meses.</p>
      ) : (
        <div className="mt-3 h-40 lg:h-auto lg:min-h-40 lg:flex-1" role="img" aria-label={concealed ? "Ingresos y gastos por mes: montos ocultos" : `Ingresos y gastos por mes: ${rows.map((row) => `${row.label} ingresos ${formatMoney(row.income)}, gastos ${formatMoney(row.expense)}`).join("; ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} barGap={3} barCategoryGap="28%" margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <YAxis hide />
              <Tooltip cursor={{ fill: "var(--secondary)", radius: 8 }} content={<FlowTooltip concealed={concealed} />} />
              <Bar dataKey="income" name="Ingresos" fill="var(--income)" radius={[6, 6, 6, 6]} maxBarSize={18} />
              <Bar dataKey="expense" name="Gastos" fill="var(--expense)" radius={[6, 6, 6, 6]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </motion.section>
  )
}

/** One row per month of the window, oldest first; months without movements show as zero. */
function analyticsRows(data: RangeSummary | undefined) {
  const monthFmt = new Intl.DateTimeFormat("es-MX", { month: "short" })
  const byMonth = new Map((data?.monthly ?? []).map((row) => [row.month.slice(0, 7), row]))
  const now = new Date()
  return Array.from({ length: ANALYTICS_MONTHS }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (ANALYTICS_MONTHS - 1 - index), 1, 12)
    const row = byMonth.get(toISODate(date).slice(0, 7))
    return { label: monthFmt.format(date).replace(".", ""), income: row?.income ?? 0, expense: row?.expense ?? 0 }
  })
}

function FlowTooltip({ active, payload, concealed }: { active?: boolean; payload?: { name: string; value: number; payload: { label: string } }[]; concealed: boolean }) {
  if (!active || !payload?.length) return null
  return <div className="rounded-lg border border-border bg-popover px-2.5 py-1.5 text-[11px] shadow-sm"><p className="capitalize text-muted-foreground">{payload[0].payload.label}</p>{payload.map((row) => <p key={row.name} className="tnum font-medium">{row.name}: {maskedMoney(row.value, concealed)}</p>)}</div>
}

function AccountsCard({ accounts, concealed }: { accounts: Account[]; concealed: boolean }) {
  return (
    <motion.section variants={item} className="dashboard-card h-full p-4 lg:p-5">
      <CardHeading title="Cuentas" href="/app/cuentas" label="Ver todas" />
      {accounts.length === 0 ? (
        <p className="pt-5 text-[13px] text-muted-foreground">Agrega una cuenta para ver tu saldo.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {accounts.map((account) => {
            const Icon = kindIcon[account.kind]
            return (
              <li key={account.id} className="flex min-w-0 items-center gap-3 rounded-xl bg-secondary/60 px-3 py-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-card text-foreground"><Icon size={16} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5"><span className="truncate text-[13px] font-medium">{account.name}</span>{account.isPersonal && <span className="shrink-0 rounded bg-card px-1 py-0.5 text-[9px] font-semibold text-muted-foreground">Personal</span>}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{[account.bank, kindLabel[account.kind], account.lastFour && `•••• ${account.lastFour}`].filter(Boolean).join(" · ")}</span>
                </span>
                <span className={`tnum max-w-[45%] shrink truncate text-[13px] font-semibold ${!concealed && account.balance < 0 ? "text-expense" : ""}`}>{maskedMoney(account.balance, concealed)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </motion.section>
  )
}

function ForecastCard({ forecast, concealed }: { forecast: Forecast | undefined; concealed: boolean }) {
  const { isDark } = useTheme()
  const lineColor = seriesColor(CHART_PALETTE_LIGHT[0], isDark)
  const points = forecast?.balance ?? []
  const chartData = points.map((point) => ({ ...point, label: formatShortDate(point.date) }))
  const upcoming = forecast?.upcoming ?? []
  const visible = upcoming.slice(0, MAX_UPCOMING_ROWS)
  const chartLabel = concealed
    ? "Proyección del saldo del hogar: montos ocultos"
    : points.length > 0
      ? `Proyección del saldo del hogar para los próximos ${forecast?.days ?? 90} días: de ${formatMoney(forecast!.openingBalance)} a ${formatMoney(points[points.length - 1]!.balance)}`
      : "Proyección del saldo del hogar"
  return (
    <motion.section variants={item} className="dashboard-card min-w-0 p-3.5 lg:p-4">
      <CardHeading title="Proyección de flujo de efectivo" href="/app/transacciones" label="Ver movimientos" />
      {!forecast || points.length === 0 ? (
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <div className="h-36 animate-pulse rounded-2xl bg-secondary" />
          <div className="space-y-2">{[0, 1, 2].map((row) => <div key={row} className="h-7 animate-pulse rounded-xl bg-secondary" />)}</div>
        </div>
      ) : (
        <div className="mt-3 grid items-center gap-4 lg:grid-cols-2">
          <div className="h-36" role="img" aria-label={chartLabel}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="forecast-balance-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={lineColor} stopOpacity={0.25} />
                    <stop offset="100%" stopColor={lineColor} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} interval="preserveStartEnd" />
                <YAxis tickLine={false} axisLine={false} width={42} tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} tickFormatter={(value: number) => formatMoneyCompact(value)} />
                <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeDasharray="4 4" />
                <Tooltip cursor={{ stroke: "var(--border)" }} content={<ForecastTooltip concealed={concealed} />} />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 10, paddingTop: 2 }} />
                <Area type="monotone" dataKey="balance" name="Saldo proyectado" stroke={lineColor} strokeWidth={2} fill="url(#forecast-balance-fill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-muted-foreground">Próximos movimientos</p>
            {upcoming.length === 0 ? (
              <p className="py-8 text-[13px] text-muted-foreground">Sin movimientos previstos para los próximos 30 días.</p>
            ) : (
              <>
                <ul className="mt-1">
                  {visible.map((event, index) => <UpcomingRow key={`${event.source}-${event.date}-${event.label}-${index}`} event={event} concealed={concealed} />)}
                </ul>
                {upcoming.length > visible.length && <p className="mt-1.5 text-[11px] text-muted-foreground">+ {upcoming.length - visible.length} más</p>}
              </>
            )}
          </div>
        </div>
      )}
    </motion.section>
  )
}

function UpcomingRow({ event, concealed }: { event: Forecast["upcoming"][number]; concealed: boolean }) {
  const isIn = event.type === "income"
  return <li className="flex min-w-0 items-center gap-2 border-b border-border py-1.5 last:border-b-0"><span className="w-8 shrink-0 text-center text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{formatWeekdayShort(event.date)}</span><span className="min-w-0 flex-1 truncate text-[12px] font-medium">{event.label}</span><span className={`tnum shrink-0 text-[12px] font-semibold ${concealed ? "" : isIn ? "text-income" : "text-expense"}`}>{concealed ? "••••" : `${isIn ? "+" : "−"}${formatMoney(event.amount)}`}</span></li>
}

function ForecastTooltip({ active, payload, concealed }: { active?: boolean; payload?: { payload: { date: string; balance: number } }[]; concealed: boolean }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return <div className="rounded-md border border-border bg-card px-2 py-1.5 text-[11px] shadow-sm"><p className="text-muted-foreground">{formatWeekdayShort(row.date)} {formatShortDate(row.date)}</p><p className="tnum font-medium">Saldo proyectado: {concealed ? "••••" : formatMoney(row.balance)}</p></div>
}

interface Slice { id: string; name: string; total: number; color: string; share: number }
function useSlices(byCategory: { categoryId: string; total: number }[] | undefined, categories: Category[]) {
  const { isDark } = useTheme()
  return useMemo(() => { const rows = (byCategory ?? []).map((row) => ({ row, category: categories.find((category) => category.id === row.categoryId) })).filter((row) => row.category).sort((a, b) => b.row.total - a.row.total); const sum = rows.reduce((total, row) => total + row.row.total, 0); if (!sum) return []; const slices = rows.slice(0, MAX_SLICES).map(({ row, category }) => ({ id: row.categoryId, name: category!.name, total: row.total, color: seriesColor(category!.color, isDark), share: row.total / sum })); const rest = rows.slice(MAX_SLICES); if (rest.length) { const total = rest.reduce((amount, row) => amount + row.row.total, 0); slices.push({ id: "other", name: "Otros", total, color: isDark ? CHART_OTHER.dark : CHART_OTHER.light, share: total / sum }) } return slices }, [byCategory, categories, isDark])
}

function RecentCard({ transactions, categories, accounts, members, concealed }: { transactions: Transaction[]; categories: Category[]; accounts: Account[]; members: Member[]; concealed: boolean }) {
  const rows = transactions.slice(0, 5)
  return <motion.section variants={item} className="dashboard-card overflow-hidden"><div className="px-3.5 pt-3.5"><CardHeading title="Movimientos recientes" href="/app/transacciones" label="Ver todos" /></div>{rows.length === 0 ? <p className="px-3.5 py-8 text-[13px] text-muted-foreground">Todavía no hay movimientos.</p> : <ul className="mt-1 divide-y divide-border">{rows.map((transaction) => <TransactionItem key={transaction.id} transaction={transaction} category={categories.find((category) => category.id === transaction.categoryId)} account={accounts.find((account) => account.id === transaction.accountId)} member={members.find((member) => member.id === transaction.memberId)} hideAmount={concealed} />)}</ul>}</motion.section>
}

export function GoalsCard({ goals, accounts, concealed }: { goals: SavingsGoal[]; accounts: Account[]; concealed: boolean }) {
  const [showArchived, setShowArchived] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [contributionOpen, setContributionOpen] = useState(false)
  const [editing, setEditing] = useState<SavingsGoal | undefined>()
  const [contributing, setContributing] = useState<SavingsGoal | undefined>()
  const [dismissedCelebrations, setDismissedCelebrations] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(sessionStorage.getItem(DISMISSED_GOAL_CELEBRATIONS_KEY) ?? "[]"))
    } catch {
      return new Set()
    }
  })
  const updateGoal = useUpdateGoal()
  const visibleGoals = goals.filter((goal) => showArchived || !goal.archived)
  function edit(goal?: SavingsGoal) { setEditing(goal); setFormOpen(true) }
  function dismissCelebration(goalId: string) {
    setDismissedCelebrations((current) => {
      const next = new Set(current).add(goalId)
      try {
        sessionStorage.setItem(DISMISSED_GOAL_CELEBRATIONS_KEY, JSON.stringify([...next]))
      } catch {
        // Private browsing or a full storage quota should not block dismissal.
      }
      return next
    })
  }
  return <motion.section variants={item} className="dashboard-card p-3.5 lg:p-4">
    <div className="flex items-center justify-between gap-3"><div><h2 className="text-[13px] font-semibold">Metas de ahorro</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Aportes manuales, independientes de tus movimientos.</p></div><button onClick={() => edit()} className="pressable flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-label="Crear meta de ahorro"><Plus size={17} /></button></div>
    {goals.some((goal) => goal.archived) && <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-[11px] text-muted-foreground"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} /> Mostrar archivadas</label>}
    {visibleGoals.length === 0 ? <button onClick={() => edit()} className="mt-4 w-full rounded-2xl border border-dashed border-border px-4 py-5 text-left text-[13px] text-muted-foreground">Crea una meta para seguir el avance hacia lo que importa.</button> : <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{visibleGoals.map((goal) => { const account = accounts.find((item) => item.id === goal.accountId); const showCelebration = goal.isCompleted && !goal.archived && !dismissedCelebrations.has(goal.id); return <article key={goal.id} className={`rounded-2xl border border-border p-3 ${goal.archived ? "opacity-60" : ""}`}><div className="flex items-start gap-2.5"><CategoryIcon icon={goal.icon} color={goal.color} className="size-9" size={18} /><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><p className="truncate text-[13px] font-semibold">{goal.name}</p><button onClick={() => edit(goal)} aria-label={`Editar ${goal.name}`} className="pressable -mr-1 -mt-1 rounded-md p-1 text-muted-foreground"><MoreHorizontal size={16} /></button></div><p className="text-[11px] text-muted-foreground">{account?.name ?? (goal.targetDate ? `Para ${new Date(`${goal.targetDate}T12:00:00`).toLocaleDateString("es-MX", { month: "short", year: "numeric" })}` : "Sin cuenta vinculada")}</p></div></div>{showCelebration && <div role="status" className="animate-in fade-in zoom-in-95 mt-3 flex items-center justify-between gap-2 rounded-xl bg-primary-soft px-3 py-2 text-[12px] font-medium text-primary"><span>Meta completada. Felicidades!</span><button onClick={() => dismissCelebration(goal.id)} aria-label={`Ocultar celebración de ${goal.name}`} className="pressable -mr-1 rounded-md p-1"><X size={15} aria-hidden="true" /></button></div>}<div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${goal.progressPct}%`, backgroundColor: goal.color }} /></div><div className="mt-2 flex items-baseline justify-between gap-2"><p className="tnum truncate text-[13px] font-semibold">{maskedMoney(goal.currentAmount, concealed)} <span className="font-normal text-muted-foreground">de {maskedMoney(goal.targetAmount, concealed)}</span></p><span className="tnum shrink-0 text-[11px] font-semibold" style={{ color: goal.color }}>{goal.progressPct}%</span></div><p className="mt-1 text-[11px] text-muted-foreground">{goal.isCompleted ? "Meta completada" : concealed ? "Restante: ••••" : `Faltan ${formatMoney(goal.remaining)}`}</p><div className="mt-3 flex gap-2">{!goal.archived && <button onClick={() => { setContributing(goal); setContributionOpen(true) }} className="pressable flex-1 rounded-xl bg-secondary px-3 py-2 text-[12px] font-semibold">Aportar</button>}{goal.isCompleted && !goal.archived && <button onClick={() => updateGoal.mutate({ id: goal.id, archived: true })} disabled={updateGoal.isPending} className="pressable rounded-xl px-3 py-2 text-[12px] font-semibold text-primary">Archivar</button>}{goal.archived && <button onClick={() => updateGoal.mutate({ id: goal.id, archived: false })} disabled={updateGoal.isPending} className="pressable rounded-xl bg-secondary px-3 py-2 text-[12px] font-semibold">Reactivar</button>}</div></article> })}</div>}
    <SavingsGoalFormSheet open={formOpen} onOpenChange={setFormOpen} goal={editing} /><SavingsGoalContributionSheet open={contributionOpen} onOpenChange={setContributionOpen} goal={contributing} />
  </motion.section>
}

function CardHeading({ title, href, label }: { title: string; href: string; label: string }) { return <div className="flex min-w-0 items-center justify-between gap-3"><h2 className="min-w-0 truncate text-[15px] font-semibold">{title}</h2><Link to={href} className="shrink-0 text-[12px] font-medium text-muted-foreground hover:text-foreground">{label}</Link></div> }
