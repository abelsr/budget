import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { parseUtcDateTime } from "@/lib/datetime"
import { formatMoney, formatMoneyCompact, getMoneyCurrency, setMoneyCurrency, toISODate } from "@/lib/format"

// Node relee `TZ` en caliente; `process` no está en los tipos de la app.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
const originalTz = env.TZ

describe("fechas locales vs UTC (Ciudad de México)", () => {
  beforeEach(() => {
    env.TZ = "America/Mexico_City"
  })
  afterEach(() => {
    // Asignar `undefined` a process.env lo guardaría como "undefined".
    if (originalTz === undefined) delete env.TZ
    else env.TZ = originalTz
  })

  it("toISODate da el día local aunque en UTC ya sea mañana", () => {
    // 19:30 en CDMX (UTC−6) = 01:30 del día siguiente en UTC.
    const evening = new Date("2026-11-30T19:30:00-06:00")
    expect(evening.toISOString().slice(0, 10)).toBe("2026-12-01")
    expect(toISODate(evening)).toBe("2026-11-30")
  })

  it("parseUtcDateTime interpreta timestamps sin zona como UTC", () => {
    const parsed = parseUtcDateTime("2026-12-01T01:30:00")
    expect(parsed.toISOString()).toBe("2026-12-01T01:30:00.000Z")
    expect(toISODate(parsed)).toBe("2026-11-30")
    // Con zona explícita no se altera.
    expect(parseUtcDateTime("2026-12-01T01:30:00+00:00").toISOString()).toBe("2026-12-01T01:30:00.000Z")
  })
})

describe("moneda del hogar", () => {
  afterEach(() => {
    setMoneyCurrency("MXN")
  })

  it("usa MXN por defecto", () => {
    expect(getMoneyCurrency()).toBe("MXN")
    expect(formatMoney(1234.5)).toBe(new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(1234.5))
  })

  it("setMoneyCurrency cambia todos los formateadores", () => {
    setMoneyCurrency("usd")
    expect(getMoneyCurrency()).toBe("USD")
    expect(formatMoney(10)).toBe(new Intl.NumberFormat("es-MX", { style: "currency", currency: "USD" }).format(10))
    expect(formatMoneyCompact(12_000)).toBe(
      new Intl.NumberFormat("es-MX", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 0 }).format(12_000),
    )
  })

  it("ignora códigos inválidos y conserva la moneda vigente", () => {
    setMoneyCurrency("EUR")
    expect(setMoneyCurrency("not-a-currency")).toBe("EUR")
    expect(getMoneyCurrency()).toBe("EUR")
  })
})
