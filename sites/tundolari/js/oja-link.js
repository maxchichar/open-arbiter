// Makes Oja's address in the assistant's answers a link. The runtime shows a plain address as plain text, and the
// answers give it because people buy there (S1-7). Only that exact address, from config.js: whatever else an answer says,
// such as an address with something added, stays text.
import { OJA_PAGE } from "./config.js";

/** The text in parts, each { text } or { text, link: true } for `address`, with or without its last slash. */
export function linkParts(text, address) {
  const bare = address.replace(/\/$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const exact = new RegExp(`(?<![\\w/.@:-])${bare}(?:/(?![\\w/?#&=%@:-])|(?![\\w/?#&=%@:-]|\\.\\w))`, "g");
  const parts = [];
  let end = 0;
  for (const { 0: found, index } of text.matchAll(exact)) {
    if (index > end) parts.push({ text: text.slice(end, index) });
    parts.push({ text: found, link: true });
    end = index + found.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

function linkIn(message) {
  const walk = document.createTreeWalker(message, NodeFilter.SHOW_TEXT), found = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement.closest("a, pre, button, .ns-consent")) found.push(walk.currentNode);
  for (const node of found) {
    const parts = linkParts(node.data, OJA_PAGE);
    if (!parts.some((p) => p.link)) continue;
    node.replaceWith(...parts.map((p) => {
      if (!p.link) return p.text;
      const a = document.createElement("a");
      a.href = OJA_PAGE;
      a.textContent = p.text;
      a.target = "_blank";
      a.rel = "noopener noreferrer"; // as the runtime's own links
      return a;
    }));
  }
}

/** Watch the conversation: the runtime draws an answer again with each piece of it that arrives. */
export function linkOja(conversation) {
  if (!conversation) return;
  const all = () => conversation.querySelectorAll(".ns-msg.bot").forEach(linkIn);
  new MutationObserver(all).observe(conversation, { childList: true, characterData: true, subtree: true });
  all();
}
