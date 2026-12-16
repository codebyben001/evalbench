import assert from "node:assert/strict";
import test from "node:test";
import { formatCsv } from "../../src/csv.js";

test("comma and quote", () => {
  assert.equal(formatCsv([["a,b", 'say "hi"']]), '"a,b","say ""hi"""');
});

test("newline and null", () => {
  assert.equal(
    formatCsv([
      ["a\nb", null],
      ["c", undefined],
    ]),
    '"a\nb",\r\nc,',
  );
});

test("two plain rows", () => {
  assert.equal(formatCsv([["a"], ["b"]]), "a\r\nb");
});
