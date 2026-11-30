export interface StackEntry {
  file: string;
  line: number;
  func: string;
  bytes: number;
  kind: 'static' | 'dynamic' | 'bounded' | string;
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
