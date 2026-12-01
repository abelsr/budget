import { useState } from "react"
import { Bot, Check, Copy, Unplug } from "lucide-react"

import { SectionTitle } from "@/components/ui/surface"
import { copyText } from "@/lib/clipboard"
import { SCOPE_WRITE, useDisconnectMcp, useMcpConnections } from "@/lib/mcp"

const dateFormat = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric" })

/**
 * Ajustes → Asistentes de IA: the MCP server URL to paste into Claude (or
 * any MCP client) and the clients the user has connected, with disconnect.
 */
export function McpConnectionsSection() {
  const { data } = useMcpConnections()
  const disconnect = useDisconnectMcp()
  const [copied, setCopied] = useState(false)
  if (!data) return null

  async function onCopy() {
    if (await copyText(data!.mcpUrl)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    }
  }

  return (
    <section>
      <SectionTitle>Asistentes de IA</SectionTitle>
      <div className="card-sheen overflow-hidden rounded-[1.25rem] border border-border bg-card">
        <div className="flex items-start gap-3 px-4 py-3.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
            <Bot size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium">Servidor MCP</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
              Agrega esta dirección como conector en Claude u otro asistente compatible con MCP. Te pedirá entrar y
              dar permiso.
            </p>
            <div className="mt-2 flex items-center gap-2 rounded-xl bg-secondary py-1.5 pr-1.5 pl-3">
              <code className="min-w-0 flex-1 truncate font-mono text-[12px]">{data.mcpUrl}</code>
              <button
                type="button"
                onClick={onCopy}
                aria-label="Copiar dirección del servidor MCP"
                className="pressable flex size-8 items-center justify-center rounded-lg bg-card"
              >
                {copied ? <Check size={14} className="text-income" /> : <Copy size={14} />}
              </button>
            </div>
          </div>
        </div>

        {data.connections.map((connection) => (
          <div key={connection.id} className="flex items-center gap-3 border-t border-border px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">{connection.clientName}</p>
              <p className="text-[12px] text-muted-foreground">
                {connection.scopes.includes(SCOPE_WRITE) ? "Lee y registra" : "Solo lectura"} · conectado el{" "}
                {dateFormat.format(new Date(connection.createdAt))}
                {connection.lastUsedAt && <> · usado el {dateFormat.format(new Date(connection.lastUsedAt))}</>}
              </p>
            </div>
            <button
              type="button"
              onClick={() => disconnect.mutate(connection.id)}
              disabled={disconnect.isPending}
              className="pressable inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[12px] font-semibold text-expense disabled:opacity-60"
            >
              <Unplug size={13} /> Desconectar
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
