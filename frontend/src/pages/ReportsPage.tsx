import { useState } from "react"
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AlertTriangle, BarChart3, Download, RotateCcw } from "lucide-react"

import { Skeleton } from "@/components/ui/skeleton"
import { Card, EmptyState, PageHeader } from "@/components/ui/surface"
import { formatMoney, formatMoneyCompact, toISODate } from "@/lib/format"
import { seriesColor } from "@/lib/chart-colors"
import { isValidDateRange, useCategories, useRangeSummary } from "@/lib/queries"
import { useTheme } from "@/lib/theme"
import { apiFetchBlob } from "@/lib/api"

function defaultFrom() {
  const date = new Date()
  date.setMonth(date.getMonth() - 5, 1)
  return toISODate(date)
}

export function ReportsPage() {
  const [from, setFrom] = useState(defaultFrom)
  const [to, setTo] = useState(() => toISODate(new Date()))
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState<string | null>(null)
  const rangeIncomplete = !from || !to
  const rangeInvalid = !rangeIncomplete && !isValidDateRange(from, to)
  const rangeError = rangeIncomplete
    ? "Elige las dos fechas del periodo."
    : rangeInvalid
      ? "La fecha «Desde» no puede ser posterior a «Hasta»."
      : null
  const { data: summary, isPending, isError, refetch, isRefetching } = useRangeSummary(from, to)
  const { data: categories = [] } = useCategories()
  const { isDark } = useTheme()
  const monthly = summary?.monthly ?? []
  const expenses = summary?.byCategory ?? []
  const totalIncome = monthly.reduce((total, month) => total + month.income, 0)
  const totalExpense = monthly.reduce((total, month) => total + month.expense, 0)
  const categoryData = expenses.map((row) => {
    const category = categories.find((item) => item.id === row.categoryId)
    return { ...row, name: category?.name ?? "Categoría eliminada", color: seriesColor(category?.color ?? "#94a3b8", isDark) }
  })

  async function exportReport(format: "csv" | "xlsx" | "docx" | "pdf") {
    setExportError(null)
    setExporting(format)
    try {
      const blob = await apiFetchBlob(`/reports/export?format=${format}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `reporte-${from}-a-${to}.${format}`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "No se pudo exportar el reporte.")
    } finally {
      setExporting(null)
    }
  }

  return <div className="flex flex-col gap-4">
    <PageHeader title="Reportes" eyebrow="Analiza la evolución de tu hogar" />
    <Card className="p-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">Desde<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} aria-invalid={rangeError ? true : undefined} aria-describedby={rangeError ? "report-range-error" : undefined} className="h-9 rounded-lg border border-input bg-secondary px-2 text-[12px] text-foreground outline-none focus:ring-2 focus:ring-ring/30" /></label>
        <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">Hasta<input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} aria-invalid={rangeError ? true : undefined} aria-describedby={rangeError ? "report-range-error" : undefined} className="h-9 rounded-lg border border-input bg-secondary px-2 text-[12px] text-foreground outline-none focus:ring-2 focus:ring-ring/30" /></label>
        <fieldset className="flex flex-wrap gap-1" aria-label="Exportar reporte">
          <legend className="sr-only">Exportar reporte</legend>
          {(["csv", "xlsx", "docx", "pdf"] as const).map((format) => <button key={format} type="button" onClick={() => void exportReport(format)} disabled={exporting !== null || rangeError !== null} className="pressable inline-flex h-9 items-center gap-1 rounded-full bg-secondary px-3 text-[11px] font-medium uppercase text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"><Download size={13} aria-hidden="true" />{exporting === format ? "Exportando" : format}</button>)}
        </fieldset>
      </div>
      {rangeError && <p id="report-range-error" className="mt-2 text-[12px] font-medium text-expense" role="alert">{rangeError}</p>}
      {exportError && <p className="mt-2 text-[12px] text-expense" role="alert">No se pudo exportar el reporte: {exportError}</p>}
    </Card>
    {rangeError ? null : isPending ? <ReportsSkeleton /> : isError ? <Card><EmptyState icon={<AlertTriangle size={26} />} title="No se pudo cargar el reporte" hint="Revisa tu conexión e inténtalo de nuevo." action={<button type="button" onClick={() => void refetch()} disabled={isRefetching} className="pressable inline-flex items-center gap-1.5 rounded-full bg-brand px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-strong disabled:opacity-60"><RotateCcw size={15} aria-hidden="true" />{isRefetching ? "Reintentando..." : "Reintentar"}</button>} /></Card> : monthly.length === 0 ? <Card><EmptyState icon={<BarChart3 size={26} />} title="Aún no hay datos para este periodo" hint="Elige otro rango o registra movimientos para ver tendencias y categorías." /></Card> : <>
      <Card className="p-4 sm:p-5">
        <p className="text-[12px] font-medium text-muted-foreground">Balance neto del periodo</p>
        <p className={`tnum mt-1 text-[30px] leading-none font-semibold tracking-tight ${totalIncome >= totalExpense ? "" : "text-expense"}`}>{totalIncome >= totalExpense ? "+" : "−"}{formatMoney(Math.abs(totalIncome - totalExpense))}</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Metric label="Ingresos" value={totalIncome} tone="bg-income" />
          <Metric label="Gastos" value={totalExpense} tone="bg-expense" />
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
      <Card className="p-4"><h2 className="text-[15px] font-semibold">Ingresos y gastos por mes</h2><div className="mt-4 h-64" role="img" aria-label="Barras mensuales de ingresos y gastos"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthly} margin={{ top: 8, right: 0, left: -18, bottom: 0 }}><XAxis dataKey="month" tickFormatter={monthName} tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} /><YAxis tickFormatter={formatMoneyCompact} tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={52} /><Tooltip cursor={{ fill: "var(--secondary)", radius: 8 }} content={<MoneyTooltip />} /><Bar dataKey="income" name="Ingresos" fill="var(--income)" radius={[6, 6, 6, 6]} maxBarSize={22} /><Bar dataKey="expense" name="Gastos" fill="var(--expense)" radius={[6, 6, 6, 6]} maxBarSize={22} /></BarChart></ResponsiveContainer></div><div className="mt-2 flex justify-center gap-4 text-[11px] text-muted-foreground"><span><i className="mr-1 inline-block size-2 rounded-sm bg-income" />Ingresos</span><span><i className="mr-1 inline-block size-2 rounded-sm bg-expense" />Gastos</span></div></Card>
      <Card className="p-4"><h2 className="text-[15px] font-semibold">Gastos por categoría</h2>{categoryData.length === 0 ? <p className="py-10 text-center text-[13px] text-muted-foreground">No hay gastos en este periodo.</p> : <div className="mt-4 h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={categoryData} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}><XAxis type="number" hide /><YAxis type="category" dataKey="name" width={100} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} /><Tooltip content={<MoneyTooltip />} /><Bar dataKey="total" name="Gastos" radius={[0, 6, 6, 0]} maxBarSize={22}>{categoryData.map((row) => <Cell key={row.categoryId} fill={row.color} />)}</Bar></BarChart></ResponsiveContainer></div>}</Card>
      </div>
    </>}
  </div>
}

function ReportsSkeleton() {
  return <div className="flex flex-col gap-4" aria-busy="true" aria-label="Cargando reporte">
    <Card className="p-4 sm:p-5"><Skeleton className="h-3 w-36" /><Skeleton className="mt-2 h-8 w-48" /><div className="mt-4 grid grid-cols-2 gap-2"><Skeleton className="h-14 rounded-xl" /><Skeleton className="h-14 rounded-xl" /></div></Card>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="p-4"><Skeleton className="h-4 w-44" /><Skeleton className="mt-4 h-64 rounded-xl" /></Card>
      <Card className="p-4"><Skeleton className="h-4 w-40" /><Skeleton className="mt-4 h-64 rounded-xl" /></Card>
    </div>
  </div>
}

function Metric({ label, value, tone }: { label: string; value: number; tone: string }) { return <div className="rounded-xl bg-secondary px-3 py-2.5"><p className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"><i className={`size-2 rounded-full ${tone}`} aria-hidden="true" />{label}</p><p className="tnum mt-1 truncate text-[16px] font-semibold">{formatMoney(value)}</p></div> }
function monthName(month: string) { return new Intl.DateTimeFormat("es-MX", { month: "short", year: "2-digit" }).format(new Date(`${month}-01T12:00:00`)) }
function MoneyTooltip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number }[]; label?: string }) { if (!active || !payload?.length) return null; return <div className="rounded-lg border border-border bg-card px-2.5 py-2 text-[11px] shadow-sm"><p className="mb-1 font-medium text-muted-foreground">{label && (label.includes("-") ? monthName(label) : label)}</p>{payload.map((row) => <p key={row.name} className="tnum">{row.name}: <span className="font-semibold">{formatMoney(row.value)}</span></p>)}</div> }
