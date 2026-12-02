import { StackEntry } from './parser';

export function getStackWebviewContent(entries: StackEntry[], titleName: string, fileCount: number, baseDir = ''): string {
  const payload = JSON.stringify({ titleName, fileCount, entries, baseDir }).replace(/<\//g, '<\\/');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<style>
  :root { color-scheme: dark light; }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
    font-size: 12px; background: var(--vscode-editor-background, #1e1e1e);
    color: var(--vscode-editor-foreground, #d4d4d4); display: flex; flex-direction: column; overflow: hidden;
  }
  .mono { font-family: var(--vscode-editor-font-family, 'Cascadia Code', Consolas, monospace); }
  #toolbar {
    display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 8px 12px;
    background: var(--vscode-editorWidget-background, #252526);
    border-bottom: 1px solid var(--vscode-panel-border, #3c3c3c); flex: 0 0 auto;
  }
  input[type="text"], button {
    background: var(--vscode-input-background, #3c3c3c); color: var(--vscode-input-foreground, #d4d4d4);
    border: 1px solid var(--vscode-input-border, #555); padding: 3px 8px; border-radius: 3px; font: inherit;
  }
  input[type="text"] { width: 240px; }
  button { cursor: pointer; }
  button:hover { filter: brightness(1.15); }
  .right { margin-left: auto; display: inline-flex; gap: 6px; }
  #content { flex: 1 1 auto; overflow: auto; padding: 12px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-bottom: 12px; }
  .card { background: var(--vscode-editorWidget-background, #252526); border: 1px solid var(--vscode-panel-border, #3c3c3c); border-radius: 5px; padding: 10px 12px; }
  .card-title { font-size: 11px; color: #999; text-transform: uppercase; margin-bottom: 4px; }
  .card-val { font-size: 16px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid var(--vscode-panel-border, #2d2d2d); }
  th { position: sticky; top: 0; background: var(--vscode-editorWidget-background, #252526); color: #aaa; font-size: 11px; cursor: pointer; }
  .num { text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pill { display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: 10px; }
  .k-static { background: rgba(46,160,67,0.2); color: #89d185; }
  .k-bounded { background: rgba(210,153,34,0.22); color: #cca700; }
  .k-dynamic { background: rgba(248,81,73,0.22); color: #f48771; }
  .over-budget td { background: rgba(248,81,73,0.07); }
  .mini-bar { display: inline-block; height: 6px; border-radius: 3px; background: #e11d48; vertical-align: middle; }
  .muted { color: var(--vscode-descriptionForeground, #888); }
  .section-bar { display: flex; justify-content: space-between; align-items: center; margin: 4px 0 10px; }
  .file-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .file-card { padding: 8px; }
  .file-card table { margin-top: 8px; }
</style>
</head>
<body>
<div id="toolbar">
  <span id="title" class="mono" style="font-weight:600;font-size:13px;"></span>
  <input id="search" type="text" placeholder="Filter function, file, kind...">
  <span class="right">
    <label>Budget <input id="budget" type="number" value="512" min="0" style="width:80px;"></label>
    <label><input type="checkbox" id="flatMode"> Flat table</label>
    <button id="diffBtn" type="button">Compare Baseline</button>
    <button id="cgBtn" type="button" title="Load call-graph file (.ci/.txt) for WCSS estimate">Call Graph</button>
    <button id="cgExportBtn" type="button" title="Export call graph as SVG">Export Graph</button>
    <button id="scanBtn" type="button">Scan Build Folder (.su)</button>
    <button id="expCsvBtn" type="button">Export CSV</button>
  </span>
</div>
<div id="content"></div>
<script>
const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
let DATA = ${payload};
let sort = { key: 'bytes', dir: -1 };
let flatMode = false;
let collapsedFiles = new Set();
let BASE = null;
let CG_EDGES = [];
let WCSS = new Map();
let budget = 512;
let baseMap = new Map();
const budgetEl = document.getElementById('budget');
const titleEl = document.getElementById('title');
const searchEl = document.getElementById('search');
const contentEl = document.getElementById('content');

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function computeWcssJs() {
  WCSS = new Map();
  if (!CG_EDGES.length) return;
  const own = new Map();
  for (const e of DATA.entries) own.set(e.func, Math.max(own.get(e.func) || 0, e.bytes));
  const callees = new Map();
  for (const e of CG_EDGES) {
    if (!callees.has(e.caller)) callees.set(e.caller, []);
    callees.get(e.caller).push(e.callee);
  }
  const memo = new Map(), visiting = new Set();
  const w = (f) => {
    if (memo.has(f)) return memo.get(f);
    if (visiting.has(f)) return own.get(f) || 0;
    visiting.add(f);
    let best = 0;
    for (const c of callees.get(f) || []) best = Math.max(best, w(c));
    visiting.delete(f);
    const v = (own.get(f) || 0) + best;
    memo.set(f, v);
    return v;
  };
  for (const f of own.keys()) WCSS.set(f, w(f));
}

function entryRow(e, maxB) {
  const w = e.bytes > 0 ? Math.max(2, Math.round((e.bytes / maxB) * 120)) : 0;
  const kCls = e.kind.includes('bounded') ? 'k-bounded' : e.kind.includes('dynamic') ? 'k-dynamic' : 'k-static';
  const over = e.bytes > budget;
  const b0 = baseMap.get(e.file + ':' + e.line + ':' + e.func);
  const delta = BASE && b0 !== undefined ? e.bytes - b0 : null;
  const deltaHtml = delta !== null && delta !== 0 ? ' <span style="color:' + (delta > 0 ? '#f48771' : '#89d185') + ';">(' + (delta > 0 ? '+' : '') + delta + ')</span>' : '';
  const openAttrs = ' data-openfile="' + esc(e.file) + '" data-openline="' + e.line + '" data-openbase="' + esc(e.baseDir || '') + '" style="cursor:pointer;"';
  const wcss = WCSS.get(e.func);
  const wcssHtml = wcss !== undefined ? '<td class="num mono" style="color:' + (wcss > budget ? '#f48771' : '#9cdcfe') + ';font-weight:600;">' + wcss + '</td>' : '<td class="num mono muted">-</td>';
  return '<tr class="' + (over ? 'over-budget' : '') + '">' +
    '<td class="mono"><strong>' + esc(e.func) + '</strong></td>' +
    '<td class="num mono" style="' + (over ? 'color:#f48771;font-weight:600;' : '') + '">' + e.bytes + deltaHtml + '</td>' +
    '<td><span class="pill mono ' + kCls + '">' + esc(e.kind) + '</span></td>' +
    wcssHtml +
    '<td class="mono muted"' + openAttrs + '>' + esc(e.file) + '</td>' +
    '<td class="num mono muted"' + openAttrs + '>' + e.line + '</td>' +
    '<td>' + (w ? '<span class="mini-bar" style="width:' + w + 'px"></span>' : '') + '</td>' +
  '</tr>';
}

function exportCallGraphSvg() {
  if (!CG_EDGES.length) { showToast('Load a call graph first'); return; }
  const nodes = new Map();
  const own = new Map();
  for (const e of DATA.entries) own.set(e.func, Math.max(own.get(e.func) || 0, e.bytes));
  const callees = new Map(), callers = new Map();
  for (const e of CG_EDGES) {
    if (!nodes.has(e.caller)) nodes.set(e.caller, { name: e.caller });
    if (!nodes.has(e.callee)) nodes.set(e.callee, { name: e.callee });
    if (!callees.has(e.caller)) callees.set(e.caller, []);
    callees.get(e.caller).push(e.callee);
    if (!callers.has(e.callee)) callers.set(e.callee, []);
    callers.get(e.callee).push(e.caller);
  }
  // Depth = longest chain from a root (no callers). Cap layout size.
  const depth = new Map(), visiting = new Set();
  const d = (f, guard) => {
    if (depth.has(f)) return depth.get(f);
    if (guard > 64 || visiting.has(f)) return 0;
    visiting.add(f);
    let best = -1;
    for (const c of callers.get(f) || []) best = Math.max(best, d(c, guard + 1));
    visiting.delete(f);
    const v = best + 1;
    depth.set(f, v);
    return v;
  };
  for (const f of nodes.keys()) d(f, 0);
  const byDepth = new Map();
  for (const [f, dep] of depth) {
    if (!byDepth.has(dep)) byDepth.set(dep, []);
    byDepth.get(dep).push(f);
  }
  const maxNodes = 250;
  const pos = new Map();
  const colW = 190, rowH = 46, top = 30, left = 20;
  let maxRows = 1;
  for (const [, fs2] of byDepth) maxRows = Math.max(maxRows, fs2.length);
  const H = top + maxRows * rowH + 40, W = Math.max(600, (byDepth.size) * colW + left * 2);
  let emitted = 0;
  for (const [dep, fs2] of [...byDepth.entries()].sort((a, b) => a[0] - b[0])) {
    fs2.slice(0, Math.ceil(maxNodes / byDepth.size)).forEach((f, i) => {
      if (emitted >= maxNodes) return;
      pos.set(f, { x: left + dep * colW + 60, y: top + i * rowH });
      emitted++;
    });
  }
  const edgeLines = [];
  for (const [caller, cs] of callees) {
    const a = pos.get(caller);
    if (!a) continue;
    for (const c of cs) {
      const b = pos.get(c);
      if (!b) continue;
      const w = WCSS.get(caller) || own.get(caller) || 0;
      const hot = w > budget ? '#f48771' : '#58a6ff';
      edgeLines.push('<line x1="' + a.x + '" y1="' + (a.y + 10) + '" x2="' + b.x + '" y2="' + b.y + '" stroke="' + hot + '" stroke-width="1.2" opacity="0.55" marker-end="url(#arr)"/>');
    }
  }
  const nodeRects = [];
  for (const [f, p] of pos) {
    const wcss = WCSS.get(f);
    const bytes = own.get(f) || 0;
    const label = f.length > 22 ? f.slice(0, 20) + '…' : f;
    const sub = wcss !== undefined ? 'WCSS ' + wcss + ' B' : bytes + ' B';
    const fill = wcss !== undefined && wcss > budget ? '#3d1d1d' : '#1f2d3d';
    nodeRects.push('<g><rect x="' + p.x + '" y="' + p.y + '" width="170" height="30" rx="5" fill="' + fill + '" stroke="#58a6ff"/><text x="' + (p.x + 8) + '" y="' + (p.y + 13) + '" fill="#e6edf3" font-size="11" font-family="monospace">' + esc(label) + '</text><text x="' + (p.x + 8) + '" y="' + (p.y + 25) + '" fill="#8b949e" font-size="9" font-family="monospace">' + sub + '</text></g>');
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '"><defs><marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#58a6ff"/></marker></defs><rect width="100%" height="100%" fill="#0d1117"/>' + edgeLines.join('') + nodeRects.join('') + '<text x="' + left + '" y="18" fill="#8b949e" font-size="12" font-family="monospace">StackMap call graph — ' + nodes.size + ' functions, WCSS budget ' + budget + ' B</text></svg>';
  if (vscode) vscode.postMessage({ type: 'exportGraph', svg, fileName: 'callgraph.svg' });
  else {
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'callgraph.svg'; a.click();
  }
}

document.getElementById('cgExportBtn').addEventListener('click', exportCallGraphSvg);

function render() {
  titleEl.textContent = DATA.titleName + ' (' + DATA.fileCount + ' file' + (DATA.fileCount === 1 ? '' : 's') + ')';
  const q = searchEl.value.trim().toLowerCase();
  const match = (e) => !q || e.func.toLowerCase().includes(q) || e.file.toLowerCase().includes(q) || e.kind.toLowerCase().includes(q);
  const cmp = (a, b) => typeof a[sort.key] === 'string' ? a[sort.key].localeCompare(b[sort.key]) * sort.dir : (a[sort.key] - b[sort.key]) * sort.dir;
  const visible = DATA.entries.filter(match);
  const byFile = new Map();
  for (const e of visible) {
    const arr = byFile.get(e.file);
    if (arr) arr.push(e); else byFile.set(e.file, [e]);
  }
  const groups = Array.from(byFile.entries())
    .map(([file, items]) => {
      const sorted = items.sort(cmp);
      const max = sorted.reduce((m, e) => Math.max(m, e.bytes), 0);
      return { file, items: sorted, max };
    })
    .sort((a, b) => b.max - a.max || a.file.localeCompare(b.file));

  const maxB = visible.reduce((m, r) => Math.max(m, r.bytes), 1);
  const top = visible.reduce((m, e) => (!m || e.bytes > m.bytes ? e : m), null);
  const dynCount = visible.filter(e => e.kind.includes('dynamic') && !e.kind.includes('bounded')).length;
  baseMap = BASE ? new Map(BASE.entries.map(x => [x.file + ':' + x.line + ':' + x.func, x.bytes])) : new Map();
  let baseDelta = 0, baseAdded = 0, baseRemoved = 0;
  if (BASE) {
    const curKeys = new Set(DATA.entries.map(e => e.file + ':' + e.line + ':' + e.func));
    for (const e of DATA.entries) { const b0 = baseMap.get(e.file + ':' + e.line + ':' + e.func); if (b0 !== undefined) baseDelta += e.bytes - b0; else baseAdded++; }
    for (const k of baseMap.keys()) if (!curKeys.has(k)) baseRemoved++;
  }
  const overCount = visible.filter(e => e.bytes > budget).length;

  let html = '<div class="cards">' +
    '<div class="card"><div class="card-title">Functions</div><div class="card-val mono">' + DATA.entries.length.toLocaleString() + '</div></div>' +
    '<div class="card"><div class="card-title">Max Frame</div><div class="card-val mono">' + (top ? top.bytes + ' B (' + esc(top.func) + ')' : '-') + '</div></div>' +
    '<div class="card"><div class="card-title">Dynamic / Unbounded</div><div class="card-val mono" style="color:' + (dynCount ? '#f48771' : '#89d185') + ';">' + dynCount + '</div></div>' +
    '<div class="card"><div class="card-title">Over Budget (' + budget + ' B)</div><div class="card-val mono" style="color:' + (overCount ? '#f48771' : '#89d185') + ';">' + overCount + '</div></div>' +
    (BASE ? '<div class="card"><div class="card-title">vs Baseline</div><div class="card-val mono">' + (baseDelta >= 0 ? '+' : '') + baseDelta + ' B</div><div class="muted mono" style="font-size:11px;">' + baseAdded + ' added, ' + baseRemoved + ' removed</div></div>' : '') +
  '</div>';

  if (flatMode) {
    const rows = visible.slice().sort(cmp);
    html += '<div class="section-bar"><span class="muted">All functions (' + rows.length + ')</span></div>' +
      '<table><thead><tr><th data-s="func">Function</th><th class="num" data-s="bytes">Stack (B)</th><th data-s="kind">Kind</th><th>WCSS</th><th data-s="file">Source File</th><th class="num" data-s="line">Line</th><th>Bar</th></tr></thead><tbody>';
    for (const e of rows.slice(0, 2000)) html += entryRow(e, maxB);
    html += '</tbody></table>';
    if (rows.length > 2000) html += '<div class="muted" style="margin-top:6px;">Showing 2000 of ' + rows.length + ' functions</div>';
    contentEl.innerHTML = html;
    return;
  }

  html += '<div class="section-bar"><span class="muted">Files (' + groups.length + ')</span>' +
    '<span style="display:inline-flex;gap:6px;">' +
      '<button id="expandFilesBtn" type="button">Expand All</button>' +
      '<button id="collapseFilesBtn" type="button">Collapse All</button>' +
    '</span></div>';

  for (const g of groups) {
    const col = collapsedFiles.has(g.file);
    const maxFile = g.max;
    html += '<div class="card file-card">' +
      '<div class="file-head">' +
        '<button data-togglefile="' + esc(g.file) + '" type="button" style="padding:1px 6px;">' + (col ? '&#9656; ' : '&#9662; ') + '</button>' +
        '<span class="mono" style="color:var(--vscode-symbolIcon-structForeground,#c586c0);font-weight:600;font-size:13px;">' + esc(g.file) + '</span>' +
        '<span class="muted mono">' + g.items.length + ' function' + (g.items.length === 1 ? '' : 's') + ' &bull; max ' + maxFile + ' B</span>' +
      '</div>';
    if (!col) {
      html += '<table><thead><tr>' +
        '<th data-s="func">Function</th><th class="num" data-s="bytes">Stack (B)</th><th data-s="kind">Kind</th><th>WCSS</th><th data-s="file">Source File</th><th class="num" data-s="line">Line</th><th>Bar</th>' +
      '</tr></thead><tbody>';
      for (const e of g.items.slice(0, 2000)) html += entryRow(e, maxB);
      html += '</tbody></table>';
      if (g.items.length > 2000) html += '<div class="muted" style="margin-top:6px;">Showing 2000 of ' + g.items.length + ' functions in this file</div>';
    }
    html += '</div>';
  }
  contentEl.innerHTML = html;
}

contentEl.addEventListener('click', (e) => {
  const tf = e.target.closest('[data-togglefile]');
  if (tf) {
    const f = tf.dataset.togglefile;
    if (collapsedFiles.has(f)) collapsedFiles.delete(f); else collapsedFiles.add(f);
    render();
    return;
  }
  if (e.target.id === 'expandFilesBtn') { collapsedFiles.clear(); render(); return; }
  if (e.target.id === 'collapseFilesBtn') { DATA.entries.forEach(en => collapsedFiles.add(en.file)); render(); return; }
  const of = e.target.closest('[data-openfile]');
  if (of && vscode) {
    vscode.postMessage({ type: 'openFile', file: of.dataset.openfile, line: parseInt(of.dataset.openline || '1', 10), baseDir: of.dataset.openbase || DATA.baseDir || '' });
    return;
  }
  const th = e.target.closest('th[data-s]');
  if (!th) return;
  const k = th.dataset.s;
  if (sort.key === k) sort.dir *= -1; else { sort.key = k; sort.dir = (k === 'bytes' || k === 'line') ? -1 : 1; }
  render();
});
searchEl.addEventListener('input', render);
document.getElementById('flatMode').addEventListener('change', (e) => { flatMode = e.target.checked; render(); });
budgetEl.addEventListener('input', () => { budget = parseInt(budgetEl.value, 10) || 0; render(); });
document.getElementById('diffBtn').addEventListener('click', () => { if (vscode) vscode.postMessage({ type: 'pickBaseline' }); });
document.getElementById('cgBtn').addEventListener('click', () => { if (vscode) vscode.postMessage({ type: 'pickCallGraph' }); });
document.getElementById('scanBtn').addEventListener('click', () => { if (vscode) vscode.postMessage({ type: 'scanFolder' }); });
document.getElementById('expCsvBtn').addEventListener('click', () => {
  const csvq = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const lines = ['Function,Bytes,Kind,File,Line'];
  for (const e of DATA.entries) lines.push([csvq(e.func), e.bytes, csvq(e.kind), csvq(e.file), e.line].join(','));
  if (vscode) vscode.postMessage({ type: 'exportCsv', content: lines.join('\\n') });
});
window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'update' && e.data.payload) { DATA = e.data.payload; computeWcssJs(); render(); }
  else if (e.data && e.data.type === 'baseline' && e.data.payload) { BASE = e.data.payload; render(); }
  else if (e.data && e.data.type === 'callgraph' && e.data.payload) {
    CG_EDGES = e.data.payload.edges || [];
    computeWcssJs();
    render();
  }
});
render();
</script>
</body>
</html>`;
}
