import { useRef, useState } from "react"
import { AlertCircle, ArrowLeftRight, CloudUpload, Paperclip, Repeat, RotateCcw, Split, Trash2 } from "lucide-react"

import { formatMoney, formatShortDate } from "@/lib/format"
import type { Account, Category, Member, Transaction } from "@/lib/types"
import { useOffline } from "@/lib/offline"
import { CategoryIcon } from "@/components/CategoryIcon"
import { BrandMedallion } from "@/components/BrandMedallion"
import { matchBrand } from "@/lib/brands"
import { CHART_OTHER } from "@/lib/chart-colors"
import { TransactionDetailSheet } from "@/components/TransactionDetailSheet"

/**
 * Fila de transacción estilo lista iOS: icono de categoría a la izquierda,
 * nota/categoría prominente, monto alineado a la derecha con cifras
 * tabulares. Verde para ingresos, color de texto normal para gastos
 * (iOS no pinta los gastos de rojo en listas; el signo basta).
 * Click → abre el sheet de detalle/edición (los comprobantes se
 * ven y eliminan desde ahí; el clip solo es indicador visual).
 */
export function TransactionItem({
  transaction,
  category,
  account,
  member,
  showDate = false,
  ledger = false,
  hideAmount = false,
}: {
  transaction: Transaction
  category?: Category
  account?: Account
  member?: Member
  showDate?: boolean
  ledger?: boolean
  /** Dashboard privacy control; the transaction remains actionable. */
  hideAmount?: boolean
}) {
  const [open, setOpen] = useState(false)
  const rowRef = useRef<HTMLLIElement>(null)
  const [syncBusy, setSyncBusy] = useState(false)
  const { retry, discard } = useOffline()
  // Una fila offline se identifica por `pending:<clientId>`; el resto de la UI
  // (reintentar/descartar) opera sobre ese clientId (issue #35 punto 3).
  const pendingClientId = transaction.id.startsWith("pending:") ? transaction.id.slice("pending:".length) : null
  const isIncome = transaction.type === "income"
  const isTransfer = transaction.type === "transfer"
  const isInflow = transaction.transferDirection === "inflow"
  const hasAttachments = transaction.attachments.length > 0
  const isRecurring = Boolean(transaction.recurringRuleId)
  const authorName = transaction.authorName ?? member?.name
  const syncLabel = transaction.syncStatus === "failed" ? transaction.syncError ?? "No se pudo subir" : "Pendiente de subir"

  // Comercio reconocido por la nota → medallón de marca (fallback: categoría).
  const brand = matchBrand(transaction.note)
  const splitSummary = transaction.isSplit ? `${transaction.splits.length} categorías` : undefined

  // La cuenta es una columna propia en el ledger de escritorio; fuera de él va
  // en la línea de metadatos. En móvil (donde la columna está oculta) vuelve a
  // los metadatos. Nunca en ambas, §9.
  const meta = [
    isTransfer ? transaction.counterpartyAccountName && `→ ${transaction.counterpartyAccountName}` : splitSummary ?? (transaction.note ? category?.name : undefined),
    ledger ? undefined : account?.name,
    authorName,
    showDate ? formatShortDate(transaction.date) : undefined,
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <>
      <li
        ref={rowRef}
        className={`pressable flex cursor-pointer items-center gap-3 px-4 py-3 ${
          ledger ? "md:grid md:grid-cols-[2.5rem_minmax(0,1fr)_10rem_auto] md:gap-4" : ""
        }`}
        role="button"
        tabIndex={0}
        onClick={() => !transaction.syncStatus && !syncBusy && setOpen(true)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return
          event.preventDefault()
          if (!transaction.syncStatus && !syncBusy) setOpen(true)
        }}
      >
        {brand ? (
          <BrandMedallion brand={brand} className="size-10 shrink-0" />
        ) : (
          isTransfer ? <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary"><ArrowLeftRight size={19} /></span> : transaction.isSplit ? <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground"><Split size={18} /></span> : <CategoryIcon icon={category?.icon ?? "wallet"} color={category?.color ?? CHART_OTHER.light} className="size-10 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">
            {transaction.note || (isTransfer ? "Transferencia" : transaction.isSplit ? "Movimiento dividido" : category?.name) || "Movimiento"}
          </p>
          <p className="flex items-center gap-1 truncate text-[13px] text-muted-foreground">
            <span className="truncate">
              {meta}
              {ledger && (
                <>
                  {meta && <span aria-hidden="true" className="md:hidden"> · </span>}
                  <span className="md:hidden">{account?.name ?? "—"}</span>
                </>
              )}
            </span>
            {isRecurring && (
              <Repeat
                size={13}
                className="shrink-0"
                aria-label="Movimiento recurrente"
              />
            )}
            {hasAttachments && <Paperclip size={13} className="shrink-0" />}
            {transaction.syncStatus && (
              <span
                title={syncLabel}
                className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  transaction.syncStatus === "failed" ? "bg-destructive/10 text-destructive" : "bg-primary-soft text-primary"
                }`}
              >
                {transaction.syncStatus === "failed" ? <AlertCircle size={11} /> : <CloudUpload size={11} />}
                {transaction.syncStatus === "failed" ? "Error al subir" : "Pendiente"}
              </span>
            )}
          </p>
          {transaction.syncStatus === "failed" && <p className="mt-0.5 truncate text-[11px] text-destructive">No se subió: {syncLabel}</p>}
          {transaction.syncStatus && pendingClientId && (
            <div className="mt-1.5 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                disabled={syncBusy}
                onClick={() => {
                  if (!pendingClientId || syncBusy) return
                  setSyncBusy(true)
                  void retry(pendingClientId).finally(() => setSyncBusy(false))
                }}
                className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
              >
                <RotateCcw size={12} />
                {syncBusy ? "Subiendo…" : "Reintentar"}
              </button>
              <button
                type="button"
                disabled={syncBusy}
                onClick={() => {
                  if (!pendingClientId || syncBusy) return
                  setSyncBusy(true)
                  void discard(pendingClientId)
                }}
                className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-2 py-1 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/15 disabled:opacity-50"
              >
                <Trash2 size={12} />
                Descartar
              </button>
            </div>
          )}
        </div>
        {ledger && (
          <span className="hidden min-w-0 truncate text-right text-[13px] text-muted-foreground md:block">
            {account?.name ?? "—"}
          </span>
        )}
        <span
          className={`tnum shrink-0 text-[15px] font-semibold ${
            isIncome ? "text-income" : ""
          }`}
        >
          {hideAmount ? "••••••" : <>{isTransfer ? (isInflow ? "+" : "−") : isIncome ? "+" : "−"}{formatMoney(transaction.amount)}</>}
        </span>
      </li>
      {!transaction.syncStatus && <TransactionDetailSheet open={open} onOpenChange={setOpen} returnFocusRef={rowRef} transaction={transaction} category={category} account={account} member={member} />}
    </>
  )
}
