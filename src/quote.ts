// Building reply and forward bodies the way Outlook and Apple Mail do:
// own text first, then a German header line ("Am … schrieb …:") and the
// original as an indented quote. Produces both an HTML and a plain-text
// variant so clients show a readable quote instead of one long line.

export type Addr = { address?: string; name?: string };

export const TIME_ZONE = "Europe/Berlin";

const QUOTE_STYLE = "margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex";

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
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** HTML to readable plain text: block ends and <br> become line breaks, entities are decoded. */
export function stripHtml(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head[\s>][\s\S]*?<\/head>/gi, "")
    .replace(/<(style|script|title)[\s>][\s\S]*?<\/\1>/gi, "")
    .replace(/\r\n?/g, "\n")
    // Line breaks inside the HTML source carry no meaning.
    .replace(/[ \t]*\n[ \t]*/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    // Block boundaries: a marker first, so that "</div><div>" gives one line break, not two.
    .replace(/<li(\s[^>]*)?>/gi, "\u0001• ")
    .replace(/<\/?(p|div|li|tr|h[1-6]|blockquote|pre|table|ul|ol)(\s[^>]*)?>/gi, "\u0001")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]*\u0001[\u0001 \t]*/g, "\n");
  s = decodeEntities(s);
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Plain text to HTML: escaped, blank lines become paragraphs, single line breaks <br>. */
export function textToHtml(text: string): string {
  const paras = text
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n[ \t]*\n+/);
  return paras
    .filter((p) => p.trim() !== "")
    .map((p) => `<p style="margin:0 0 1em 0">${escapeHtml(p).replace(/\n/g, "<br>\n")}</p>`)
    .join("\n");
}

/** Original HTML made safe to embed: body content only, no head, scripts, styles in head or event handlers. */
export function cleanHtmlBody(html: string): string {
  let s = html;
  const body = /<body[^>]*>([\s\S]*?)(<\/body>|$)/i.exec(s);
  if (body) s = body[1];
  return s
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<head[\s>][\s\S]*?<\/head>/gi, "")
    .replace(/<script[\s>][\s\S]*?<\/script>/gi, "")
    .replace(/<\/?(html|body|head|meta|title|base|link)(\s[^>]*)?\/?>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .trim();
}

function dateParts(d: Date) {
  const parts = new Intl.DateTimeFormat("de-DE", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return { date: `${get("day")}.${get("month")}.${get("year")}`, time: `${get("hour")}:${get("minute")}` };
}

/** "26.11.2026 um 09:57" in Europe/Berlin. */
export function formatDateDe(date: Date | string | undefined): string {
  if (!date) return "";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "";
  const { date: day, time } = dateParts(d);
  return `${day} um ${time}`;
}

export function formatAddr(a: Addr): string {
  if (a.name && a.address) return `${a.name} <${a.address}>`;
  return a.address || a.name || "";
}

export function formatAddrList(list: Addr[]): string {
  return list.map(formatAddr).filter(Boolean).join(", ");
}

function formatAddrListHtml(list: Addr[]): string {
  return list
    .map((a) => {
      if (!a.address) return escapeHtml(a.name || "");
      const link = `<a href="mailto:${escapeHtml(a.address)}">${escapeHtml(a.address)}</a>`;
      return a.name ? `${escapeHtml(a.name)} &lt;${link}&gt;` : link;
    })
    .filter(Boolean)
    .join(", ");
}

/** "Am 26.11.2026 um 09:57 schrieb Name <adresse>:" */
export function replyHeaderDe(from: Addr[], date: Date | string | undefined): string {
  const when = formatDateDe(date);
  const who = formatAddrList(from) || "unbekannt";
  return when ? `Am ${when} schrieb ${who}:` : `${who} schrieb:`;
}

function replyHeaderDeHtml(from: Addr[], date: Date | string | undefined): string {
  const when = formatDateDe(date);
  const who = formatAddrListHtml(from) || "unbekannt";
  return when ? `Am ${when} schrieb ${who}:` : `${who} schrieb:`;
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

function originalText(o: Original): string {
  const t = (o.text || "").trim();
  if (t) return t.replace(/\r\n?/g, "\n");
  return o.html ? stripHtml(o.html) : "";
}

function originalHtml(o: Original): string {
  if (o.html) {
    const cleaned = cleanHtmlBody(o.html);
    if (cleaned) return cleaned;
  }
  return textToHtml(originalText(o));
}

function ownHtml(body: string | undefined, html: string | undefined): string {
  if (html && html.trim()) return cleanHtmlBody(html);
  return body && body.trim() ? textToHtml(body) : "";
}

function htmlDocument(inner: string): string {
  return (
    `<!DOCTYPE html>\n<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head>\n` +
    `<body>\n${inner}\n</body></html>`
  );
}

function quoteText(text: string): string {
  return text
    .split("\n")
    .map((l) => (l ? `> ${l}` : ">"))
    .join("\n");
}

export function buildReplyBodies(own: { body: string; html?: string }, o: Original): { text: string; html: string } {
  const text = `${own.body.trimEnd()}\n\n${replyHeaderDe(o.from, o.date)}\n${quoteText(originalText(o))}\n`;
  const html = htmlDocument(
    `<div>${ownHtml(own.body, own.html)}</div>\n` +
      `<div><br></div>\n` +
      `<div>${replyHeaderDeHtml(o.from, o.date)}</div>\n` +
      `<blockquote type="cite" style="${QUOTE_STYLE}">\n${originalHtml(o)}\n</blockquote>`
  );
  return { text, html };
}

const FORWARD_LINE = "---------- Weitergeleitete Nachricht ----------";

export function buildForwardBodies(own: { body?: string; html?: string }, o: Original): { text: string; html: string } {
  const when = formatDateDe(o.date);
  const lines: [string, string, string][] = [
    ["Von", formatAddrList(o.from), formatAddrListHtml(o.from)],
    ["Datum", when, escapeHtml(when)],
    ["Betreff", o.subject || "", escapeHtml(o.subject || "")],
    ["An", formatAddrList(o.to), formatAddrListHtml(o.to)],
  ];
  if (o.cc.length) lines.push(["Cc", formatAddrList(o.cc), formatAddrListHtml(o.cc)]);

  const ownText = own.body && own.body.trim() ? `${own.body.trimEnd()}\n\n` : "";
  const text =
    `${ownText}${FORWARD_LINE}\n` +
    lines.map(([k, v]) => `${k}: ${v}`).join("\n") +
    `\n\n${originalText(o)}\n`;

  const own_ = ownHtml(own.body, own.html);
  const html = htmlDocument(
    (own_ ? `<div>${own_}</div>\n<div><br></div>\n` : "") +
      `<div>${FORWARD_LINE}<br>\n` +
      lines.map(([k, , v]) => `${k}: ${v}`).join("<br>\n") +
      `</div>\n<div><br></div>\n` +
      `<blockquote type="cite" style="${QUOTE_STYLE}">\n${originalHtml(o)}\n</blockquote>`
  );
  return { text, html };
}
