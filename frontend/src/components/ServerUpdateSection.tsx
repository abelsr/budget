import { useEffect, useRef, useState } from "react"
import { CheckCircle2, Download, Loader2, RefreshCw, RotateCw, Server, TriangleAlert } from "lucide-react"

import { SectionTitle } from "@/components/ui/surface"
import { ApiError } from "@/lib/api"
import {
  reloadToNewVersion,
  useCheckForUpdates,
  useStartUpdate,
  useSystemUpdate,
  type UpdaterStatus,
} from "@/lib/system-update"

const dateFormat = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric" })
const relative = new Intl.RelativeTimeFormat("es", { numeric: "auto" })

function ago(iso: string | null): string | null {
  if (!iso) return null
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute")
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, "hour")
  return relative.format(Math.round(hours / 24), "day")
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && typeof error.detail === "string") return error.detail
  return "No se pudo contactar al servidor"
}

/**
 * Ajustes → Servidor: version and one-click update. Rendered only for the
 * instance admin (owner of the oldest household).
 */
export function ServerUpdateSection() {
  const { data } = useSystemUpdate()
  if (!data?.admin) return null
  return (
    <section>
      <SectionTitle>Servidor</SectionTitle>
      <div className="card-sheen overflow-hidden rounded-[1.25rem] border border-border bg-card">
        <ServerUpdateBody enabled={data.enabled} reachable={data.reachable} status={data.status} />
      </div>
    </section>
  )
}

function ServerUpdateBody({
  enabled,
  reachable,
  status,
}: {
  enabled: boolean
  reachable: boolean
  status: UpdaterStatus | null
}) {
  const check = useCheckForUpdates()
  const start = useStartUpdate()
  const [confirming, setConfirming] = useState(false)
  // Show "Recargar" only for an update that finished while this page was open:
  // the browser still runs the old bundle until it reloads.
  const sawRunning = useRef(false)
  const state = status?.state
  useEffect(() => {
    if (state === "running") sawRunning.current = true
  }, [state])

  if (!enabled) {
    return (
      <Row icon={<Server size={16} />} title="Actualizaciones desde la app">
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Están desactivadas. Actívalas al instalar con <code className="font-mono text-[12px]">scripts/install.sh</code>{" "}
          o con <code className="font-mono text-[12px]">COMPOSE_PROFILES=updater</code> (ver docs/deploy.md).
        </p>
      </Row>
    )
  }

  if (!status) {
    return (
      <Row icon={<TriangleAlert size={16} />} title="El actualizador no responde">
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {reachable ? "" : "Revisa en el servidor: "}
          <code className="font-mono text-[12px]">docker compose logs updater</code>
        </p>
      </Row>
    )
  }

  const behind = status.behind ?? 0
  const running = status.state === "running"
  const justUpdated = status.state === "succeeded" && sawRunning.current
  const current = status.current
  const actionError = check.error ?? start.error

  return (
    <>
      <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
        <span className="flex size-9 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
          <Server size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium">Versión instalada</p>
          <p className="truncate text-[12px] text-muted-foreground">
            {current ? (
              <>
                <span className="font-mono">{current.short}</span> · {dateFormat.format(new Date(current.date))}
              </>
            ) : (
              "Desconocida"
            )}
          </p>
        </div>
        {!running &&
          (behind > 0 ? (
            <span className="rounded-full bg-primary/12 px-2.5 py-1 text-[12px] font-semibold text-primary">
              {behind === 1 ? "1 cambio nuevo" : `${behind} cambios nuevos`}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-income/12 px-2.5 py-1 text-[12px] font-semibold text-income">
              <CheckCircle2 size={13} /> Al día
            </span>
          ))}
      </div>

      <div className="flex flex-col gap-3 px-4 py-3.5">
        {running ? (
          <div className="flex items-start gap-3" role="status" aria-live="polite">
            <Loader2 size={18} className="mt-0.5 shrink-0 animate-spin text-primary" />
            <div>
              <p className="text-[14px] font-semibold">{status.step ?? "Actualizando…"}</p>
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                Se hace un respaldo antes de cambiar nada. La app se reinicia al final y puede dejar de
                responder un minuto; esta sección se actualiza sola.
              </p>
            </div>
          </div>
        ) : justUpdated ? (
          <div className="flex flex-wrap items-center gap-3" role="status">
            <CheckCircle2 size={18} className="text-income" />
            <p className="flex-1 text-[14px] font-semibold">Actualizado a {current?.short}</p>
            <button
              type="button"
              onClick={() => void reloadToNewVersion()}
              className="pressable inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-4 text-[13px] font-semibold text-white"
            >
              <RotateCw size={14} /> Recargar la app
            </button>
          </div>
        ) : null}

        {status.state === "failed" && (
          <div className="rounded-xl border border-expense/30 bg-expense/8 px-3 py-2.5 text-[13px]" role="alert">
            <p className="font-semibold text-expense">La última actualización falló</p>
            <p className="mt-0.5 text-muted-foreground">{status.error}</p>
            <p className="mt-1 text-[12px] text-muted-foreground">
              La app sigue en la versión anterior. Hay un respaldo en la carpeta backups del servidor.
            </p>
          </div>
        )}

        {!running && behind > 0 && (
          <ul className="flex flex-col gap-1">
            {status.changes.slice(0, 5).map((change) => (
              <li key={change.short} className="flex gap-2 text-[13px]">
                <span className="font-mono text-[12px] text-muted-foreground">{change.short}</span>
                <span className="min-w-0 truncate">{change.subject}</span>
              </li>
            ))}
            {status.changes.length > 5 && (
              <li className="text-[12px] text-muted-foreground">y {status.changes.length - 5} más</li>
            )}
          </ul>
        )}

        {!running && confirming && (
          <p className="rounded-xl bg-secondary px-3 py-2.5 text-[13px] leading-relaxed">
            Se hará un respaldo, se descargará la nueva versión y la app se reiniciará (1 a 3 minutos).
          </p>
        )}

        {!running && (
          <div className="flex flex-wrap items-center gap-2">
            {behind > 0 &&
              (confirming ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirming(false)
                      start.mutate()
                    }}
                    disabled={start.isPending}
                    className="pressable inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-4 text-[13px] font-semibold text-white disabled:opacity-60"
                  >
                    <Download size={14} /> Actualizar ahora
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="pressable inline-flex h-9 items-center rounded-full px-3 text-[13px] font-semibold text-muted-foreground"
                  >
                    Cancelar
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  className="pressable inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-4 text-[13px] font-semibold text-white"
                >
                  <Download size={14} /> Actualizar
                </button>
              ))}
            {!confirming && (
              <button
                type="button"
                onClick={() => check.mutate()}
                disabled={check.isPending}
                className="pressable inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-4 text-[13px] font-semibold disabled:opacity-60"
              >
                <RefreshCw size={14} className={check.isPending ? "animate-spin" : ""} />
                Buscar actualizaciones
              </button>
            )}
            {status.checkedAt && !confirming && (
              <span className="text-[12px] text-muted-foreground">Revisado {ago(status.checkedAt)}</span>
            )}
          </div>
        )}

        {actionError && !running && <p className="text-[12px] text-expense">{errorMessage(actionError)}</p>}

        {status.log.length > 0 && (status.state === "failed" || running) && (
          <details className="text-[12px]">
            <summary className="cursor-pointer text-muted-foreground">Ver registro</summary>
            <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-secondary p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
              {status.log.slice(-30).join("\n")}
            </pre>
          </details>
        )}
      </div>
    </>
  )
}

function Row({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-medium">{title}</p>
        <div className="mt-0.5">{children}</div>
      </div>
    </div>
  )
}
