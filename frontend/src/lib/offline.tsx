import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { openDB } from "idb"
import { useQueryClient } from "@tanstack/react-query"

import { ApiError, apiFetch, getToken, isTransientHttpStatus } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { invalidateLedger, keys } from "@/lib/query-keys"
import type { NewTransaction, NewTransfer, Transaction } from "@/lib/types"

type SimpleTransaction = (Omit<NewTransaction, "repeat"> | NewTransfer) & { clientId: string }

export type PendingTransaction = {
  clientId: string
  userId: string
  payload: SimpleTransaction
  createdAt: number
  attempts: number
  lastError?: string
  /** Error 4xx del servidor: no tiene sentido reintentar (no es transitorio). */
  permanent?: boolean
  /** Timestamp de la próxima reintentación (backoff exponencial). */
  retryAfter?: number
}

type OfflineState = {
  online: boolean
  pending: PendingTransaction[]
  queue: (input: SimpleTransaction) => Promise<Transaction>
  flush: () => Promise<void>
  discard: (clientId: string) => Promise<void>
  /**
   * "Deshacer" de un movimiento encolado: lo saca del outbox y, si una flush
   * ya lo envió (o lo está enviando), borra también la copia del servidor.
   */
  undoQueued: (clientId: string) => Promise<void>
  retry: (clientId: string) => Promise<void>
  cacheUpdatedAt: number
}

const RETRY_BASE_MS = 30_000
const RETRY_CAP_MS = 15 * 60_000
const MAX_ATTEMPTS = 8

function backoffMs(attempts: number): number {
  return Math.min(RETRY_BASE_MS * 2 ** attempts, RETRY_CAP_MS)
}

const OfflineContext = createContext<OfflineState | null>(null)
const DB_NAME = "budget-offline"
const STORE = "pending_transactions"

const dbPromise = openDB(DB_NAME, 1, {
  upgrade(db) {
    const store = db.createObjectStore(STORE, { keyPath: "clientId" })
    store.createIndex("createdAt", "createdAt")
  },
})

async function readPending(): Promise<PendingTransaction[]> {
  const db = await dbPromise
  return (await db.getAllFromIndex(STORE, "createdAt")) as PendingTransaction[]
}

function pendingAsTransaction(entry: PendingTransaction): Transaction {
  return {
    id: `pending:${entry.clientId}`,
    clientId: entry.clientId,
    householdId: "",
    type: entry.payload.type,
    amount: entry.payload.amount,
    categoryId: "categoryId" in entry.payload ? entry.payload.categoryId : null,
    accountId: "accountId" in entry.payload ? entry.payload.accountId : entry.payload.sourceAccountId,
    memberId: "",
    date: entry.payload.date,
    note: entry.payload.note,
    transferDirection: entry.payload.type === "transfer" ? "outflow" : null,
    counterpartyAccountId: entry.payload.type === "transfer" ? entry.payload.destinationAccountId : null,
    reconciliationStatus: "pending",
    isSplit: false,
    splits: [],
    attachments: [],
    syncStatus: entry.lastError ? "failed" : "pending",
    syncError: entry.lastError,
  }
}

function isMatchingFilter(entry: PendingTransaction, filters: Record<string, string | undefined>) {
  const { payload } = entry
  if (filters.type && payload.type !== filters.type) return false
  if (filters.categoryId && (!("categoryId" in payload) || payload.categoryId !== filters.categoryId)) return false
  if (filters.accountId && (("accountId" in payload ? payload.accountId : payload.sourceAccountId) !== filters.accountId)) return false
  if (filters.memberId) return false
  if (filters.from && payload.date < filters.from) return false
  if (filters.to && payload.date > filters.to) return false
  if (filters.q && !payload.note?.toLocaleLowerCase().includes(filters.q.toLocaleLowerCase())) return false
  return true
}

export function useOfflineTransactions(filters: Partial<Record<"q" | "categoryId" | "accountId" | "memberId" | "type" | "from" | "to", string | undefined>> = {}) {
  const { pending } = useOffline()
  return pending.filter((entry) => isMatchingFilter(entry, filters)).map(pendingAsTransaction)
}

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const { session } = useAuth()
  const userIdRef = useRef(session?.id)
  userIdRef.current = session?.id
  const [online, setOnline] = useState(() => navigator.onLine)
  const [pending, setPending] = useState<PendingTransaction[]>([])
  const [cacheUpdatedAt, setCacheUpdatedAt] = useState(0)
  // Evita que dos flush simultáneos (interval + focus + online) re-integren el
  // mismo registro y lo dupliquen en el servidor (issue #35, punto 1).
  const flushingRef = useRef(false)
  // clientId → id del servidor de lo que esta sesión ya sincronizó, para que
  // "Deshacer" pueda borrar la copia del servidor tras la flush.
  const syncedRef = useRef(new Map<string, string>())
  // Registro cuyo POST está en vuelo y los que se deshicieron mientras tanto.
  const inFlightRef = useRef<string | null>(null)
  const cancelledRef = useRef(new Set<string>())

  const refreshPending = useCallback(async () => {
    const userId = userIdRef.current
    setPending(userId ? (await readPending()).filter((entry) => entry.userId === userId) : [])
  }, [])

  const refreshCacheAge = useCallback(() => {
    setCacheUpdatedAt(Math.max(0, ...queryClient.getQueryCache().getAll().map((query) => query.state.dataUpdatedAt)))
  }, [queryClient])

  /** Borra del servidor el movimiento que se sincronizó con `clientId`. */
  const deleteServerCopy = useCallback(async (clientId: string) => {
    let serverId = syncedRef.current.get(clientId)
    if (!serverId) {
      // Respaldo: una fila del cache de movimientos con ese clientId.
      for (const [, data] of queryClient.getQueriesData<unknown>({ queryKey: keys.transactions })) {
        const rows = Array.isArray(data)
          ? data
          : data && typeof data === "object" && "pages" in data && Array.isArray(data.pages)
            ? data.pages.flat()
            : []
        const match = (rows as Transaction[]).find((row) => row?.clientId === clientId && !row.id.startsWith("pending:"))
        if (match) {
          serverId = match.id
          break
        }
      }
    }
    if (!serverId) return
    await apiFetch<void>(`/transactions/${serverId}`, { method: "DELETE" })
    syncedRef.current.delete(clientId)
    void invalidateLedger(queryClient)
  }, [queryClient])

  const flush = useCallback(async () => {
    // Mutex: nunca dos flush en paralelo (issue #35 punto 1). Un segundo
    // trigger (focus/online/interval) mientras uno está en curso lo salta, de
    // modo que un mismo registro no se re-integra dos veces a la vez.
    if (flushingRef.current) return
    flushingRef.current = true
    try {
      const userId = userIdRef.current
      const token = getToken()
      if (!navigator.onLine || !userId || !token) return
      const now = Date.now()
      for (const entry of await readPending()) {
        // Never submit an old user's mutation with a replacement token.
        if (userIdRef.current !== userId || getToken() !== token) return
        if (entry.userId !== userId) continue
        // Un 4xx del servidor no es transitorio: no tiene sentido reintentarlo
        // (issue #35 punto 3). Queda visible en la UI para descartarse.
        if (entry.permanent) continue
        // Backoff exponencial entre reintentos (issue #35 punto 2).
        if (entry.attempts > 0 && entry.retryAfter && now < entry.retryAfter) continue
        inFlightRef.current = entry.clientId
        try {
          const created = await apiFetch<Transaction>("/transactions", {
            method: "POST",
            body: JSON.stringify(entry.payload),
          })
          inFlightRef.current = null
          if (created?.id) syncedRef.current.set(entry.clientId, created.id)
          if (cancelledRef.current.delete(entry.clientId)) {
            // Se deshizo mientras el POST estaba en vuelo: borra la copia.
            await deleteServerCopy(entry.clientId)
          }
          if (userIdRef.current !== userId || getToken() !== token) return
          const db = await dbPromise
          await db.delete(STORE, entry.clientId)
          void invalidateLedger(queryClient)
        } catch (error) {
          inFlightRef.current = null
          // Deshecho durante el POST fallido: no hay copia en el servidor y
          // no debe re-guardarse en el outbox.
          if (cancelledRef.current.delete(entry.clientId)) continue
          if (error instanceof ApiError && !isTransientHttpStatus(error.status)) {
            const db = await dbPromise
            await db.put(STORE, {
              ...entry,
              attempts: entry.attempts + 1,
              lastError: error.message,
              permanent: true,
            } satisfies PendingTransaction)
            // Un 4xx no se arregla reintentando; pasa al siguiente registro.
            continue
          }
          if (error instanceof ApiError && error.status === 401) {
            // Sesión caducada: no cuenta como intento ni aplica backoff; el
            // re-login (cambio de sesión) dispara una flush inmediata.
            const db = await dbPromise
            await db.put(STORE, { ...entry, lastError: error.message, retryAfter: undefined } satisfies PendingTransaction)
            break
          }
          // 5xx, 408, 429 o error de red: transitorio → se reintenta con backoff.
          const attempts = entry.attempts + 1
          const db = await dbPromise
          // Tope de intentos: al superarlo deja de reintentar solo y queda
          // visible (permanent) para reintentarse o descartarse desde la UI.
          const permanent = attempts >= MAX_ATTEMPTS
          await db.put(STORE, {
            ...entry,
            attempts,
            permanent,
            lastError: error instanceof Error ? error.message : String(error),
            retryAfter: permanent ? undefined : Date.now() + backoffMs(attempts),
          } satisfies PendingTransaction)
          // Preserve ordering when the connection or server is unavailable.
          break
        }
      }
    } finally {
      flushingRef.current = false
    }
    await refreshPending()
  }, [deleteServerCopy, queryClient, refreshPending])

  // Reintento manual desde la UI (issue #35 punto 3): limpia el estado
  // permanente/backoff de un registro y fuerza una flush inmediata.
  const retry = useCallback(async (clientId: string) => {
    const db = await dbPromise
    const existing = await db.get(STORE, clientId)
    if (existing) {
      await db.put(STORE, {
        ...existing,
        permanent: false,
        retryAfter: undefined,
      } satisfies PendingTransaction)
    }
    await refreshPending()
    await flush()
  }, [flush, refreshPending])

  const queue = useCallback(async (input: SimpleTransaction) => {
    const userId = userIdRef.current
    if (!userId) throw new Error("No hay una sesión activa para guardar el movimiento")
    const entry: PendingTransaction = {
      clientId: input.clientId,
      userId,
      payload: input,
      createdAt: Date.now(),
      attempts: 0,
    }
    const db = await dbPromise
    await db.put(STORE, entry)
    await refreshPending()
    return pendingAsTransaction(entry)
  }, [refreshPending])

  const discard = useCallback(async (clientId: string) => {
    const db = await dbPromise
    const existing = await db.get(STORE, clientId)
    if (existing) {
      await db.delete(STORE, clientId)
      await refreshPending()
    }
  }, [refreshPending])

  const undoQueued = useCallback(async (clientId: string) => {
    const db = await dbPromise
    if (await db.get(STORE, clientId)) await db.delete(STORE, clientId)
    if (inFlightRef.current === clientId) {
      // La flush borrará la copia del servidor cuando el POST responda.
      cancelledRef.current.add(clientId)
    } else {
      await deleteServerCopy(clientId)
    }
    await refreshPending()
  }, [deleteServerCopy, refreshPending])

  useEffect(() => {
    void refreshPending()
    refreshCacheAge()
    // Solo cuando llegan datos nuevos (fetch o setQueryData), y diferido: la
    // caché también emite eventos ("added", "observerAdded"…) de forma
    // síncrona mientras otro componente renderiza `useQuery`, y un setState
    // ahí dispara "Cannot update a component while rendering a different
    // component".
    let scheduled = false
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success" || scheduled) return
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
        refreshCacheAge()
      })
    })
    const interval = window.setInterval(() => {
      refreshCacheAge()
      void flush()
    }, 30_000)
    const handleOnline = () => {
      setOnline(true)
      void flush()
    }
    const handleOffline = () => setOnline(false)
    const handleFocus = () => {
      if (navigator.onLine) void flush()
    }
    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    window.addEventListener("focus", handleFocus)
    return () => {
      unsubscribe()
      window.clearInterval(interval)
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
      window.removeEventListener("focus", handleFocus)
    }
  }, [flush, queryClient, refreshCacheAge, refreshPending])

  useEffect(() => {
    void refreshPending()
    if (session?.id) void flush()
  }, [flush, refreshPending, session?.id])

  return <OfflineContext value={{ online, pending, queue, flush, discard, undoQueued, retry, cacheUpdatedAt }}>{children}</OfflineContext>
}

export function useOffline() {
  const context = useContext(OfflineContext)
  if (!context) throw new Error("useOffline must be used inside OfflineProvider")
  return context
}
