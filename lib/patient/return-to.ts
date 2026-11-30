/** Patient post-verify destinations. Absolute URLs and unknown paths are rejected. */
const ALLOWED_PREFIXES = [
  "/patient/book",
  "/patient/track",
  "/patient/here",
  "/patient/visits",
] as const;

/**
 * Returns a same-origin relative path only. Rejects protocol-relative and absolute URLs.
 * Query strings are kept only for the booking draft keys (service, date, slot).
 */
export function safePatientReturnTo(
  raw: string | null | undefined,
  fallback = "/patient/book"
): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) {
    return fallback;
  }

  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  let url: URL;
  try {
    url = new URL(withSlash, "http://careq.local");
  } catch {
    return fallback;
  }

  const path = url.pathname.replace(/\/+$/, "") || "/";
  const allowed = ALLOWED_PREFIXES.find((p) => path === p || path.startsWith(`${p}/`));
  if (!allowed) return fallback;

  if (path === "/patient/book" || path.startsWith("/patient/book/")) {
    const params = new URLSearchParams();
    for (const key of ["service", "date", "slot"] as const) {
      const v = url.searchParams.get(key);
      if (v && /^[\w-]+$/.test(v)) params.set(key, v);
    }
    const q = params.toString();
    return q ? `${path}?${q}` : path;
  }

  return path;
}
