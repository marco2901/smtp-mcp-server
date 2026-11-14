import { test } from "node:test";
import assert from "node:assert/strict";
import { contentDispositionHeader } from "../build/content-disposition.js";

test("ascii filename is passed through", () => {
  assert.equal(
    contentDispositionHeader("rechnung.pdf"),
    `attachment; filename="rechnung.pdf"; filename*=UTF-8''rechnung.pdf`
  );
});

test("umlaut: ascii fallback strips diacritics, filename* carries UTF-8", () => {
  const h = contentDispositionHeader("bv-biegel-bad-camberg-würges-v1.pdf");
  assert.match(h, /filename="bv-biegel-bad-camberg-wurges-v1\.pdf"/);
  assert.match(h, /filename\*=UTF-8''bv-biegel-bad-camberg-w%C3%BCrges-v1\.pdf/);
});

test("the header value is pure ASCII (safe for Node setHeader)", () => {
  for (const n of ["Haustür.pdf", "Größe ß.pdf", 'a"b.pdf', "🙂.pdf", "a".repeat(400) + ".pdf"]) {
    const h = contentDispositionHeader(n);
    // eslint-disable-next-line no-control-regex
    assert.ok(/^[\x20-\x7E]*$/.test(h), `non-ASCII in header for ${JSON.stringify(n)}: ${h}`);
  }
});

test("quotes and backslashes are removed from the quoted filename", () => {
  const h = contentDispositionHeader('a"b\\c.pdf');
  const m = h.match(/filename="([^"]*)"/);
  assert.ok(m);
  assert.ok(!m[1].includes('"') && !m[1].includes("\\"));
});

test("ß round-trips via filename*", () => {
  const h = contentDispositionHeader("Größe ß.pdf");
  assert.match(h, /filename\*=UTF-8''Gr%C3%B6%C3%9Fe%20%C3%9F\.pdf/);
});

test("emoji-only name keeps a usable ascii fallback", () => {
  const h = contentDispositionHeader("🙂.pdf");
  // 🙂 is a surrogate pair -> two underscores; the point is a pure-ASCII fallback.
  assert.match(h, /filename="_+\.pdf"/);
  assert.match(h, /filename\*=UTF-8''%F0%9F%99%82\.pdf/);
});

test("empty name falls back to attachment", () => {
  assert.match(contentDispositionHeader(""), /filename="attachment"/);
});

test("very long name is capped to 200 chars before encoding", () => {
  const h = contentDispositionHeader("x".repeat(500) + ".pdf");
  const m = h.match(/filename="([^"]*)"/);
  assert.ok(m && m[1].length <= 200);
});
