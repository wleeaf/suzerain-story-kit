// Rules taken apart: what a rule needs, and the "only once" items a block of changes must set.
//
// 3.1 wrote a story as "if (… || !Once(flag)) return; …": the flag is set by Once itself. Translated, the flag is one of
// the things the block's rule needs to be no, often inside "!(a || flag == true)"; the block has to set it, or it runs again
// every step.

/** A rule's parts at its top level, cut at `op`. */
function cut(rule: string, op: '&&' | '||'): string[] {
  const out: string[] = [];
  let d = 0, q = false, from = 0;
  for (let i = 0; i < rule.length; i++) {
    const c = rule[i];
    if (c === '"') q = !q;
    if (q) continue;
    if (c === '(') d++; else if (c === ')') d--;
    else if (!d && rule.startsWith(op, i)) { out.push(rule.slice(from, i).trim()); from = i + 2; i++; }
  }
  return [...out, rule.slice(from).trim()];
}
/** A rule without the brackets round the whole of it. */
function bare(rule: string): string {
  let s = rule.trim();
  for (;;) {
    if (!s.startsWith('(')) return s;
    let d = 0, i = 0;
    for (; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')' && --d === 0) break; }
    if (i !== s.length - 1) return s;
    s = s.slice(1, -1).trim();
  }
}
/** What must hold for a rule to hold, as far as it can be told apart: "a && !(b || !(c))" is a, !(b) and c. */
export function ands(rule: string): string[] {
  const s = bare(rule);
  if (cut(s, '||').length > 1) return [s];
  const parts = cut(s, '&&');
  if (parts.length > 1) return parts.flatMap(ands);
  if (!s.startsWith('!(') || bare(s.slice(1)) === s.slice(1)) return [s];
  const inner = bare(s.slice(1)), ors = cut(inner, '||');
  if (ors.length > 1) return ors.flatMap(x => ands(`!(${bare(x)})`));
  if (inner.startsWith('!(') && bare(inner.slice(1)) !== inner.slice(1)) return ands(inner.slice(1));
  const flag = /^([\w.]+) == (true|false)$/.exec(inner);
  return [flag ? `${flag[1]} == ${flag[2] === 'true' ? 'false' : 'true'}` : s];
}
/** The "only once" items a rule needs to be no. */
export const guards = (rule: string, once: (item: string) => boolean): string[] => ands(rule).flatMap(p => { const m = /^([\w.]+) == false$/.exec(p.trim()); return m && once(m[1]) ? [m[1]] : []; });

/** A once-only block sets its own guard first: "if … X == false … then" gets "X = true;" (the guard C# set inside Once). */
export function markGuards(lines: string[], once: (item: string) => boolean): string[] {
  return lines.flatMap(l => { const m = /^(?:if|elseif) (.*) then$/.exec(l); return m ? [l, ...new Set(guards(m[1], once))].map((x, i) => i ? `${x} = true;` : x) : [l]; });
}
