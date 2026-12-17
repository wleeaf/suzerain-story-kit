// Fingerprints of the game's own lines and texts, the same as the runtime's (runtime/FlowData.cs, Fingerprint) and
// tools/dialogue-index.py: an edit to the game's content carries the fingerprint of what it edits, so the runtime can
// tell when a game update changed it. No game text is stored in a mod, only these 8 hex digits.
//   norm(s)   CRLF → LF, then spaces, tabs and line breaks trimmed at both ends
//   text(s)   FNV-1a 32-bit over the UTF-8 bytes of norm(s)
//   node(...) FNV-1a 32-bit over norm(type) US norm(speaker) US norm(text) US norm(menuText) US norm(expression),
//             then (dialogue format 11, Story Kit 0.3.0) US norm(stage directions) when a line has any; a line without
//             keeps the fingerprint it had. An edit written against an older index (its fingerprint without the stage
//             directions) still fits: see fpNodeFits.
//   value(v)  text(v) for a string, else text of its canonical JSON (keys sorted, compact)

const enc = new TextEncoder();

export function norm(s: string | undefined | null): string {
  return (s ?? '').replace(/\r\n/g, '\n').replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, '');
}

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (const b of enc.encode(s)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

export const fpText = (s: string | undefined | null) => fnv(norm(s));

export function fpNode(type: string, speaker?: string, text?: string, menuText?: string, expression?: string, stage?: string): string {
  const s = [type, speaker, text, menuText, expression].map(norm).join('\u001f'), sd = norm(stage);
  return fnv(sd ? s + '\u001f' + sd : s);
}

/** Whether an edit's fingerprint fits a node's fields: as the index writes it now, or as an index before format 11 did
 *  (without the stage directions). The runtime's Fingerprint.NodeFits. */
export function fpNodeFits(want: string, type: string, speaker?: string, text?: string, menuText?: string, expression?: string, stage?: string): boolean {
  return !!want && (fpNode(type, speaker, text, menuText, expression, stage) === want || fpNode(type, speaker, text, menuText, expression) === want);
}

/** A JSON value as compact text with sorted keys (the runtime's Fingerprint.Canonical). */
export function canonical(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'string') return jsonString(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v).replace('e', 'E');
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map(k => jsonString(k) + ':' + canonical(o[k])).join(',') + '}';
}

export const fpValue = (v: unknown) => typeof v === 'string' ? fpText(v) : fpText(canonical(v));

/** A string as JSON with only the escapes JSON needs (like Python's json.dumps(ensure_ascii=False)). */
function jsonString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === '\b') out += '\\b';
    else if (ch === '\f') out += '\\f';
    else if (c < 0x20) out += '\\u' + c.toString(16).padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}
