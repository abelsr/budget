import { describe, expect, it } from "vitest"
import { QueryClient } from "@tanstack/react-query"

import { invalidateLedger, keys, ledgerKeys } from "@/lib/query-keys"

function seeded() {
  const qc = new QueryClient()
  const seededKeys = [
    keys.instalmentPlans,
    keys.instalmentPlansByTransaction("tx-1"),
    keys.instalmentPlan("plan-1"),
    [...keys.transactions, { q: "café" }],
    [...keys.transactions, "paged", {}],
    keys.accounts,
    keys.reconciliation("acc-1", "rec-1"),
    keys.summary,
    [...keys.rangeSummary, "2026-01-01", "2026-06-30"],
    keys.forecast,
    [...keys.budgetsStatus, "2026-11"],
    keys.alerts,
    keys.categories,
    keys.goals,
  ] as const
  for (const key of seededKeys) qc.setQueryData(key, [])
  return qc
}

const invalidated = (qc: QueryClient, key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated

describe("query keys", () => {
  it("la clave por transacción de planes MSI cuelga del prefijo (no anida el array)", () => {
    expect(keys.instalmentPlansByTransaction("tx-1")).toEqual(["instalment-plans", "by-transaction", "tx-1"])
    expect(keys.instalmentPlansByTransaction("tx-1").slice(0, 1)).toEqual([...keys.instalmentPlans])
  })

  it("invalidar keys.instalmentPlans refresca también la consulta por transacción", async () => {
    const qc = seeded()
    await qc.invalidateQueries({ queryKey: keys.instalmentPlans })
    expect(invalidated(qc, keys.instalmentPlansByTransaction("tx-1"))).toBe(true)
    expect(invalidated(qc, keys.instalmentPlan("plan-1"))).toBe(true)
  })

  it("invalidateLedger alcanza todo lo derivado de los movimientos", async () => {
    const qc = seeded()
    await invalidateLedger(qc)
    for (const key of [
      keys.instalmentPlans,
      keys.instalmentPlansByTransaction("tx-1"),
      [...keys.transactions, { q: "café" }],
      [...keys.transactions, "paged", {}],
      keys.accounts,
      keys.reconciliation("acc-1", "rec-1"),
      keys.summary,
      [...keys.rangeSummary, "2026-01-01", "2026-06-30"],
      keys.forecast,
      [...keys.budgetsStatus, "2026-11"],
      keys.alerts,
    ]) {
      expect(invalidated(qc, key), JSON.stringify(key)).toBe(true)
    }
    // Lo que no depende de movimientos queda intacto…
    expect(invalidated(qc, keys.categories)).toBe(false)
    expect(invalidated(qc, keys.goals)).toBe(false)
  })

  it("invalidateLedger acepta claves extra (p. ej. categorías al borrar una)", async () => {
    const qc = seeded()
    await invalidateLedger(qc, keys.categories)
    expect(invalidated(qc, keys.categories)).toBe(true)
    expect(ledgerKeys).toContainEqual(keys.rangeSummary)
  })
})
