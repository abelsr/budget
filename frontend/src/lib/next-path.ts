/**
 * `?next=` after login (e.g. back to the OAuth consent screen). Only
 * same-origin paths: "/x" yes, "//evil.com" or "https://…" no.
 */
export function safeNext(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null
  return next
}
