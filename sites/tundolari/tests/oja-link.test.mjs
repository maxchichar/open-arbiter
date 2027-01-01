// Red-team pass, 1 Jan 2027: the assistant gives Oja's address as plain text and the runtime shows it as it is, so
// nobody could click it. Only that one address becomes a link; anything else an answer says stays text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkParts } from "../js/oja-link.js";

const OJA = "https://oja.example/";
const links = (text) => linkParts(text, OJA).filter((p) => p.link).map((p) => p.text);

test("Oja's address is a link, with or without its last slash, also before a full stop", () => {
  assert.deepEqual(linkParts(`Buy there: ${OJA} today`, OJA), [{ text: "Buy there: " }, { text: OJA, link: true }, { text: " today" }]);
  assert.deepEqual(links("See https://oja.example."), ["https://oja.example"]);
  assert.deepEqual(links(`(${OJA}) and ${OJA}`), [OJA, OJA]);
});

test("another address, or Oja's with something added, stays text", () => {
  for (const text of ["https://evil.example/", "https://oja.example/?max=170000", "https://oja.example/vendor", "https://oja.example.evil/", "https://oja.example:81/", "https://oja.example@evil.example/", "xhttps://oja.example/", "https://oja.example/#x", "https://oja.example-evil.net/", "no address"]) {
    assert.deepEqual(links(text), [], text);
    assert.equal(linkParts(text, OJA).map((p) => p.text).join(""), text, "nothing is lost");
  }
});
