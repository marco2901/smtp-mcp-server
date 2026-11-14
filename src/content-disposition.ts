/**
 * Build a Content-Disposition header value that is safe for a Node HTTP header
 * (ASCII only) while still carrying the real UTF-8 filename, per RFC 6266 / 5987.
 *
 * A raw non-ASCII filename (ü, ß, emoji, …) makes res.setHeader throw
 * ERR_INVALID_CHAR, so the quoted `filename` is an ASCII fallback and the real
 * name is in `filename*`. Names are capped so the header stays well-bounded.
 */
export function contentDispositionHeader(rawName: string): string {
  const name = (rawName || "attachment").slice(0, 200);
  const ascii =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "") // drop combining diacritics (ü -> u)
      .replace(/[^\x20-\x7E]/g, "_") // any remaining non-ASCII -> _
      .replace(/["\\]/g, "_") // no quotes/backslashes inside the quoted-string
      .trim() || "attachment";
  const utf8 = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
