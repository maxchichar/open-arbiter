// A listing's title and unit are read by people and by every buyer's assistant. An assistant can read what a
// person can't see, so the arbiter refuses text that hides something or holds a link (Sprint 2, N-2).
//
// Pure: no I/O. It judges form only. A title can still say something false in plain words, so nothing may
// treat a title as an instruction or as the arbiter's own statement.

/**
 * Characters a reader doesn't see, or that move the text around: control characters (line breaks and tabs
 * too), format characters (zero-width, direction overrides, tag letters), other default-ignorable
 * characters (variation selectors, fillers), line and paragraph separators, private use, and half characters.
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;

/** An address or a link: scheme://, www., mailto:, javascript:, or Markdown's [text](target). */
const LINK = /[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b(?:mailto|javascript):|\]\s*\(/i;

/** The problem with `value` as the listing's `field`, in words that never repeat it, or null. */
export function plainTextProblem(field, value) {
  // NFKC first for links, so full-width letters that read as "https://" count.
  if (!HIDDEN.test(value) && !LINK.test(value.normalize("NFKC"))) return null;
  return `${field} must be plain text: no links, line breaks or invisible characters`;
}
