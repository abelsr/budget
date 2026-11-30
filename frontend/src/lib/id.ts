/**
 * Random UUID v4 that also works outside secure contexts.
 *
 * `crypto.randomUUID` only exists over HTTPS or on localhost. A self-hosted
 * install on a local network is served over plain HTTP (http://192.168.x.x),
 * where calling it throws and, for example, saving a transaction fails before
 * the request is sent. `crypto.getRandomValues` is available in every context,
 * so the fallback builds an RFC 4122 v4 UUID from it.
 */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // RFC 4122 variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
