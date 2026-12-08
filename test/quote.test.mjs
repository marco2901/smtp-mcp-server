import { describe, it } from "node:test";
import assert from "node:assert/strict";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import { simpleParser } from "mailparser";
import {
  buildForwardBodies,
  buildReplyBodies,
  cleanHtmlBody,
  formatDateDe,
  replyHeaderDe,
  stripHtml,
} from "../build/quote.js";

const harris = { name: "Benjamin Harris", address: "info@unidomo.example" };

const original = (over = {}) => ({
  from: [harris],
  to: [{ name: "Marco Biegel", address: "m@example.org" }],
  cc: [],
  date: new Date("2026-11-26T08:57:40Z"),
  subject: "AW: Angebotsanfrage",
  text: "Guten Morgen Herr Biegel,\n\nanbei das Angebot.\n\nViele Grüße\nBenjamin Harris",
  html: false,
  ...over,
});

function compile(mail) {
  return new Promise((resolve, reject) =>
    new MailComposer(mail).compile().build((err, msg) => (err ? reject(err) : resolve(msg))),
  );
}

describe("Datum und Kopfzeile", () => {
  it("rechnet in Europe/Berlin (Winterzeit)", () => {
    assert.equal(formatDateDe(new Date("2026-11-26T08:57:40Z")), "26.11.2026 um 09:57");
  });
  it("rechnet in Europe/Berlin (Sommerzeit)", () => {
    assert.equal(formatDateDe(new Date("2026-07-01T22:30:00Z")), "02.07.2026 um 00:30");
  });
  it("baut die deutsche Kopfzeile", () => {
    assert.equal(
      replyHeaderDe([harris], new Date("2026-11-26T08:57:40Z")),
      "Am 26.11.2026 um 09:57 schrieb Benjamin Harris <info@unidomo.example>:",
    );
  });
  it("kommt ohne Datum aus", () => {
    assert.equal(replyHeaderDe([harris], undefined), "Benjamin Harris <info@unidomo.example> schrieb:");
  });
});

describe("stripHtml", () => {
  it("macht aus br, p, div und li echte Zeilen und dekodiert Entities", () => {
    const html =
      "<html><head><style>p{color:red}</style></head><body>" +
      "<p>Guten Morgen Herr Biegel,</p><p>&nbsp;</p>" +
      "<div>Preis: 570&nbsp;&euro; &amp; mehr<br>zweite Zeile</div>" +
      "<ul><li>eins</li><li>zwei</li></ul>" +
      "<p>Gr&uuml;&szlig;e &#8211; &#x263A;</p></body></html>";
    assert.equal(
      stripHtml(html),
      "Guten Morgen Herr Biegel,\n\nPreis: 570 € & mehr\nzweite Zeile\n• eins\n• zwei\nGrüße – ☺",
    );
  });
  it("ignoriert Zeilenumbrüche im Quelltext", () => {
    assert.equal(stripHtml("<p>ein\n  Satz</p>"), "ein Satz");
  });
});

describe("cleanHtmlBody", () => {
  it("nimmt nur den Body ohne Kopf, Skripte und Ereignisattribute", () => {
    const html =
      "<!DOCTYPE html><html><head><title>x</title><style>body{}</style></head>" +
      '<body class="b"><p onclick="evil()">Hallo</p><script>alert(1)</script></body></html>';
    assert.equal(cleanHtmlBody(html), "<p>Hallo</p>");
  });
});

describe("Antwort", () => {
  it("Textvariante: eigener Text, Kopfzeile, zitierte Zeilen", () => {
    const { text } = buildReplyBodies({ body: "Danke, ich bestelle.\n\nViele Grüße\nMarco Biegel" }, original());
    assert.equal(
      text,
      "Danke, ich bestelle.\n\nViele Grüße\nMarco Biegel\n\n" +
        "Am 26.11.2026 um 09:57 schrieb Benjamin Harris <info@unidomo.example>:\n" +
        "> Guten Morgen Herr Biegel,\n>\n> anbei das Angebot.\n>\n> Viele Grüße\n> Benjamin Harris\n",
    );
  });

  it("HTML-Variante aus Text: Absätze, Kopfzeile, blockquote", () => {
    const { html } = buildReplyBodies({ body: "Zeile 1\nZeile <2>\n\nAbsatz 2" }, original());
    assert.ok(html.includes('<p style="margin:0 0 1em 0">Zeile 1<br>\nZeile &lt;2&gt;</p>'));
    assert.ok(html.includes('<p style="margin:0 0 1em 0">Absatz 2</p>'));
    assert.ok(
      html.includes(
        'Am 26.11.2026 um 09:57 schrieb Benjamin Harris &lt;<a href="mailto:info@unidomo.example">info@unidomo.example</a>&gt;:',
      ),
    );
    assert.ok(
      html.includes('<blockquote type="cite" style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">'),
    );
    assert.ok(html.includes("Guten Morgen Herr Biegel,</p>"));
    assert.ok(html.indexOf("Absatz 2") < html.indexOf("<blockquote"));
  });

  it("nimmt das Original-HTML bereinigt in das Zitat", () => {
    const { html, text } = buildReplyBodies(
      { body: "ok" },
      original({
        text: "",
        html: "<html><head><style>.x{}</style></head><body><div>Hallo<br>Welt</div></body></html>",
      }),
    );
    assert.ok(html.includes("<div>Hallo<br>Welt</div>"));
    assert.ok(!html.includes(".x{}"));
    assert.equal(html.match(/<html>/g).length, 1);
    assert.ok(text.includes("> Hallo\n> Welt"));
  });

  it("nimmt eigenes HTML, wenn übergeben", () => {
    const { html } = buildReplyBodies({ body: "ok", html: "<b>fett</b>" }, original());
    assert.ok(html.includes("<div><b>fett</b></div>"));
  });

  it("ergibt multipart/alternative mit lesbarem Zitat", async () => {
    const bodies = buildReplyBodies({ body: "Danke." }, original());
    const raw = await compile({ from: "m@example.org", to: "info@unidomo.example", subject: "Re: x", ...bodies });
    assert.match(raw.toString(), /Content-Type: multipart\/alternative/);
    const parsed = await simpleParser(raw);
    assert.ok(parsed.text.includes("Am 26.11.2026 um 09:57 schrieb"));
    assert.ok(parsed.html.includes("<blockquote"));
  });
});

describe("Weiterleitung", () => {
  it("hat deutschen Kopf mit Von, Datum, Betreff, An", () => {
    const { text, html } = buildForwardBodies({ body: "Zur Info." }, original({ cc: [{ address: "cc@example.org" }] }));
    assert.equal(
      text,
      "Zur Info.\n\n---------- Weitergeleitete Nachricht ----------\n" +
        "Von: Benjamin Harris <info@unidomo.example>\n" +
        "Datum: 26.11.2026 um 09:57\n" +
        "Betreff: AW: Angebotsanfrage\n" +
        "An: Marco Biegel <m@example.org>\n" +
        "Cc: cc@example.org\n\n" +
        "Guten Morgen Herr Biegel,\n\nanbei das Angebot.\n\nViele Grüße\nBenjamin Harris\n",
    );
    assert.ok(html.includes("---------- Weitergeleitete Nachricht ----------<br>"));
    assert.ok(html.includes("Betreff: AW: Angebotsanfrage<br>"));
    assert.ok(html.includes('<blockquote type="cite"'));
  });

  it("kommt ohne eigenen Text aus", () => {
    const { text, html } = buildForwardBodies({}, original());
    assert.equal(text.startsWith("---------- Weitergeleitete Nachricht"), true);
    assert.ok(!html.includes("<div></div>"));
  });
});
