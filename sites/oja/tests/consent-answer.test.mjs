// S1.7 re-pin (upstream issue #284): the runtime treats only "allow", "always" and "decline" from the onConsent hook as
// answers. Anything else, a missing answer included, declines the partner call. Oja's AssistantMount.consent
// (site.js) passes the runtime card's answer through unchanged, so a card that resolves to nothing now declines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../runtime/engine.js";

const INFO = { kind: "network", peerOrigin: "https://partner.example", peerLabel: "Partner" };

async function ask(answer) {
  const engine = new Engine({ originUrl: "https://caller.example" });
  engine.onConsent = async () => answer;
  return engine.requestConsent(INFO);
}

test("the documented answers keep their meaning", async () => {
  assert.equal(await ask("allow"), "allow");
  assert.equal(await ask("always"), "allow");
  assert.equal(await ask("decline"), "decline");
});

test("a missing or unknown consent answer declines the partner call", async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const answer of [undefined, null, "", "deny", "yes", "ALLOW", true, {}]) {
      assert.equal(await ask(answer), "decline", `answer ${JSON.stringify(answer)}`);
    }
  } finally {
    console.warn = warn;
  }
});
