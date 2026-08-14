// Defensive cleanup for a real, if infrequent, LLM decoding artifact: a
// lone (unpaired) UTF-16 surrogate half in model-generated text. Postgres/
// PostgREST rejects these outright ("unsupported Unicode escape sequence"),
// thrown as a plain Error, on any insert/update that carries one — see
// history.ts's appendMessage and walkthrough.ts's appendCommonQuestion,
// the two places raw model/student text reaches a jsonb or text column.
//
// Prefers the platform's own well-formedness fixup (Node 20+/V8 111+ —
// confirmed present in this repo's runtime) over a hand-rolled regex.
// The regex fallback is surrogate-pair-aware: it only replaces a high
// surrogate NOT followed by a low surrogate, or a low surrogate NOT
// preceded by a high surrogate — a genuine pair (emoji, ZWJ sequences,
// Unicode Mathematical Alphanumeric Symbols like 𝑥/𝑎/ℝ, or any other
// real multi-byte content) is left byte-identical.
export function stripLoneSurrogates(text: string): string {
  return typeof text.toWellFormed === 'function'
    ? text.toWellFormed()
    : text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
}
