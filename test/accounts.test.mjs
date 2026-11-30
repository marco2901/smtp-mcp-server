import { test } from "node:test";
import assert from "node:assert/strict";
import { isPlaceholder, setupProblem, parseAccounts } from "../build/accounts.js";

test("placeholders and empty values are detected", () => {
  for (const v of ["", "  ", undefined, null, "<PASSWORT_EINTRAGEN>", "CHANGE_ME", "change-me", "__SET_ME__", "TODO", "xxxx"]) {
    assert.equal(isPlaceholder(v), true, `expected placeholder: ${v}`);
  }
  for (const v of ["s3cr3t!", "verein@example.org", "<not-closed", "todo-list-pw"]) {
    assert.equal(isPlaceholder(v), false, `expected real value: ${v}`);
  }
});

const env = (pass) => ({
  MAIL_ACCOUNTS: JSON.stringify([
    {
      id: "verein",
      label: "Verein",
      imap: { host: "imap.example.org", user: "<ADRESSE_EINTRAGEN>", pass },
      smtp: { host: "smtp.example.org", user: "verein@example.org", pass: "real" },
    },
  ]),
});

test("unconfigured mailbox yields a clear message and needs_setup status", () => {
  const accounts = parseAccounts(env("<PASSWORT_EINTRAGEN>"));
  const msg = setupProblem(accounts.resolve("verein"), "imap");
  assert.match(msg, /Mailbox "verein" is not set up yet/);
  assert.match(msg, /user and pass are missing/);
  assert.throws(() => accounts.requireImap("verein"), /not set up yet/);
  assert.doesNotThrow(() => accounts.requireSmtp("verein"));
  assert.deepEqual(accounts.status(), [{ id: "verein", read: "missing_credentials", send: "ok" }]);
});

test("status never leaks credentials", () => {
  const accounts = parseAccounts(env("super-secret"));
  assert.doesNotMatch(JSON.stringify(accounts.status()), /super-secret|example\.org/);
});
