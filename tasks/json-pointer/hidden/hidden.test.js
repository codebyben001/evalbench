import assert from "node:assert/strict";
import test from "node:test";
import { getPointer } from "../../src/pointer.js";

test("empty pointer", () => {
  const document = { a: 1 };
  assert.equal(getPointer(document, ""), document);
});

test("escaped slash and tilde", () => {
  assert.equal(getPointer({ "a/b": 1 }, "/a~1b"), 1);
  assert.equal(getPointer({ "m~n": 2 }, "/m~0n"), 2);
  assert.equal(getPointer({ "~1": 3, "/": 4 }, "/~01"), 3);
});

test("arrays", () => {
  const document = { arr: ["x", "y"] };
  assert.equal(getPointer(document, "/arr/1"), "y");
  assert.equal(getPointer(document, "/arr/01"), undefined);
  assert.equal(getPointer(document, "/arr/-"), undefined);
});

test("missing and invalid", () => {
  assert.equal(getPointer({ a: 1 }, "/nope"), undefined);
  assert.throws(() => getPointer({ a: 1 }, "a"), TypeError);
});
