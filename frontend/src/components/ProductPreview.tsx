import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Bell, ChartColumn, Check, LayoutDashboard, ScanLine, Settings, ShoppingCart, Wallet } from "lucide-react"
import { motion } from "motion/react"

import { springAppear } from "@/lib/springs"

/**
 * Static, illustrative mock of the app's home screen for the landing and the
 * login panel. It is built from the same classes as the real dashboard
 * (hero-card, quick-action, dashboard-card) so it never drifts from the
 * product's look, and it is always rendered in dark mode.
 *
 * The figures are fictional sample data, not anyone's account.
 */
const SPEND = [
  { label: "Súper", share: 0.38, color: "#5b8def" },
  { label: "Vivienda", share: 0.26, color: "#b98b22" },
  { label: "Comida", share: 0.18, color: "#e06a33" },
  { label: "Otros", share: 0.18, color: "#64748b" },
]

export function ProductPreview({ label, floating = true }: { label: string; floating?: boolean }) {
  return (
    <div className="relative mx-auto w-full max-w-[320px]" role="img" aria-label={label}>
      <motion.div
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...springAppear, delay: 0.2 }}
        className="dark relative rounded-[2.75rem] border border-white/10 bg-[#0b0b0d] p-2.5 shadow-[0_40px_80px_-30px_rgba(37,99,235,0.45),0_0_0_1px_rgba(255,255,255,0.04)]"
      >
        <div aria-hidden="true" className="overflow-hidden rounded-[2.25rem] bg-background text-foreground">
          {/* Status + top bar */}
          <div className="flex items-center justify-between px-5 pt-3 text-[10px] font-semibold text-foreground/80">
            <span>9:41</span>
            <span className="h-4 w-16 rounded-full bg-black" />
            <span className="tnum">100%</span>
          </div>
          <div className="flex items-center justify-between px-4 pt-3">
            <span className="flex size-8 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold">A</span>
            <div className="flex gap-1.5">
              <span className="flex size-8 items-center justify-center rounded-full border border-border bg-card"><ScanLine size={14} /></span>
              <span className="relative flex size-8 items-center justify-center rounded-full border border-border bg-card"><Bell size={14} /><span className="absolute top-1 right-1.5 size-1.5 rounded-full bg-expense" /></span>
            </div>
          </div>

          <div className="space-y-2.5 px-4 pt-3 pb-3">
            <div>
              <p className="text-[10px] text-muted-foreground">Noviembre</p>
              <p className="text-[17px] font-semibold tracking-tight">Hola, Ana</p>
            </div>

            <div className="hero-card p-4">
              <p className="relative text-[10px] font-medium text-white/75">Saldo del hogar</p>
              <p className="tnum relative mt-1 text-[26px] leading-none font-semibold tracking-tight">$48,210<span className="money-cents">.35</span></p>
              <div className="relative mt-6 flex items-end justify-between text-[9px]">
                <span><span className="block tracking-[0.08em] text-white/60 uppercase">Hogar</span><span className="text-[11px] font-semibold">Casa Ruiz</span></span>
                <span className="tnum text-white/75">•••• 3493</span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[
                { icon: ArrowUpRight, label: "Gasto" },
                { icon: ArrowDownLeft, label: "Ingreso" },
                { icon: ArrowLeftRight, label: "Transferir" },
                { icon: ScanLine, label: "Escanear" },
              ].map(({ icon: Icon, label: text }) => (
                <span key={text} className="quick-action !min-h-0 !gap-1 py-2 !text-[9px]"><Icon size={13} />{text}</span>
              ))}
            </div>

            <div className="dashboard-card p-3">
              <div className="flex items-baseline justify-between">
                <p className="text-[11px] font-semibold">Gasto del mes</p>
                <p className="tnum text-[9px] text-muted-foreground">≈ $612 / día</p>
              </div>
              <p className="tnum mt-1.5 text-[19px] leading-none font-semibold tracking-tight">$18,374<span className="money-cents">.20</span></p>
              <div className="mt-2.5 flex h-2 gap-0.5">
                {SPEND.map((slice) => <span key={slice.label} className="rounded-full" style={{ flexGrow: slice.share, backgroundColor: slice.color }} />)}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                {SPEND.map((slice) => (
                  <span key={slice.label} className="flex items-center gap-1.5 text-[9px] text-muted-foreground">
                    <span className="h-2 w-0.5 rounded-full" style={{ backgroundColor: slice.color }} />
                    {slice.label}
                    <span className="tnum ml-auto font-medium text-foreground">{Math.round(slice.share * 100)}%</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Tab bar */}
          <div className="flex justify-around border-t border-border bg-card/60 px-2 pt-2 pb-4 text-[8px] text-muted-foreground">
            {[
              { icon: LayoutDashboard, label: "Inicio", active: true },
              { icon: ArrowLeftRight, label: "Movimientos" },
              { icon: Wallet, label: "Cuentas" },
              { icon: ChartColumn, label: "Reportes" },
              { icon: Settings, label: "Ajustes" },
            ].map(({ icon: Icon, label: text, active }) => (
              <span key={text} className={`flex flex-col items-center gap-0.5 ${active ? "text-foreground" : ""}`}>
                <span className={`rounded-full px-2.5 py-0.5 ${active ? "bg-foreground/10" : ""}`}><Icon size={14} /></span>
                {text}
              </span>
            ))}
          </div>
        </div>
      </motion.div>

      {floating && (
        <>
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ ...springAppear, delay: 0.55 }}
            className="dark absolute top-[42%] -left-28 hidden w-52 rounded-2xl border border-white/10 bg-[#141417]/90 p-3 text-foreground shadow-2xl backdrop-blur-md lg:block"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-full bg-income/15 text-income"><Check size={15} strokeWidth={3} /></span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold">Ticket escaneado</p>
                <p className="tnum text-[10px] text-muted-foreground">Supermercado · $412.50</p>
              </div>
            </div>
          </motion.div>
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ ...springAppear, delay: 0.7 }}
            className="dark absolute top-[16%] -right-24 hidden w-48 rounded-2xl border border-white/10 bg-[#141417]/90 p-3 text-foreground shadow-2xl backdrop-blur-md lg:block"
          >
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-full bg-[#5b8def]/15 text-[#5b8def]"><ShoppingCart size={13} /></span>
              <p className="text-[11px] font-semibold">Supermercado</p>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full w-[72%] rounded-full bg-warning" /></div>
            <p className="tnum mt-1.5 text-[10px] text-muted-foreground">$5,040 de $7,000 · 72%</p>
          </motion.div>
        </>
      )}
    </div>
  )
}
