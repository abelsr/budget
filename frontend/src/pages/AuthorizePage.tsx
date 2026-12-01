import { useState } from "react"
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom"
import { motion } from "motion/react"
import { Eye, Loader2, PenLine, ShieldCheck, TriangleAlert } from "lucide-react"

import { BrandMark } from "@/components/BrandMark"
import { CARD, Toggle } from "@/components/ui/surface"
import { ApiError } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { SCOPE_WRITE, useConsentDecision, useConsentDetails } from "@/lib/mcp"
import { springAppear } from "@/lib/springs"

/**
 * OAuth consent screen (/authorize?request=…). An MCP client such as Claude
 * sends the browser to /oauth/authorize; the backend validates the request and
 * redirects here. Approving creates the connection and returns the browser to
 * the client with an authorization code.
 */
export function AuthorizePage() {
  const { session, isLoading } = useAuth()
  const location = useLocation()
  const [params] = useSearchParams()
  const request = params.get("request")

  if (isLoading) return <div className="min-h-dvh" aria-label="Cargando" />
  if (!session) {
    const next = `${location.pathname}${location.search}`
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />
  }

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-12">
      <div className="ambient-glow" aria-hidden="true" />
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springAppear}
        className="relative w-full max-w-sm"
      >
        <div className="mb-6 flex justify-center">
          <BrandMark size={44} showWordmark={false} />
        </div>
        {request ? <Consent request={request} /> : <Problem message="Falta la solicitud de autorización." />}
      </motion.div>
    </div>
  )
}

function Consent({ request }: { request: string }) {
  const details = useConsentDetails(request)
  const decide = useConsentDecision()
  const [allowWrite, setAllowWrite] = useState(true)

  if (details.isPending) {
    return (
      <div className={`${CARD} flex items-center justify-center p-10`} aria-label="Cargando">
        <Loader2 className="animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (details.isError) {
    const message =
      details.error instanceof ApiError && typeof details.error.detail === "string"
        ? details.error.detail
        : "No se pudo cargar la solicitud."
    return <Problem message={message} />
  }

  const { clientName, redirectHost, scopes, userEmail, householdName } = details.data
  const wantsWrite = scopes.includes(SCOPE_WRITE)
  const busy = decide.isPending || decide.isSuccess

  return (
    <div className={`${CARD} flex flex-col gap-5 p-6`}>
      <div className="text-center">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em]">
          {clientName} quiere conectarse a tu hogar
        </h1>
        <p className="mt-2 text-[13px] text-muted-foreground">
          {householdName ? <>«{householdName}» · </> : null}
          {userEmail}
        </p>
      </div>

      <ul className="flex flex-col gap-3">
        <li className="flex gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary">
            <Eye size={16} />
          </span>
          <div className="text-[14px] leading-snug">
            <p className="font-medium">Ver tus finanzas</p>
            <p className="text-[13px] text-muted-foreground">
              Cuentas y saldos, movimientos, presupuestos, metas y recurrentes. Tus cuentas personales solo las ves tú.
            </p>
          </div>
        </li>
        {wantsWrite && (
          <li className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary">
              <PenLine size={16} />
            </span>
            <div className="min-w-0 flex-1 text-[14px] leading-snug">
              <p className="font-medium">Registrar movimientos</p>
              <p className="text-[13px] text-muted-foreground">Gastos, ingresos y transferencias. No puede borrar nada.</p>
            </div>
            <Toggle checked={allowWrite} onChange={() => setAllowWrite((v) => !v)} label="Permitir registrar movimientos" />
          </li>
        )}
      </ul>

      <p className="flex gap-2 rounded-xl bg-secondary px-3 py-2.5 text-[12px] leading-relaxed text-muted-foreground">
        <ShieldCheck size={15} className="mt-0.5 shrink-0" />
        <span>
          Permite solo si tú iniciaste esta conexión. Volverás a <strong className="text-foreground">{redirectHost}</strong>.
          Puedes desconectarla cuando quieras en Ajustes.
        </span>
      </p>

      {decide.isError && (
        <p className="text-[13px] text-expense" role="alert">
          {decide.error instanceof ApiError ? decide.error.message : "No se pudo completar la autorización."}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => decide.mutate({ request, approve: true, allowWrite: wantsWrite && allowWrite })}
          className="pressable inline-flex h-11 items-center justify-center gap-2 rounded-full bg-brand text-[15px] font-semibold text-white disabled:opacity-60"
        >
          {busy && <Loader2 size={16} className="animate-spin" />}
          Permitir
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => decide.mutate({ request, approve: false, allowWrite: false })}
          className="pressable h-11 rounded-full text-[15px] font-semibold text-muted-foreground disabled:opacity-60"
        >
          Cancelar
        </button>
      </div>
    </div>
  )
}

function Problem({ message }: { message: string }) {
  return (
    <div className={`${CARD} flex flex-col items-center gap-3 p-6 text-center`} role="alert">
      <TriangleAlert className="text-expense" />
      <p className="text-[15px] font-medium">{message}</p>
      <Link to="/app" className="text-[14px] font-semibold text-primary">
        Ir a la app
      </Link>
    </div>
  )
}
