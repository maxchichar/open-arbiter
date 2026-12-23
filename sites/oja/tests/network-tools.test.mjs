// P1.3c: since agentic-web 588a6b1 an agent gets only the website actions its own `tools` list (each
// built as a toolbox agent). Without any, the runtime falls back to giving every agent every action.
// P5.1: the actions are split between oja_steward and oja_dealer (tests/network-split.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));

test("the agents together list exactly the manifest's agentTools, and each is built as a toolbox agent", () => {
  const want = read("agent-manifest.json").actions.agentTools.map((n) => `website_${n}`).sort();
  const { tools } = read("oja_market.network.json");
  const listed = new Set(tools.filter((a) => !a.toolbox).flatMap((a) => a.tools.filter((t) => t.startsWith("website_"))));
  assert.deepEqual([...listed].sort(), want);
  assert.deepEqual(tools.filter((a) => a.toolbox).map((a) => a.toolbox).sort(), want);
});
