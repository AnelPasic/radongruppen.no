# Customer-facing copy style (neutral starter)

**Authority:** Project-specific OWNER rules may make this stricter. Read this file with the current voice profile, Creative DNA and `AGENT-VOICE-INSTRUCTIONS.md` before writing customer-facing copy. Do not copy Medon/Optimalisering Oslo's brand personality to a new client.

## Hard punctuation rules for normal customer-facing prose

Use simple keyboard punctuation. These characters are **not allowed in ordinary customer-facing prose**: en/em dashes (`–`, `—`), nonbreaking/minus dashes (`‑`, `−`), curly quotation marks and guillemets (`“”‘’«»`), decorative ellipsis (`…`), Unicode text arrows (`→←↗↘`), middle dot (`·`) or decorative multiplication sign (`×`).

Write a plain hyphen (`-`), ASCII straight quotes, `->` for text arrows and `x` for a *decorative* times sign. Genuine mathematical equations or SVG/interface icons are not subject to editorial punctuation replacements. Use `...` sparingly, never as a default headline device.

**Do not blindly replace characters in URLs, IDs, code, data formulas, HTML/SVG or stored case evidence.** Check exactly which source field is customer-facing.

**OWNER 2026-11-24 - invisible formatting:** In ordinary Norwegian/English customer-facing prose, prohibit hidden/nonstandard line and paragraph separators (U+000B, U+000C, U+0085, U+2028, U+2029, lone CR) and invisible discretionary break/format characters (U+00AD, U+200B, U+2060, U+FEFF). Use ordinary LF/CRLF, intentional Markdown paragraphs, lists and ordinary spaces. Do not insert invisible characters to force layout or wrapping. Inspect decoded content, including escaped JSON sequences; report exact field and U+ code. Fix only affected prose, not code, URLs, identifiers or approved unrelated content. Ordinary line breaks and meaningful Unicode in other languages are not banned.

## Language

Write what the business actually does and what a buyer gains. Prefer a tangible customer situation, a surprising but understandable calculation or an original contrast to interchangeable agency claims.

Avoid **template repetition**, not individual creative constructions: the same three-part motto on every section, symmetrical H2 formulas, repeated "Det handler ikke om X, det handler om Y", repeated "Ikke bare X, men også Y", and vague phrases such as "helhetlig", "sømløs", "skreddersydd", "robust", "datadrevet" or "kan bidra til" where the actual action is known. These are editorial warnings, not a destructive regex rewrite or absolute ban on a good owner's line.

The project's chosen voice, approved facts and `CREATIVE-DNA.md` control humor and sharpness. **A sentence is not excellent just because it passes punctuation lint.** Fix real style defects without flattening a strong, owner-approved hook.

## QA

From the exported site root run `npm run qa:copy` after customer-facing copy edits. It reads selected customer-facing fields in JSON content sources and **reports prohibited punctuation without rewriting anything**. The audit also reports hidden formatting with exact Unicode code points. It is not a humor, originality or factual verification engine. If a known prior/OWNER-approved violation cannot be safely changed, report the exact field and conflict; do not silently bypass the check.
