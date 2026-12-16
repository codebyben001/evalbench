import assert from "node:assert/strict";
import test from "node:test";
import { escapeHtml } from "../../src/escape.js";

test("ampersand and quotes", () => {
  assert.equal(escapeHtml(`a<b>&"c"'`), "a&lt;b&gt;&amp;&quot;c&quot;&#39;");
});

test("does not double-escape brackets", () => {
  assert.equal(escapeHtml("<"), "&lt;");
  assert.equal(escapeHtml("&amp;"), "&amp;amp;");
});

test("plain text", () => {
  assert.equal(escapeHtml("ok"), "ok");
});
