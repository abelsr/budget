import "fake-indexeddb/auto"

// jsdom expone `navigator.onLine = true` por defecto; se sobrescribe por test.
Object.defineProperty(window.navigator, "onLine", {
  configurable: true,
  writable: true,
  value: true,
})

// `structuredClone` y `crypto.randomUUID` ya existen en Node 24, pero lo
// dejamos explícito para que no dependa del runtime.
if (typeof globalThis.structuredClone !== "function") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(globalThis as any).structuredClone = (v: unknown) => JSON.parse(JSON.stringify(v))
}

// Node ≥ 25 expone un `localStorage` global experimental que, sin
// `--localstorage-file`, es `undefined` y tapa al de jsdom (Node 24 no lo
// tiene). Si el Storage del entorno no sirve, instalamos uno en memoria para
// que los tests corran igual en ambos runtimes.
function createMemoryStorage(): Storage {
  let data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => {
      data = new Map()
    },
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => {
      data.delete(key)
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value))
    },
  }
}

function storageWorks(name: "localStorage" | "sessionStorage"): boolean {
  try {
    const storage = (globalThis as Record<string, unknown>)[name] as Storage | undefined
    if (!storage || typeof storage.clear !== "function") return false
    storage.setItem("__probe__", "1")
    storage.removeItem("__probe__")
    return true
  } catch {
    return false
  }
}

for (const name of ["localStorage", "sessionStorage"] as const) {
  if (storageWorks(name)) continue
  const storage = createMemoryStorage()
  for (const target of [globalThis, window]) {
    Object.defineProperty(target, name, { configurable: true, value: storage })
  }
}
