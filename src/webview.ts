import { StackEntry } from './parser';

export function getStackWebviewContent(entries: StackEntry[], titleName: string, fileCount: number): string {
  const payload = JSON.stringify({ titleName, fileCount, entries }).replace(/<\//g, '<\\/');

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
  .mini-bar { display: inline-block; height: 6px; border-radius: 3px; background: #e11d48; vertical-align: middle; }
  .muted { color: var(--vscode-descriptionForeground, #888); }
</style>
</head>
<body>
<div id="toolbar">
  <span id="title" class="mono" style="font-weight:600;font-size:13px;"></span>
  <input id="search" type="text" placeholder="Filter function, file, kind...">
  <span class="right">
    <button id="scanBtn" type="button">Scan Build Folder (.su)</button>
    <button id="expCsvBtn" type="button">Export CSV</button>
  </span>
</div>
<div id="content"></div>
<script>
const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
let DATA = ${payload};
let sort = { key: 'bytes', dir: -1 };
const titleEl = document.getElementById('title');
const searchEl = document.getElementById('search');
const contentEl = document.getElementById('content');

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function render() {
  titleEl.textContent = DATA.titleName + ' (' + DATA.fileCount + ' file' + (DATA.fileCount === 1 ? '' : 's') + ')';
  const q = searchEl.value.trim().toLowerCase();
  const rows = DATA.entries
    .filter(e => !q || e.func.toLowerCase().includes(q) || e.file.toLowerCase().includes(q) || e.kind.toLowerCase().includes(q))
    .slice()
    .sort((a, b) => typeof a[sort.key] === 'string' ? a[sort.key].localeCompare(b[sort.key]) * sort.dir : (a[sort.key] - b[sort.key]) * sort.dir);

  const maxB = rows.reduce((m, r) => Math.max(m, r.bytes), 1);
  const top = DATA.entries[0];
  const dynCount = DATA.entries.filter(e => e.kind.includes('dynamic')).length;

  let html = '<div class="cards">' +
    '<div class="card"><div class="card-title">Functions</div><div class="card-val mono">' + DATA.entries.length.toLocaleString() + '</div></div>' +
    '<div class="card"><div class="card-title">Max Frame</div><div class="card-val mono">' + (top ? top.bytes + ' B (' + esc(top.func) + ')' : '-') + '</div></div>' +
    '<div class="card"><div class="card-title">Dynamic / Unbounded</div><div class="card-val mono" style="color:' + (dynCount ? '#f48771' : '#89d185') + ';">' + dynCount + '</div></div>' +
  '</div>';

  html += '<table><thead><tr>' +
    '<th data-s="func">Function</th><th class="num" data-s="bytes">Stack (B)</th><th data-s="kind">Kind</th><th data-s="file">Source File</th><th class="num" data-s="line">Line</th><th>Bar</th>' +
  '</tr></thead><tbody>';
  for (const e of rows.slice(0, 2000)) {
    const w = e.bytes > 0 ? Math.max(2, Math.round((e.bytes / maxB) * 120)) : 0;
    const kCls = e.kind.includes('dynamic') ? 'k-dynamic' : e.kind.includes('bounded') ? 'k-bounded' : 'k-static';
    html += '<tr>' +
      '<td class="mono"><strong>' + esc(e.func) + '</strong></td>' +
      '<td class="num mono">' + e.bytes + '</td>' +
      '<td><span class="pill mono ' + kCls + '">' + esc(e.kind) + '</span></td>' +
      '<td class="mono muted">' + esc(e.file) + '</td>' +
      '<td class="num mono muted">' + e.line + '</td>' +
      '<td>' + (w ? '<span class="mini-bar" style="width:' + w + 'px"></span>' : '') + '</td>' +
    '</tr>';
  }
  html += '</tbody></table>';
  contentEl.innerHTML = html;
}

contentEl.addEventListener('click', (e) => {
  const th = e.target.closest('th[data-s]');
  if (!th) return;
  const k = th.dataset.s;
  if (sort.key === k) sort.dir *= -1; else { sort.key = k; sort.dir = (k === 'bytes' || k === 'line') ? -1 : 1; }
  render();
});
searchEl.addEventListener('input', render);
document.getElementById('scanBtn').addEventListener('click', () => { if (vscode) vscode.postMessage({ type: 'scanFolder' }); });
document.getElementById('expCsvBtn').addEventListener('click', () => {
  const lines = ['Function,Bytes,Kind,File,Line'];
  for (const e of DATA.entries) lines.push([JSON.stringify(e.func), e.bytes, e.kind, JSON.stringify(e.file), e.line].join(','));
  if (vscode) vscode.postMessage({ type: 'exportCsv', content: lines.join('\\n') });
});
window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'update' && e.data.payload) { DATA = e.data.payload; render(); }
});
render();
</script>
</body>
</html>`;
}
