import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { computeWcss, parseCallGraph, parseStackUsage, StackEntry } from './parser';
import { getStackWebviewContent } from './webview';

async function collectSuFiles(dir: string, out: string[] = [], depth = 0): Promise<string[]> {
  if (depth > 8 || out.length >= 2000) return out;
  let ents: fs.Dirent[];
  try {
    ents = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of ents) {
    if (out.length >= 2000) break;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) await collectSuFiles(full, out, depth + 1);
    else if (ent.isFile() && ent.name.endsWith('.su')) out.push(full);
  }
  return out;
}

class StackViewProvider implements vscode.CustomReadonlyEditorProvider {
  public static readonly viewType = 'stackmap.suView';

  public openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => {} };
  }

  public async resolveCustomEditor(document: vscode.CustomDocument, webviewPanel: vscode.WebviewPanel): Promise<void> {
    webviewPanel.webview.options = { enableScripts: true };
    const fsPath = document.uri.fsPath;
    const baseName = path.basename(fsPath) || fsPath;
    webviewPanel.title = `${baseName} (stack)`;

    let initialized = false;
    let scanDir: string | null = null;
    const scanFolder = async (dir: string) => {
      const files = await collectSuFiles(dir);
      const all: StackEntry[] = [];
      const fileDirs = new Map<string, string>();
      for (const f of files) {
        try {
          const entries = parseStackUsage(await fs.promises.readFile(f, 'utf8'));
          for (const e of entries) {
            e.baseDir = path.dirname(f);
            fileDirs.set(e.file + ':' + e.line + ':' + e.func, path.dirname(f));
          }
          all.push(...entries);
        } catch {
          // Skip unreadable or malformed .su files during folder scans.
        }
      }
      all.sort((a, b) => b.bytes - a.bytes);
      void webviewPanel.webview.postMessage({
        type: 'update',
        payload: { titleName: path.basename(dir), fileCount: files.length, entries: all, baseDir: dir, fileDirs: Object.fromEntries(fileDirs) },
      });
    };
    const load = async () => {
      try {
        if (scanDir) { await scanFolder(scanDir); return; }
        const raw = await vscode.workspace.fs.readFile(document.uri);
        const entries = parseStackUsage(Buffer.from(raw).toString('utf8'));
        if (!initialized) {
          initialized = true;
          webviewPanel.webview.html = getStackWebviewContent(entries, baseName, 1, path.dirname(fsPath));
        } else {
          void webviewPanel.webview.postMessage({
            type: 'update',
            payload: { titleName: baseName, fileCount: 1, entries, baseDir: path.dirname(fsPath) },
          });
        }
      } catch (err) {
        initialized = false;
        webviewPanel.webview.html = `<!DOCTYPE html><body style="font-family:sans-serif;padding:16px;color:#f48771">
          Failed to parse stack usage file: ${String(err).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</body>`;
      }
    };

    await load();

    const msgSub = webviewPanel.webview.onDidReceiveMessage(async (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'scanFolder') {
        const picked = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, defaultUri: vscode.Uri.file(path.dirname(fsPath)) });
        if (picked && picked[0]) {
          scanDir = picked[0].fsPath;
          setupWatcher();
          await scanFolder(scanDir);
        }
      } else if (msg.type === 'openFile' && typeof msg.file === 'string') {
        const line = typeof msg.line === 'number' && msg.line > 0 ? Math.floor(msg.line) : 1;
        const base = typeof msg.baseDir === 'string' && msg.baseDir ? msg.baseDir : path.dirname(fsPath);
        const p = path.isAbsolute(msg.file) ? msg.file : path.join(base, msg.file);
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(p));
          await vscode.window.showTextDocument(doc, { selection: new vscode.Range(line - 1, 0, line - 1, 0) });
        } catch {
          void vscode.window.showWarningMessage('Could not open ' + p);
        }
      } else if (msg.type === 'pickCallGraph') {
        const picked = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, filters: { 'Call graph': ['ci', 'cg', 'txt', 'map'], 'All files': ['*'] }, defaultUri: vscode.Uri.file(path.dirname(fsPath)) });
        if (picked && picked[0]) {
          try {
            const text = Buffer.from(await vscode.workspace.fs.readFile(picked[0])).toString('utf8');
            const edges = parseCallGraph(text);
            void webviewPanel.webview.postMessage({ type: 'callgraph', payload: { fileName: path.basename(picked[0].fsPath), edges } });
            if (!edges.length) void vscode.window.showWarningMessage('No call edges found in ' + picked[0].fsPath);
          } catch (err) {
            void vscode.window.showErrorMessage('Failed to parse call graph: ' + String(err));
          }
        }
      } else if (msg.type === 'pickBaseline') {
        const picked = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, filters: { 'Stack usage': ['su'] }, defaultUri: vscode.Uri.file(path.dirname(fsPath)) });
        if (picked && picked[0]) {
          try {
            const entries = parseStackUsage(Buffer.from(await vscode.workspace.fs.readFile(picked[0])).toString('utf8'));
            void webviewPanel.webview.postMessage({ type: 'baseline', payload: { fileName: path.basename(picked[0].fsPath), entries } });
          } catch (err) {
            void vscode.window.showErrorMessage('Failed to parse baseline: ' + String(err));
          }
        }
      } else if (msg.type === 'exportCsv' && typeof msg.content === 'string') {
        const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(fsPath + '.csv'), filters: { CSV: ['csv'] } });
        if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(msg.content, 'utf8'));
      } else if (msg.type === 'exportGraph' && typeof msg.svg === 'string') {
        const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file((msg.fileName || 'callgraph.svg')), filters: { SVG: ['svg'] } });
        if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(msg.svg, 'utf8'));
      }
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void load(); }, 250);
    };
    const changeSub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() === document.uri.toString()) scheduleLoad();
    });
    let watcher: vscode.FileSystemWatcher | undefined;
    const setupWatcher = () => {
      watcher?.dispose();
      const dir = scanDir || path.dirname(fsPath);
      const pat = scanDir ? '**/*.su' : baseName;
      watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), pat));
      watcher.onDidChange(scheduleLoad);
      watcher.onDidCreate(scheduleLoad);
    };
    setupWatcher();

    webviewPanel.onDidDispose(() => {
      if (timer) clearTimeout(timer);
      changeSub.dispose();
      watcher?.dispose();
      msgSub.dispose();
    });
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(StackViewProvider.viewType, new StackViewProvider(), { webviewOptions: { retainContextWhenHidden: true } })
  );
}

export function deactivate(): void {}
