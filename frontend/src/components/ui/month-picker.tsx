import { useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { capitalize } from "@/lib/format"
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react"

const POPOVER_WIDTH = 288
const VIEWPORT_GUTTER = 16

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]

/** Compact, app-owned month picker. Avoids the browser calendar in planning flows. */
export function MonthPicker({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({ right: 0, width: POPOVER_WIDTH })

  // Alineado a la derecha del botón, pero sin salirse del viewport: en móvil
  // el botón suele estar a la izquierda y un `right-0` fijo lo saca de pantalla.
  useLayoutEffect(() => {
    if (!open || !rootRef.current) return
    const place = () => {
      const rect = rootRef.current!.getBoundingClientRect()
      const viewport = document.documentElement.clientWidth
      const width = Math.min(POPOVER_WIDTH, viewport - VIEWPORT_GUTTER * 2)
      const preferredLeft = rect.right - width
      const left = Math.min(Math.max(preferredLeft, VIEWPORT_GUTTER), viewport - VIEWPORT_GUTTER - width)
      setPopoverStyle({ left: left - rect.left, width })
    }
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [open])
  const [year, setYear] = useState(() => Number(value.slice(0, 4)))
  const [selectedYear, selectedMonth] = value.split("-").map(Number)
  const formatted = capitalize(new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric" }).format(new Date(`${value}-01T12:00:00`)))

  function choose(month: number) {
    onChange(`${year}-${String(month).padStart(2, "0")}`)
    setOpen(false)
  }

  return <div ref={rootRef} className="relative shrink-0">
    <button type="button" onClick={() => { setYear(selectedYear); setOpen((current) => !current) }} aria-haspopup="dialog" aria-expanded={open} aria-label={label} className="pressable flex min-h-10 items-center gap-2 rounded-xl bg-secondary px-3 text-[13px] font-medium text-secondary-foreground"><CalendarDays size={16} /><span>{formatted}</span></button>
    {open && <div role="dialog" aria-label="Seleccionar mes" style={popoverStyle} className="absolute z-50 mt-2 rounded-2xl border border-border bg-card p-3 shadow-xl"><div className="mb-3 flex items-center justify-between"><button type="button" onClick={() => setYear((current) => current - 1)} aria-label="Año anterior" className="pressable rounded-lg p-2 text-muted-foreground"><ChevronLeft size={17} /></button><p className="text-[15px] font-semibold">{year}</p><button type="button" onClick={() => setYear((current) => current + 1)} aria-label="Año siguiente" className="pressable rounded-lg p-2 text-muted-foreground"><ChevronRight size={17} /></button></div><div className="grid grid-cols-3 gap-1">{MONTHS.map((month, index) => { const selected = year === selectedYear && index + 1 === selectedMonth; return <button key={month} type="button" onClick={() => choose(index + 1)} aria-pressed={selected} className={`pressable rounded-xl py-2.5 text-[13px] font-medium ${selected ? "bg-brand text-white" : "text-secondary-foreground hover:bg-secondary"}`}>{month}</button> })}</div></div>}
  </div>
}
