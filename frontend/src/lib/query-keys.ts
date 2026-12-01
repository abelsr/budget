import type { QueryClient } from "@tanstack/react-query"

/**
 * Query keys de TanStack Query. Viven aparte de `queries.ts` para que
 * `offline.tsx` (que `queries.ts` importa) pueda usarlos sin un ciclo.
 *
 * Regla: toda clave derivada se construye con *spread* del prefijo
 * (`[...keys.x, ...]`), nunca anidando el array (`[keys.x, ...]`); si no,
 * invalidar `keys.x` no la alcanza.
 */
export const keys = {
  accounts: ["accounts"] as const,
  alerts: ["alerts"] as const,
  categories: ["categories"] as const,
  members: ["members"] as const,
  transactions: ["transactions"] as const,
  summary: ["summary", "month"] as const,
  rangeSummary: ["summary", "range"] as const,
  forecast: ["forecast"] as const,
  household: ["household", "me"] as const,
  invitations: ["household", "invitations"] as const,
  recurringRules: ["recurring-rules"] as const,
  budgets: ["budgets"] as const,
  budgetsStatus: ["budgets", "status"] as const,
  goals: ["goals"] as const,
  importBatches: ["import", "batches"] as const,
  importBatch: (id: string) => ["import", "batches", id] as const,
  merchantRules: ["merchant-rules"] as const,
  instalmentPlans: ["instalment-plans"] as const,
  instalmentPlansByTransaction: (transactionId: string) =>
    ["instalment-plans", "by-transaction", transactionId] as const,
  instalmentPlan: (id: string) => ["instalment-plans", id] as const,
  reconciliation: (accountId: string, id: string) => ["accounts", accountId, "reconciliations", id] as const,
  systemUpdate: ["system", "update"] as const,
  mcpConnections: ["oauth", "connections"] as const,
}

/**
 * Todo lo que deriva de los movimientos: saldos, resúmenes (mes y rango),
 * pronóstico, estado de presupuestos, planes MSI y alertas. Cualquier
 * mutación que cree, cambie o borre movimientos debe invalidar este conjunto.
 */
export const ledgerKeys: readonly (readonly string[])[] = [
  keys.transactions,
  keys.accounts,
  keys.summary,
  keys.rangeSummary,
  keys.forecast,
  keys.budgetsStatus,
  keys.instalmentPlans,
  keys.alerts,
]

/** Invalida el ledger completo más cualquier clave adicional afectada. */
export function invalidateLedger(
  queryClient: QueryClient,
  ...extra: readonly (readonly string[])[]
): Promise<void> {
  return Promise.all(
    [...ledgerKeys, ...extra].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  ).then(() => undefined)
}
