import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { simpleParser } from "mailparser";
import {
  buildForwardBodies,
  buildReplyBodies,
  cleanHtmlBody,
  forwardSubject,
  formatSentDe,
  hasOwnWrapper,
  headerText,
  htmlToText,
  ownHtml,
  quoteText,
  quotedTextToHtml,
  replySubject,
  splitHtml,
  unwrapRedirect,
  unwrapRedirectsHtml,
  unwrapRedirectsText,
} from "../build/quote.js";
import { buildForwardMail, buildRaw, buildReplyMail } from "../build/tools/compose.js";

const harris = { name: "Benjamin Harris", address: "info@unidomo.example" };
const marco = { name: "Marco Biegel", address: "m@example.org" };

const original = (over = {}) => ({
  from: [harris],
  to: [marco],
  cc: [],
  date: new Date("2026-12-08T08:29:40Z"),
  subject: "AW: Angebotsanfrage",
  text: "Guten Morgen Herr Biegel,\n\nanbei das Angebot.\n\nViele Grüße\nBenjamin Harris",
  html: false,
  ...over,
});

const OWN_HTML =
  "<p>Guten Tag Herr Harris,</p><p>danke für das Angebot. Zwei Punkte:</p>" +
  "<ul><li>Position 1 passt</li><li>Position 2 bitte streichen</li></ul>" +
  "<p><b>Termin: Dienstag, 15.12.</b></p><p>Viele Grüße</p>";

// An Outlook-like original: four levels of history, a logo in the signature,
// a Safe Links link, a PDF attachment, head styles and a script.
const LOGO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  "base64",
);
const SAFE =
  "https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fwww.unidomo.example%2Fangebot%3Fid%3D7%26v%3D2&data=05%7C02&sdata=abc&reserved=0";
const ORIGINAL_HTML =
  "<html><head><meta charset=utf-8><style>p.MsoNormal{margin:0cm;font-family:Calibri}</style>" +
  "<script>alert(1)</script></head><body lang=DE style=\"word-wrap:break-word\">" +
  "<div class=WordSection1><p class=MsoNormal>Guten Morgen Herr Biegel,</p>" +
  `<p class=MsoNormal>das Angebot finden Sie <a href="${SAFE.replace(/&/g, "&amp;")}">hier</a>.</p>` +
  '<p class=MsoNormal>Viele Grüße<br>Benjamin Harris<br><img src="cid:logo001@unidomo" alt="uniDomo"></p>' +
  "<div style='border:none;border-top:solid #E1E1E1 1.0pt'><p class=MsoNormal><b>Von:</b> Marco Biegel<br>" +
  "<b>Gesendet:</b> Montag, 7. Dezember 2026 17:02</p></div>" +
  "<p class=MsoNormal>Ebene 2</p><blockquote><p>Ebene 3</p><blockquote><p>Ebene 4</p></blockquote></blockquote>" +
  "</div></body></html>";

function outlookOriginalRaw() {
  return buildRaw({
    from: '"Benjamin Harris" <info@unidomo.example>',
    to: '"Marco Biegel" <m@example.org>',
    cc: "team@unidomo.example, m@example.org",
    subject: "AW: Re: AW: Angebotsanfrage",
    date: new Date("2026-12-08T08:29:00Z"),
    messageId: "<orig-4@unidomo.example>",
    references: "<orig-1@example.org> <orig-2@unidomo.example> <orig-3@example.org>",
    text:
      "Guten Morgen Herr Biegel,\n\ndas Angebot finden Sie hier <" +
      SAFE +
      ">.\n\nViele Grüße\nBenjamin Harris\n\n> Ebene 2\n>> Ebene 3\n>>> Ebene 4",
    html: ORIGINAL_HTML,
    attachments: [
      { filename: "image001.png", content: LOGO, contentType: "image/png", cid: "logo001@unidomo" },
      { filename: "Angebot.pdf", content: Buffer.from("%PDF-1.4 test"), contentType: "application/pdf" },
    ],
  });
}

async function parsedOriginal() {
  return simpleParser(await outlookOriginalRaw(), { keepCidLinks: true });
}

/** MIME tree as nested content types, e.g. "multipart/mixed(multipart/alternative(text/plain,…),…)". */
function mimeTree(raw) {
  const src = raw.toString("latin1");
  const parse = (block) => {
    const ct = /^Content-Type:\s*([^;\r\n]+)(?:[^\r\n]*(?:\r?\n[ \t][^\r\n]*)*)/im.exec(block);
    if (!ct) return "text/plain";
    const type = ct[1].trim().toLowerCase();
    if (!type.startsWith("multipart/")) return type;
    const boundary = /boundary="?([^";\r\n]+)"?/i.exec(ct[0])[1];
    const pieces = block.split(`--${boundary}`).slice(1, -1);
    return `${type}(${pieces.map((p) => parse(p.replace(/^\r?\n/, ""))).join(",")})`;
  };
  return parse(src);
}

describe("Kopf", () => {
  it("Gesendet auf Deutsch in Europe/Berlin (Winterzeit)", () => {
    assert.equal(formatSentDe(new Date("2026-12-08T08:29:40Z")), "Dienstag, 8. Dezember 2026 09:29");
  });
  it("Gesendet in Sommerzeit über Mitternacht", () => {
    assert.equal(formatSentDe(new Date("2026-07-01T22:30:00Z")), "Donnerstag, 2. Juli 2026 00:30");
  });
  it("Von, Gesendet, An, Cc, Betreff wie Outlook", () => {
    assert.equal(
      headerText(original({ cc: [{ address: "team@unidomo.example" }, { name: "Eva", address: "e@x.example" }] })),
      "Von: Benjamin Harris <info@unidomo.example>\n" +
        "Gesendet: Dienstag, 8. Dezember 2026 09:29\n" +
        "An: Marco Biegel <m@example.org>\n" +
        "Cc: team@unidomo.example; Eva <e@x.example>\n" +
        "Betreff: AW: Angebotsanfrage",
    );
  });
  it("lässt Cc ohne Empfänger weg", () => {
    assert.ok(!headerText(original()).includes("Cc:"));
  });
  it("HTML-Kopf mit fetten Feldnamen nach Trennlinie und eigenem Text", () => {
    const { html } = buildReplyBodies({ html: OWN_HTML }, original());
    assert.ok(html.includes("<b>Von:</b> Benjamin Harris &lt;<a href=\"mailto:info@unidomo.example\">"));
    assert.ok(html.includes("<b>Gesendet:</b> Dienstag, 8. Dezember 2026 09:29<br>"));
    assert.ok(html.includes("<b>Betreff:</b> AW: Angebotsanfrage</p>"));
    const own = html.indexOf("Viele Grüße</p>");
    const line = html.indexOf("border-top:solid #E1E1E1");
    const head = html.indexOf("<b>Von:</b>");
    const orig = html.indexOf('<div style="border-left:2px solid #ccc;padding-left:8px">');
    assert.ok(own > 0 && own < line && line < head && head < orig);
  });
});

describe("Betreff", () => {
  it("setzt genau ein AW:", () => {
    assert.equal(replySubject("Angebotsanfrage"), "AW: Angebotsanfrage");
    assert.equal(replySubject("AW: Angebotsanfrage"), "AW: Angebotsanfrage");
    assert.equal(replySubject("Re: AW: RE: Angebotsanfrage"), "AW: Angebotsanfrage");
    assert.equal(replySubject("re:Angebotsanfrage"), "AW: Angebotsanfrage");
    assert.equal(replySubject("AW: WG: Angebot"), "AW: WG: Angebot");
    assert.equal(replySubject(undefined), "AW: ");
  });
  it("setzt genau ein WG:", () => {
    assert.equal(forwardSubject("AW: Angebot"), "WG: AW: Angebot");
    assert.equal(forwardSubject("Fwd: WG: Angebot"), "WG: Angebot");
  });
});

describe("Link-Bereinigung", () => {
  it("führt Safe Links auf die Ziel-URL zurück", () => {
    assert.equal(unwrapRedirect(SAFE), "https://www.unidomo.example/angebot?id=7&v=2");
  });
  it("führt Hornetsecurity-Links mit u= zurück", () => {
    assert.equal(
      unwrapRedirect("https://atpscan.global.hornetsecurity.com/index.php?atp_str=xyz&u=https%3A%2F%2Fexample.org%2Fa"),
      "https://example.org/a",
    );
  });
  it("führt Hornetsecurity v5 (atpscan, viele Parameter) zurück, auch im Text", () => {
    const hs =
      "https://atpscan.global.hornetsecurity.com/eu/v5?d=KqkB&f=b871&i=&j=MX&k=WWAX&m=26UN&n=FZ20&r=pAst&s=d1c5" +
      "&u=https%3A%2F%2Funidomo.de%2Fdvi.pdf";
    assert.equal(unwrapRedirect(hs), "https://unidomo.de/dvi.pdf");
    assert.equal(
      unwrapRedirectsText(`Datenverarbeitungsinformationen<${hs}>`),
      "Datenverarbeitungsinformationen<https://unidomo.de/dvi.pdf>",
    );
  });
  it("lässt mehrdeutige und fremde Links stehen", () => {
    const twice = "https://eur01.safelinks.protection.outlook.com/?u=https%3A%2F%2Fa.example&url=https%3A%2F%2Fb.example";
    assert.equal(unwrapRedirect(twice), twice);
    const noTarget = "https://eur01.safelinks.protection.outlook.com/?url=javascript%3Aalert(1)";
    assert.equal(unwrapRedirect(noTarget), noTarget);
    const other = "https://tracker.example/?u=https%3A%2F%2Fexample.org";
    assert.equal(unwrapRedirect(other), other);
  });
  it("ersetzt im HTML mit &amp; im Attribut", () => {
    const html = `<a href="${SAFE.replace(/&/g, "&amp;")}">hier</a>`;
    assert.equal(
      unwrapRedirectsHtml(html),
      '<a href="https://www.unidomo.example/angebot?id=7&amp;v=2">hier</a>',
    );
  });
});

describe("Original-HTML bereinigen", () => {
  it("entfernt html, head, body und Skripte, behält Styles", () => {
    const { styles, body, bodyStyle } = splitHtml(ORIGINAL_HTML);
    assert.equal(styles, "<style>p.MsoNormal{margin:0cm;font-family:Calibri}</style>");
    assert.equal(bodyStyle, "word-wrap:break-word");
    assert.ok(!/<\/?(html|head|body|script|meta)\b/i.test(body));
    assert.ok(body.startsWith("<div class=WordSection1>"));
  });
  it("entfernt Ereignisattribute und javascript:-Links", () => {
    assert.equal(
      cleanHtmlBody('<body><p onclick="x()">a <a href="javascript:alert(1)">b</a></p></body>'),
      '<p>a <a href="#">b</a></p>',
    );
  });
  it("Styles des Originals stehen im Kopf der Antwort, Skripte nicht", () => {
    const { html } = buildReplyBodies({ html: OWN_HTML }, original({ html: ORIGINAL_HTML }));
    assert.ok(/<head>[\s\S]*p\.MsoNormal\{margin:0cm[\s\S]*<\/head>/.test(html));
    assert.ok(!html.includes("<script"));
    assert.equal(html.match(/<html>/g).length, 1);
    assert.equal(html.match(/<body>/g).length, 1);
    assert.ok(html.includes('<div style="word-wrap:break-word">'));
    assert.ok(html.includes("https://www.unidomo.example/angebot?id=7&amp;v=2"));
    assert.ok(!html.includes("safelinks"));
  });
});

describe("Eigener Text", () => {
  it("Wrapper und Abstände um übergebenes HTML", () => {
    const html = ownHtml(undefined, OWN_HTML);
    assert.ok(html.startsWith('<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:1.4">'));
    assert.ok(html.includes('<p style="margin:0 0 12px 0">Guten Tag Herr Harris,</p>'));
    assert.ok(html.includes('<ul style="margin:0 0 12px 0;padding-left:20px"><li>Position 1 passt</li>'));
  });
  it("kein zweiter Wrapper, wenn der Aufrufer einen schickt", () => {
    const own = '<div style="font-family:Arial"><p>Hallo</p><div>x</div></div>';
    assert.ok(hasOwnWrapper(own));
    assert.equal(ownHtml(undefined, own), '<div style="font-family:Arial"><p style="margin:0 0 12px 0">Hallo</p><div>x</div></div>');
    assert.ok(!hasOwnWrapper("<div>a</div><div>b</div>"));
    assert.ok(!hasOwnWrapper("<p>a</p>"));
  });
  it("lässt eigene Abstände stehen", () => {
    assert.ok(ownHtml(undefined, '<p style="margin:0">a</p>').includes('<p style="margin:0">a</p>'));
    assert.ok(ownHtml(undefined, '<p style="color:red">a</p>').includes('<p style="margin:0 0 12px 0;color:red">a</p>'));
  });
  it("body aus html: Absätze, Listen mit - , Links als Text (URL)", () => {
    assert.equal(
      htmlToText(
        OWN_HTML + '<p>Mehr <a href="https://example.org/x">auf der Seite</a> oder <a href="mailto:m@example.org">m@example.org</a></p>',
      ),
      "Guten Tag Herr Harris,\n\ndanke für das Angebot. Zwei Punkte:\n\n" +
        "- Position 1 passt\n- Position 2 bitte streichen\n\n" +
        "Termin: Dienstag, 15.12.\n\nViele Grüße\n\n" +
        "Mehr auf der Seite (https://example.org/x) oder m@example.org",
    );
  });
  it("Text ohne html wird zu Absätzen und Liste", () => {
    const html = ownHtml("Hallo,\n\n- eins\n- zwei\n\nGruß\nMarco", undefined);
    assert.ok(html.includes('<p style="margin:0 0 12px 0">Hallo,</p>'));
    assert.ok(html.includes("<li>eins</li>\n<li>zwei</li>"));
    assert.ok(html.includes("Gruß<br>\nMarco</p>"));
  });
  it("fügt keine Signatur ein", () => {
    const { html, text } = buildReplyBodies({ html: "<p>ok</p>" }, original());
    assert.ok(!/biegel24|Ingenieurb/i.test(html + text));
  });
});

describe("Original als Text", () => {
  it("escaped, <br> je Zeile, >-Ebenen als verschachtelte Blockquotes", () => {
    const html = quotedTextToHtml("Hallo <Welt>\n> Ebene 2\n>> Ebene 3\n> > > Ebene 4\nEnde");
    assert.equal(
      html.replace(/ style="[^"]*"/g, ""),
      "Hallo &lt;Welt&gt;<br>\n<blockquote>\nEbene 2<br>\n<blockquote>\nEbene 3<br>\n<blockquote>\n" +
        "Ebene 4<br>\n</blockquote>\n</blockquote>\n</blockquote>\nEnde<br>",
    );
  });
  it("Textvariante mit > und Umbruch bei 76 Zeichen", () => {
    const long = "Wort ".repeat(40).trim();
    const q = quoteText(`${long}\n\n> alt ${long}`);
    for (const l of q.split("\n")) assert.ok(l.length <= 76, l);
    assert.ok(q.startsWith("> Wort Wort"));
    assert.ok(q.includes("\n>\n>> alt Wort"));
    assert.ok(q.split("\n").filter((l) => l.startsWith(">> ")).length >= 3);
  });
  it("quote=text nimmt das Original als Text, auch wenn HTML da ist", () => {
    const { html } = buildReplyBodies({ html: "<p>ok</p>" }, original({ html: ORIGINAL_HTML }), "text");
    assert.ok(!html.includes("MsoNormal"));
    assert.ok(html.includes("Guten Morgen Herr Biegel,<br>"));
  });
  it("quote=none lässt den Verlauf weg", () => {
    const { html, text } = buildReplyBodies({ html: "<p>ok</p>" }, original(), "none");
    assert.equal(text, "ok\n");
    assert.ok(!html.includes("Von:"));
    assert.ok(!html.includes("Guten Morgen"));
  });
});

describe("Antwort als Mail", () => {
  it("Textvariante: eigener Text, Trennlinie, Kopf, zitiertes Original", () => {
    const { text } = buildReplyBodies({ html: OWN_HTML }, original());
    assert.equal(
      text,
      "Guten Tag Herr Harris,\n\ndanke für das Angebot. Zwei Punkte:\n\n" +
        "- Position 1 passt\n- Position 2 bitte streichen\n\nTermin: Dienstag, 15.12.\n\nViele Grüße\n\n" +
        "________________________________\n" +
        "Von: Benjamin Harris <info@unidomo.example>\n" +
        "Gesendet: Dienstag, 8. Dezember 2026 09:29\n" +
        "An: Marco Biegel <m@example.org>\n" +
        "Betreff: AW: Angebotsanfrage\n\n" +
        "> Guten Morgen Herr Biegel,\n>\n> anbei das Angebot.\n>\n> Viele Grüße\n> Benjamin Harris\n",
    );
  });

  it("MIME: related mit Logo in alternative, ohne Anhänge kein mixed", async () => {
    const p = await parsedOriginal();
    const mail = buildReplyMail(p, { uid: 1, html: OWN_HTML }, "m@example.org", new Set(["m@example.org"]));
    const raw = await buildRaw(mail);
    assert.equal(mimeTree(raw), "multipart/alternative(text/plain,multipart/related(text/html,image/png))");
    const back = await simpleParser(raw, { keepCidLinks: true });
    assert.ok(back.html.includes('src="cid:logo001@unidomo"'));
    assert.equal(back.attachments.length, 1);
    assert.equal(back.attachments[0].cid, "logo001@unidomo");
  });

  it("MIME: mit eigenem Anhang mixed außen", async () => {
    const p = await parsedOriginal();
    const mail = buildReplyMail(
      p,
      { uid: 1, html: OWN_HTML, attachments: [{ filename: "a.txt", content_base64: Buffer.from("x").toString("base64") }] },
      "m@example.org",
      new Set(),
    );
    assert.equal(
      mimeTree(await buildRaw(mail)),
      "multipart/mixed(multipart/alternative(text/plain,multipart/related(text/html,image/png)),text/plain)",
    );
  });

  it("MIME: quote=text ohne Inline-Bilder", async () => {
    const p = await parsedOriginal();
    const mail = buildReplyMail(p, { uid: 1, html: OWN_HTML, quote: "text" }, "m@example.org", new Set());
    assert.equal(mimeTree(await buildRaw(mail)), "multipart/alternative(text/plain,text/html)");
  });

  it("Header: In-Reply-To, References, Betreff, reply_all", async () => {
    const p = await parsedOriginal();
    const mail = buildReplyMail(p, { uid: 1, html: OWN_HTML, reply_all: true }, "m@example.org", new Set(["m@example.org"]));
    const back = await simpleParser(await buildRaw(mail));
    assert.equal(back.subject, "AW: Angebotsanfrage");
    assert.equal(back.inReplyTo, "<orig-4@unidomo.example>");
    assert.deepEqual(back.references, [
      "<orig-1@example.org>",
      "<orig-2@unidomo.example>",
      "<orig-3@example.org>",
      "<orig-4@unidomo.example>",
    ]);
    assert.equal(back.to.text, '"Benjamin Harris" <info@unidomo.example>');
    assert.equal(back.cc.text, "team@unidomo.example");
  });

  it("Textvariante aus dem Original: Kopf, > je Zeile, Ebenen, Link bereinigt", async () => {
    const p = await parsedOriginal();
    const mail = buildReplyMail(p, { uid: 1, html: OWN_HTML }, "m@example.org", new Set());
    const back = await simpleParser(await buildRaw(mail));
    assert.ok(back.text.includes("Gesendet: Dienstag, 8. Dezember 2026 09:29\n"));
    assert.ok(back.text.includes("Cc: team@unidomo.example; m@example.org\n"));
    assert.ok(back.text.includes("> das Angebot finden Sie hier\n> <https://www.unidomo.example/angebot?id=7&v=2>."));
    assert.ok(back.text.includes(">> Ebene 2\n>>> Ebene 3\n>>>> Ebene 4"));
    for (const l of back.text.split("\n").filter((x) => x.startsWith(">"))) assert.ok(l.length <= 76, l);
    assert.ok(back.html.includes("<b>Termin: Dienstag, 15.12.</b>"));
  });
});

describe("Weiterleitung", () => {
  it("Kopf mit Weitergeleitete Nachricht", () => {
    const { text, html } = buildForwardBodies({ html: "<p>Zur Info.</p>" }, original());
    assert.ok(
      text.startsWith(
        "Zur Info.\n\n________________________________\n-------- Weitergeleitete Nachricht --------\n" +
          "Von: Benjamin Harris <info@unidomo.example>\nGesendet: Dienstag, 8. Dezember 2026 09:29\n",
      ),
    );
    assert.ok(html.includes("-------- Weitergeleitete Nachricht --------<br>\n<b>Von:</b>"));
  });

  it("kommt ohne eigenen Text aus", () => {
    const { text, html } = buildForwardBodies({}, original());
    assert.ok(text.startsWith("________________________________\n-------- Weitergeleitete"));
    assert.ok(!html.includes("font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height"));
  });

  it("MIME: mixed mit Anhang des Originals, Logo bleibt inline", async () => {
    const p = await parsedOriginal();
    const mail = buildForwardMail(p, { uid: 1, to: "j@example.org", html: "<p>Zur Info.</p>" }, "m@example.org");
    const raw = await buildRaw(mail);
    assert.equal(
      mimeTree(raw),
      "multipart/mixed(multipart/alternative(text/plain,multipart/related(text/html,image/png)),application/pdf)",
    );
    const back = await simpleParser(raw, { keepCidLinks: true });
    assert.equal(back.subject, "WG: AW: Re: AW: Angebotsanfrage");
    const pdf = back.attachments.find((a) => a.filename === "Angebot.pdf");
    assert.equal(pdf.contentDisposition, "attachment");
    assert.equal(pdf.cid, undefined);
    assert.ok(back.html.includes('src="cid:logo001@unidomo"'));
    assert.ok(back.references.includes("<orig-4@unidomo.example>"));
  });

  it("quote=none behält die Anhänge, lässt das Logo weg", async () => {
    const p = await parsedOriginal();
    const mail = buildForwardMail(p, { uid: 1, to: "j@example.org", html: "<p>Anbei.</p>", quote: "none" }, "m@example.org");
    assert.equal(mimeTree(await buildRaw(mail)), "multipart/mixed(multipart/alternative(text/plain,text/html),application/pdf)");
  });
});
