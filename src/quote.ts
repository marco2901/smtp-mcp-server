// Reply and forward bodies the way Outlook builds them: own text first,
// a separator line, a German header block (Von, Gesendet, An, Cc, Betreff)
// in Europe/Berlin time, then the original. Produces an HTML part and a
// plain-text alternative that reads well on its own.

export type Addr = { address?: string; name?: string };

export const TIME_ZONE = "Europe/Berlin";

export type QuoteMode = "html" | "text" | "none";

/** Default typography around the caller's own HTML. */
export const OWN_WRAPPER_STYLE = "font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:1.4";
const P_MARGIN = "margin:0 0 12px 0";
const LIST_STYLE = "margin:0 0 12px 0;padding-left:20px";
/** Frame around the quoted original. */
export const ORIGINAL_STYLE = "border-left:2px solid #ccc;padding-left:8px";
const NESTED_QUOTE_STYLE = "margin:0 0 0 4px;border-left:2px solid #ccc;padding-left:8px";
const SEPARATOR_STYLE = "border:none;border-top:solid #E1E1E1 1.0pt;padding:3.0pt 0cm 0cm 0cm;margin-top:12px";
const HEADER_STYLE = "margin:0 0 12px 0;font-family:Calibri,Arial,sans-serif;font-size:11pt";

const TEXT_SEPARATOR = "________________________________";
export const FORWARD_LINE = "-------- Weitergeleitete Nachricht --------";
const TEXT_WIDTH = 76;

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  szlig: "ß",
  euro: "€",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  bdquo: "„",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  sbquo: "‚",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  deg: "°",
  sup2: "²",
  sup3: "³",
  para: "¶",
  sect: "§",
  times: "×",
  shy: "",
  zwnj: "",
  zwj: "",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi, (m, ent: string) => {
    if (ent[0] === "#") {
      const code = ent[1] === "x" || ent[1] === "X" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return m;
      return code === 0xa0 ? " " : String.fromCodePoint(code);
    }
    return ent in NAMED_ENTITIES ? NAMED_ENTITIES[ent] : m;
  });
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------------------
// Redirect links (Microsoft Safe Links, Hornetsecurity)

function isRedirectHost(host: string): boolean {
  const h = host.toLowerCase();
  return h.endsWith("safelinks.protection.outlook.com") || /(^|\.)hornetsecurity\.com$/.test(h);
}

/**
 * Target of a Safe Links or Hornetsecurity redirect, if it stands unambiguously
 * in one u= (or Safe Links' url=) parameter. Otherwise the URL is returned unchanged.
 */
export function unwrapRedirect(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!/^https?:$/.test(parsed.protocol) || !isRedirectHost(parsed.hostname)) return url;
  const candidates = [...parsed.searchParams.getAll("u"), ...parsed.searchParams.getAll("url")];
  if (candidates.length !== 1) return url;
  const target = candidates[0].trim();
  if (!/^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(target)) return url;
  try {
    new URL(target);
  } catch {
    return url;
  }
  return target;
}

const URL_RE = /https?:\/\/[^\s"'<>()]+/gi;

/** Replace redirect links in HTML (attribute values and text) by their targets. */
export function unwrapRedirectsHtml(html: string): string {
  return html.replace(URL_RE, (m) => {
    const target = unwrapRedirect(decodeEntities(m));
    return target === decodeEntities(m) ? m : escapeHtml(target);
  });
}

/** Replace redirect links in plain text by their targets. */
export function unwrapRedirectsText(text: string): string {
  return text.replace(URL_RE, (m) => unwrapRedirect(m));
}

// ---------------------------------------------------------------------------
// HTML to text

/**
 * HTML to readable plain text: paragraphs separated by a blank line, list items
 * as "- ", links as "Text (URL)", entities decoded.
 */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head[\s>][\s\S]*?<\/head>/gi, "")
    .replace(/<(style|script|title)[\s>][\s\S]*?<\/\1>/gi, "")
    .replace(/\r\n?/g, "\n")
    // Line breaks inside the HTML source carry no meaning.
    .replace(/[ \t]*\n[ \t]*/g, " ");

  // Links: "Text (URL)", or just the text when it already is the URL.
  s = s.replace(
    /<a\s[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi,
    (_m, h1, h2, h3, inner: string) => {
      const href = unwrapRedirect(decodeEntities((h1 ?? h2 ?? h3 ?? "").trim()));
      const label = decodeEntities(inner.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      const bare = href.replace(/^mailto:/i, "");
      if (!href || /^(#|javascript:)/i.test(href)) return label;
      if (!label || label === href || label === bare || unwrapRedirect(label) === href) return bare;
      return `${label} (${bare})`;
    }
  );

  s = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li(\s[^>]*)?>/gi, "\u0001- ")
    // Paragraph-like blocks end with a blank line, other blocks with a line break.
    .replace(/<\/(p|h[1-6]|ul|ol|table|blockquote|pre)>/gi, "\u0002")
    .replace(/<\/?(p|div|li|tr|h[1-6]|blockquote|pre|table|ul|ol)(\s[^>]*)?>/gi, "\u0001")
    .replace(/<hr(\s[^>]*)?\/?>/gi, "\u0001\u0002")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]*[\u0001\u0002][\u0001\u0002 \t]*/g, (m) => (m.includes("\u0002") ? "\n\n" : "\n"));
  s = decodeEntities(s);
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Kept for callers of the earlier API. */
export const stripHtml = htmlToText;

// ---------------------------------------------------------------------------
// Own text

/** Plain text to HTML: blank lines make paragraphs, "- " blocks make lists, single breaks <br>. */
export function textToHtml(text: string): string {
  const paras = text.replace(/\r\n?/g, "\n").trim().split(/\n[ \t]*\n+/);
  return paras
    .filter((p) => p.trim() !== "")
    .map((p) => {
      const lines = p.split("\n");
      if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) {
        const items = lines.map((l) => `<li>${escapeHtml(l.replace(/^\s*[-*•]\s+/, ""))}</li>`).join("\n");
        return `<ul style="${LIST_STYLE}">\n${items}\n</ul>`;
      }
      return `<p style="${P_MARGIN}">${lines.map(escapeHtml).join("<br>\n")}</p>`;
    })
    .join("\n");
}

/** Adds the default margins to <p>, <ul> and <ol> that do not set a margin themselves. */
export function styleBlocks(html: string): string {
  return html.replace(/<(p|ul|ol)(\s[^>]*)?>/gi, (m, tag: string, attrs: string | undefined) => {
    const add = tag.toLowerCase() === "p" ? P_MARGIN : LIST_STYLE;
    const a = attrs || "";
    const style = /\sstyle\s*=\s*(["'])([\s\S]*?)\1/i.exec(a);
    if (!style) return `<${tag}${a} style="${add}">`;
    if (/(^|;)\s*margin\s*:/i.test(style[2])) return m;
    const merged = `${add};${style[2]}`;
    return `<${tag}${a.replace(style[0], ` style=${style[1]}${merged}${style[1]}`)}>`;
  });
}

const WRAPPER_TAGS = new Set(["div", "table", "section", "article", "main", "center", "font"]);

/** True when the whole fragment is a single wrapper element (<div …>…</div> and the like). */
export function hasOwnWrapper(html: string): boolean {
  const s = html.trim();
  const open = /^<([a-z]+)\b[^>]*>/i.exec(s);
  if (!open) return false;
  const tag = open[1].toLowerCase();
  if (!WRAPPER_TAGS.has(tag)) return false;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  let depth = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m[0].endsWith("/>")) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return re.lastIndex === s.length;
  }
  return false;
}

/** The caller's own part as HTML, with default typography unless they sent their own wrapper. */
export function ownHtml(body: string | undefined, html: string | undefined): string {
  let inner: string;
  if (html && html.trim()) {
    inner = styleBlocks(splitHtml(html).body);
    if (hasOwnWrapper(inner)) return inner;
  } else if (body && body.trim()) {
    inner = textToHtml(body);
  } else {
    return "";
  }
  return `<div style="${OWN_WRAPPER_STYLE}">\n${inner}\n</div>`;
}

/** The caller's own part as text: body if given, otherwise derived from html. */
export function ownText(body: string | undefined, html: string | undefined): string {
  if (body && body.trim()) return body.replace(/\r\n?/g, "\n").trimEnd();
  if (html && html.trim()) return htmlToText(html);
  return "";
}

// ---------------------------------------------------------------------------
// Original HTML

/**
 * Splits an HTML document into its <style> blocks and its body content.
 * <html>, <head>, <body>, scripts, meta/link/base/title and event handlers are removed.
 */
export function splitHtml(html: string): { styles: string; body: string; bodyStyle: string } {
  let s = html.replace(/<script[\s>][\s\S]*?<\/script>/gi, "");
  const styles: string[] = [];
  s = s.replace(/<style[\s>][\s\S]*?<\/style>/gi, (m) => {
    styles.push(m.trim());
    return "";
  });
  let bodyStyle = "";
  const body = /<body([^>]*)>([\s\S]*?)(<\/body>|$)/i.exec(s);
  if (body) {
    const st = /\sstyle\s*=\s*(["'])([\s\S]*?)\1/i.exec(body[1]);
    if (st) bodyStyle = st[2].trim();
    s = body[2];
  }
  s = s
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<head[\s>][\s\S]*?<\/head>/gi, "")
    .replace(/<title[\s>][\s\S]*?<\/title>/gi, "")
    .replace(/<\/?(html|body|head|meta|base|link)(\s[^>]*)?\/?>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .trim();
  return { styles: styles.join("\n"), body: s, bodyStyle };
}

/** Body content of an HTML document with redirect links resolved (styles dropped). */
export function cleanHtmlBody(html: string): string {
  return unwrapRedirectsHtml(splitHtml(html).body);
}

// ---------------------------------------------------------------------------
// Original plain text

/** Plain text with ">" quote levels as nested blockquotes, one <br> per line. */
export function quotedTextToHtml(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  let out = "";
  let level = 0;
  for (const raw of lines) {
    const m = /^((?:>[ \t]?)+)/.exec(raw);
    const want = m ? (m[1].match(/>/g) || []).length : 0;
    const line = m ? raw.slice(m[1].length) : raw;
    while (level < want) {
      out += `<blockquote style="${NESTED_QUOTE_STYLE}">\n`;
      level++;
    }
    while (level > want) {
      out += "</blockquote>\n";
      level--;
    }
    out += `${escapeHtml(line)}<br>\n`;
  }
  while (level > 0) {
    out += "</blockquote>\n";
    level--;
  }
  return out.trimEnd();
}

/** Wraps one line at `width` characters on spaces; long words stay whole. */
export function wrapLine(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const words = line.split(/ +/);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= width) cur += " " + w;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Every line prefixed with "> " (">" for empty lines), wrapped at 76 characters. */
export function quoteText(text: string, width = TEXT_WIDTH): string {
  const out: string[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = /^((?:>[ \t]?)*)(.*)$/.exec(raw)!;
    const inner = m[1].replace(/[ \t]/g, "");
    const prefix = `>${inner}${inner || m[2] ? " " : ""}`;
    if (!m[2]) {
      out.push(`>${inner}`);
      continue;
    }
    for (const part of wrapLine(m[2].trimEnd(), Math.max(20, width - prefix.length))) out.push(prefix + part);
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Header block

/** "Dienstag, 8. Dezember 2026 09:29" in Europe/Berlin. */
export function formatSentDe(date: Date | string | undefined): string {
  if (!date) return "";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("de-DE", {
    timeZone: TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${get("weekday")}, ${get("day")}. ${get("month")} ${get("year")} ${get("hour")}:${get("minute")}`;
}

export function formatAddr(a: Addr): string {
  if (a.name && a.address) return `${a.name} <${a.address}>`;
  return a.address || a.name || "";
}

export function formatAddrList(list: Addr[]): string {
  return list.map(formatAddr).filter(Boolean).join("; ");
}

function formatAddrListHtml(list: Addr[]): string {
  return list
    .map((a) => {
      if (!a.address) return escapeHtml(a.name || "");
      const link = `<a href="mailto:${escapeHtml(a.address)}">${escapeHtml(a.address)}</a>`;
      return a.name ? `${escapeHtml(a.name)} &lt;${link}&gt;` : link;
    })
    .filter(Boolean)
    .join("; ");
}

export type Original = {
  from: Addr[];
  to: Addr[];
  cc: Addr[];
  date?: Date | string;
  subject?: string;
  text?: string;
  html?: string | false;
};

function headerRows(o: Original): { label: string; text: string; html: string }[] {
  const sent = formatSentDe(o.date);
  const rows = [
    { label: "Von", text: formatAddrList(o.from), html: formatAddrListHtml(o.from) },
    { label: "Gesendet", text: sent, html: escapeHtml(sent) },
    { label: "An", text: formatAddrList(o.to), html: formatAddrListHtml(o.to) },
  ];
  if (o.cc.length) rows.push({ label: "Cc", text: formatAddrList(o.cc), html: formatAddrListHtml(o.cc) });
  rows.push({ label: "Betreff", text: o.subject || "", html: escapeHtml(o.subject || "") });
  return rows;
}

/** Header block as text: "Von: …", "Gesendet: …", "An: …", "Cc: …", "Betreff: …". */
export function headerText(o: Original): string {
  return headerRows(o)
    .map((r) => `${r.label}: ${r.text}`)
    .join("\n");
}

export function headerHtml(o: Original): string {
  return headerRows(o)
    .map((r) => `<b>${r.label}:</b> ${r.html}`)
    .join("<br>\n");
}

// ---------------------------------------------------------------------------
// Bodies

function originalText(o: Original): string {
  const t = (o.text || "").replace(/\r\n?/g, "\n").trim();
  if (t) return unwrapRedirectsText(t);
  return o.html ? htmlToText(o.html) : "";
}

function originalHtml(o: Original, mode: QuoteMode): { styles: string; html: string } {
  if (mode === "html" && o.html) {
    const { styles, body, bodyStyle } = splitHtml(o.html);
    if (body) {
      const inner = unwrapRedirectsHtml(body);
      return { styles, html: bodyStyle ? `<div style="${escapeHtml(bodyStyle)}">\n${inner}\n</div>` : inner };
    }
  }
  return { styles: "", html: quotedTextToHtml(originalText(o)) };
}

function htmlDocument(styles: string, inner: string): string {
  return (
    `<!DOCTYPE html>\n<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8">` +
    (styles ? `\n${styles}\n` : "") +
    `</head>\n<body>\n${inner}\n</body></html>`
  );
}

export type Own = { body?: string; html?: string };

function build(own: Own, o: Original, mode: QuoteMode, forward: boolean): { text: string; html: string } {
  const myText = ownText(own.body, own.html);
  const myHtml = ownHtml(own.body, own.html);
  if (mode === "none") {
    return { text: myText ? `${myText}\n` : "", html: htmlDocument("", myHtml) };
  }

  const fwd = forward ? `${FORWARD_LINE}\n` : "";
  const text =
    (myText ? `${myText}\n\n` : "") +
    `${TEXT_SEPARATOR}\n${fwd}${headerText(o)}\n\n` +
    `${quoteText(originalText(o))}\n`;

  const orig = originalHtml(o, mode);
  const html = htmlDocument(
    orig.styles,
    (myHtml ? `${myHtml}\n` : "") +
      `<div style="${SEPARATOR_STYLE}">\n` +
      `<p style="${HEADER_STYLE}">` +
      (forward ? `${FORWARD_LINE}<br>\n` : "") +
      `${headerHtml(o)}</p>\n</div>\n` +
      `<div style="${ORIGINAL_STYLE}">\n${orig.html}\n</div>`
  );
  return { text, html };
}

export function buildReplyBodies(own: Own, o: Original, mode: QuoteMode = "html"): { text: string; html: string } {
  return build(own, o, mode, false);
}

export function buildForwardBodies(own: Own, o: Original, mode: QuoteMode = "html"): { text: string; html: string } {
  return build(own, o, mode, true);
}

// ---------------------------------------------------------------------------
// Subjects

const REPLY_PREFIX = /^\s*(?:(?:aw|re|antw)\s*(?:\[\d+\])?\s*:\s*)+/i;
const FORWARD_PREFIX = /^\s*(?:(?:wg|fw|fwd)\s*(?:\[\d+\])?\s*:\s*)+/i;

/** Exactly one "AW: " in front; existing AW:/Re: are not stacked. */
export function replySubject(subject: string | undefined): string {
  return `AW: ${(subject || "").replace(REPLY_PREFIX, "").trim()}`;
}

/** Exactly one "WG: " in front; existing WG:/Fw:/Fwd: are not stacked. */
export function forwardSubject(subject: string | undefined): string {
  return `WG: ${(subject || "").replace(FORWARD_PREFIX, "").trim()}`;
}

// ---------------------------------------------------------------------------
// Parts of the original

type Part = Record<string, unknown>;

function cidOf(a: any): string {
  return String(a?.cid || "").replace(/[<>]/g, "");
}

/** Content-IDs the original HTML references via cid: (mailparser keeps them with keepCidLinks). */
export function referencedCids(p: { html?: unknown; attachments?: any[] }): Set<string> {
  const html = typeof p.html === "string" ? p.html : "";
  const out = new Set<string>();
  for (const a of p.attachments || []) {
    const cid = cidOf(a);
    if (cid && html.includes(`cid:${cid}`)) out.add(cid);
  }
  return out;
}

/**
 * Splits the original's parts into inline images the HTML quote shows (Content-ID kept,
 * so nodemailer builds multipart/related) and real attachments (Content-ID dropped, so
 * they land in multipart/mixed). Inline images are left out when the HTML quote is not used.
 */
export function originalParts(
  p: { html?: unknown; attachments?: any[] },
  mode: QuoteMode
): { inline: Part[]; files: Part[] } {
  const refs = referencedCids(p);
  const inline: Part[] = [];
  const files: Part[] = [];
  for (const a of p.attachments || []) {
    const cid = cidOf(a);
    if (cid && refs.has(cid)) {
      if (mode === "html")
        inline.push({
          filename: a.filename || "image",
          content: a.content,
          contentType: a.contentType,
          cid,
          contentDisposition: "inline",
        });
      continue;
    }
    files.push({
      filename: a.filename || "attachment",
      content: a.content,
      contentType: a.contentType,
      contentDisposition: "attachment",
    });
  }
  return { inline, files };
}
