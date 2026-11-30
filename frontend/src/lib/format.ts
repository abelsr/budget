/**
 * Formato de moneda y fechas. La moneda es la del hogar
 * (`household.currencyCode`): `AppShell` la fija con `setMoneyCurrency` en
 * cuanto carga el hogar. Fuera de la app (landing, onboarding) se usa MXN.
 */

const DEFAULT_CURRENCY = "MXN"

function buildFormatters(currency: string) {
  const make = (options: Intl.NumberFormatOptions = {}) =>
    new Intl.NumberFormat("es-MX", { style: "currency", currency, ...options })
  return {
    currency,
    full: make(),
    compact: make({ notation: "compact", maximumFractionDigits: 1 }),
    // `Intl.NumberFormat` es caro de construir y Recharts invoca
    // `formatMoneyCompact` muchas veces por render: se cachean ambos casos.
    axisHigh: make({ notation: "compact", maximumFractionDigits: 0 }),
    axisLow: make({ notation: "compact", maximumFractionDigits: 1 }),
  }
}

let formatters = buildFormatters(DEFAULT_CURRENCY)

/**
 * Cambia la moneda de todos los montos. Ignora códigos vacíos o que `Intl`
 * no reconoce (se queda la moneda actual). Devuelve la moneda vigente.
 */
export function setMoneyCurrency(code: string | null | undefined): string {
  const next = (code ?? "").trim().toUpperCase() || DEFAULT_CURRENCY
  if (next === formatters.currency) return next
  try {
    formatters = buildFormatters(next)
  } catch {
    // RangeError: código ISO 4217 inválido.
  }
  return formatters.currency
}

export function getMoneyCurrency(): string {
  return formatters.currency
}

export function formatMoney(amount: number, compact = false): string {
  if (compact && Math.abs(amount) >= 100_000) return formatters.compact.format(amount)
  return formatters.full.format(amount)
}

/** Monto corto para ejes y etiquetas de gráfica: `$1.2k`, `$850`. */
export function formatMoneyCompact(amount: number): string {
  return (Math.abs(amount) >= 10_000 ? formatters.axisHigh : formatters.axisLow).format(amount)
}

const dayFmt = new Intl.DateTimeFormat("es-MX", {
  weekday: "long",
  day: "numeric",
  month: "long",
})

const shortFmt = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
})

const weekdayShortFmt = new Intl.DateTimeFormat("es-MX", {
  weekday: "short",
})

export function formatWeekdayShort(isoDate: string): string {
  return weekdayShortFmt.format(new Date(isoDate + "T12:00:00"))
}

export function formatDayHeader(isoDate: string): string {
  const date = new Date(isoDate + "T12:00:00")
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const key = isoDate
  if (key === toISODate(today)) return "Hoy"
  if (key === toISODate(yesterday)) return "Ayer"
  return capitalize(dayFmt.format(date))
}

export function formatShortDate(isoDate: string): string {
  return shortFmt.format(new Date(isoDate + "T12:00:00"))
}

export function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * Parsea un monto digitado a número, o `null` si no es un monto válido.
 * Nunca devuelve 0 para entrada inválida: el llamador decide cómo tratar el
 * `null` (bloquear el guardado / mostrar error), jamás como monto cero.
 *
 * Formatos válidos:
 * - US: `1,234.56`, `1,234`, `1234.56`, `1234`
 * - MX/EU: `1.234,56`, `12,34`
 * - `0`
 *
 * Admite un signo menos inicial único (para saldos negativos); un signo en
 * otra posición o más de uno se rechaza (`1-2`, `--`).
 *
 * Desambiguación (regla consistente, documentada):
 * - Con separador de miles (coma `1,234…` o punto `1.234…`) el decimal, si
 *   hay, va con el otro separador y exige exactamente 2 dígitos
 *   (`1,234.56` ✓, `1.234,56` ✓, `1,234.5` ✗, `1.234,5` ✗).
 * - Sin separador de miles, un punto o coma seguidos de 1–2 dígitos es el
 *   decimal (`1234.56`, `12,34`, `1,23` ✓); seguidos de 3 dígitos es miles
 *   (`1.234` → 1234, `123.456` → 123456).
 *
 * Rechaza (null): `1-2`, `1.2.3`, `abc`, `""`, `--`, `1..2`, `1,2,3`,
 * `1.2345`.
 */
export function parseAmount(text: string): number | null {
  const match = text.trim().match(
    /^(?<sign>-)?(?:(?<usThousands>\d{1,3}(?:,\d{3})+)(?<usDec>\.\d{2})?|(?<euThousands>\d{1,3}(?:\.\d{3})+)(?<euDec>,\d{2})?|(?<plain>\d+)(?<plainDec>\.\d{1,2}|,\d{1,2})?)$/,
  )
  if (!match) return null
  const { sign, usThousands, usDec, euThousands, euDec, plain, plainDec } =
    match.groups ?? {}
  let value: string
  if (usThousands) {
    value = usThousands.replace(/,/g, "") + (usDec ?? "")
  } else if (euThousands) {
    value = euThousands.replace(/\./g, "") + (euDec ? `.${euDec.slice(1)}` : "")
  } else {
    value = plain + (plainDec ? `.${plainDec.slice(1)}` : "")
  }
  const parsed = Number(`${sign ?? ""}${value}`)
  return Number.isFinite(parsed) ? parsed : null
}

export function monthLabel(): string {
  return capitalize(
    new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric" }).format(
      new Date(),
    ),
  )
}
