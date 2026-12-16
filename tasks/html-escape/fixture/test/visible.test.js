import assert from "node:assert/strict";
import test from "node:test";
import { escapeHtml } from "../src/escape.js";

test("brackets", () => {
  assert.equal(escapeHtml("<b>"), "&lt;b&gt;");
});
