// The Worker itself: src/proxy.js with the real network, clock and log.
import { handle } from "./proxy.js";

export default {
  fetch: (request, env, ctx) => handle(request, env, ctx, {
    fetch: (url, init) => fetch(url, init), sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }), now: Date.now, log: (line) => console.log(JSON.stringify(line)),
  }),
};
