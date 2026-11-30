import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch } from "@/lib/api"
import { keys } from "@/lib/query-keys"

/**
 * In-app updates (Ajustes → Servidor). The backend relays to the optional
 * updater container; only the instance admin (owner of the oldest household)
 * gets `admin: true`.
 */

export interface CommitInfo {
  sha: string
  short: string
  date: string
  subject: string
}

export type UpdateState = "idle" | "running" | "succeeded" | "failed"

export interface UpdaterStatus {
  state: UpdateState
  step: string | null
  error: string | null
  startedAt: string | null
  finishedAt: string | null
  checkedAt: string | null
  branch: string
  current: CommitInfo | null
  latest: CommitInfo | null
  behind: number | null
  changes: { short: string; subject: string }[]
  log: string[]
}

export interface SystemUpdate {
  admin: boolean
  enabled: boolean
  reachable: boolean
  status: UpdaterStatus | null
}

export function useSystemUpdate() {
  return useQuery({
    queryKey: keys.systemUpdate,
    queryFn: () => apiFetch<SystemUpdate>("/system/update"),
    // While an update runs, poll; the backend and frontend restart midway, so
    // failed polls are expected and simply retried on the next tick.
    refetchInterval: (query) => (query.state.data?.status?.state === "running" ? 2000 : false),
    retry: false,
  })
}

export function useCheckForUpdates() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => apiFetch<SystemUpdate>("/system/update/check", { method: "POST" }),
    onSuccess: (data) => client.setQueryData(keys.systemUpdate, data),
  })
}

export function useStartUpdate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => apiFetch<SystemUpdate>("/system/update", { method: "POST" }),
    onSuccess: (data) => client.setQueryData(keys.systemUpdate, data),
  })
}

/**
 * Reload into the version that was just deployed. The PWA service worker
 * serves the precached (old) index.html on a plain reload and only installs
 * the new one in the background, so a bare reload would show the old app.
 * Ask it to update, wait until the new worker takes control (autoUpdate uses
 * skipWaiting + clientsClaim), then reload.
 */
export async function reloadToNewVersion(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration) {
      await registration.update()
      if (registration.installing || registration.waiting) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true })
          window.setTimeout(resolve, 8000)
        })
      }
    }
  } catch {
    // No service worker (plain HTTP on a LAN IP) or the update check failed:
    // a normal reload is the best we can do.
  }
  window.location.reload()
}
