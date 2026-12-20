// P1.3c: since agentic-web 588a6b1 an agent gets only the website actions its own `tools` list (each
// built as a toolbox agent). Without any, the runtime falls back to giving every agent every action.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));

test("the front agent lists exactly the manifest's agentTools, and each is built as a toolbox agent", () => {
  const want = read("agent-manifest.json").actions.agentTools.map((n) => `website_${n}`).sort();
  const { tools } = read("oja_market.network.json");
  assert.deepEqual([...tools.find((a) => a.name === "oja_steward").tools].sort(), want);
  assert.deepEqual(tools.filter((a) => a.toolbox).map((a) => a.toolbox).sort(), want);
});
