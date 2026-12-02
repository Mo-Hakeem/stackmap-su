export interface StackEntry {
  file: string;
  line: number;
  func: string;
  bytes: number;
  kind: 'static' | 'dynamic' | 'bounded' | string;
  baseDir?: string;
}

export function parseStackUsage(text: string): StackEntry[] {
  const entries: StackEntry[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // Format: file:line:col:func<tab>bytes<tab>kind
    const m = /^(.+?):(\d+):(\d+):([^\t]+)\t(\d+)\t(\S+)/.exec(line);
    if (m) {
      entries.push({
        file: m[1],
        line: parseInt(m[2], 10),
        func: m[4].trim(),
        bytes: parseInt(m[5], 10),
        kind: m[6],
      });
    }
  }
  return entries.sort((a, b) => b.bytes - a.bytes);
}

export interface CallEdge {
  caller: string;
  callee: string;
}

// Parses common call-graph text formats: "caller -> callee",
// "caller: callee1 callee2", "caller calls callee".
export function parseCallGraph(text: string): CallEdge[] {
  const edges: CallEdge[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    const unq = (s: string) => s.replace(/^"|"$/g, '');
    let m = /^"?([A-Za-z_.$][\w.$ ]*)"?\s*->\s*"?([A-Za-z_.$][\w.$ ]*)"?/.exec(line);
    if (m) { pushEdge(edges, seen, unq(m[1]).trim(), unq(m[2]).trim()); continue; }
    m = /^([A-Za-z_.$][\w.$]*)\s+calls?\s+([A-Za-z_.$][\w.$]*)/.exec(line);
    if (m) { pushEdge(edges, seen, m[1], m[2]); continue; }
    m = /^([A-Za-z_.$][\w.$]*)\s*:\s*(.+)$/.exec(line);
    if (m) {
      for (const c of m[2].split(/[\s,]+/)) {
        if (/^[A-Za-z_.$][\w.$]*$/.test(c)) pushEdge(edges, seen, m[1], c);
      }
    }
  }
  return edges;
}

function pushEdge(edges: CallEdge[], seen: Set<string>, caller: string, callee: string) {
  if (caller === callee) return;
  const k = caller + '>' + callee;
  if (seen.has(k)) return;
  seen.add(k);
  edges.push({ caller, callee });
}

// Worst-case stack consumption along the deepest call chain.
// ownBytes: func name -> own stack bytes. Returns func -> wcss bytes.
export function computeWcss(ownBytes: Map<string, number>, edges: CallEdge[]): Map<string, number> {
  const callees = new Map<string, string[]>();
  for (const e of edges) {
    const arr = callees.get(e.caller);
    if (arr) arr.push(e.callee); else callees.set(e.caller, [e.callee]);
  }
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const wcss = (f: string): number => {
    const hit = memo.get(f);
    if (hit !== undefined) return hit;
    if (visiting.has(f)) return ownBytes.get(f) ?? 0;
    visiting.add(f);
    let best = 0;
    for (const c of callees.get(f) ?? []) best = Math.max(best, wcss(c));
    visiting.delete(f);
    const v = (ownBytes.get(f) ?? 0) + best;
    memo.set(f, v);
    return v;
  };
  const out = new Map<string, number>();
  for (const f of ownBytes.keys()) out.set(f, wcss(f));
  return out;
}
