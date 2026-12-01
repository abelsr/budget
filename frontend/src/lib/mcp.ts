import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch } from "@/lib/api"
import { keys } from "@/lib/query-keys"

/**
 * MCP connections (assistants such as Claude connected through OAuth).
 * The backend is the authorization server; the browser only shows the
 * consent screen and the list of connected clients (docs/mcp.md).
 */

export const SCOPE_READ = "budget:read"
export const SCOPE_WRITE = "budget:write"

export interface ConsentDetails {
  clientName: string
  clientUri: string | null
  redirectHost: string
  scopes: string[]
  userEmail: string
  householdName: string | null
}

export interface McpConnection {
  id: string
  clientName: string
  scopes: string[]
  createdAt: string
  lastUsedAt: string | null
}

export interface McpConnections {
  mcpUrl: string
  connections: McpConnection[]
}

export function useConsentDetails(request: string | null) {
  return useQuery({
    queryKey: ["oauth", "consent", request],
    queryFn: () => apiFetch<ConsentDetails>(`/oauth/consent?request=${encodeURIComponent(request ?? "")}`),
    enabled: Boolean(request),
    retry: false,
    staleTime: Infinity,
  })
}

export function useConsentDecision() {
  return useMutation({
    mutationFn: (body: { request: string; approve: boolean; allowWrite: boolean }) =>
      apiFetch<{ redirectTo: string }>("/oauth/consent", { method: "POST", body: JSON.stringify(body) }),
    // Hand the browser back to the client (claude.ai, a local callback…).
    onSuccess: ({ redirectTo }) => window.location.assign(redirectTo),
  })
}

export function useMcpConnections() {
  return useQuery({
    queryKey: keys.mcpConnections,
    queryFn: () => apiFetch<McpConnections>("/oauth/connections"),
  })
}

export function useDisconnectMcp() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/oauth/connections/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.mcpConnections }),
  })
}
