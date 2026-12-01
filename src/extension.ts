import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { parseStackUsage, StackEntry } from './parser';
import { getStackWebviewContent } from './webview';

function collectSuFiles(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) collectSuFiles(full, out);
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
    const load = async () => {
      try {
        const raw = await vscode.workspace.fs.readFile(document.uri);
        const entries = parseStackUsage(Buffer.from(raw).toString('utf8'));
        if (!initialized) {
          initialized = true;
          webviewPanel.webview.html = getStackWebviewContent(entries, baseName, 1);
        } else {
          void webviewPanel.webview.postMessage({
            type: 'update',
            payload: { titleName: baseName, fileCount: 1, entries },
          });
        }
      } catch (err) {
        initialized = false;
        webviewPanel.webview.html = `<!DOCTYPE html><body style="font-family:sans-serif;padding:16px;color:#f48771">
          Failed to parse stack usage file: ${String(err)}</body>`;
      }
    };

    await load();

    const msgSub = webviewPanel.webview.onDidReceiveMessage(async (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'scanFolder') {
        const picked = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, defaultUri: vscode.Uri.file(path.dirname(fsPath)) });
        if (picked && picked[0]) {
          const files = collectSuFiles(picked[0].fsPath);
          const all: StackEntry[] = [];
          for (const f of files) {
            try {
              all.push(...parseStackUsage(fs.readFileSync(f, 'utf8')));
            } catch {
              // Skip unreadable or malformed .su files during folder scans.
            }
          }
          all.sort((a, b) => b.bytes - a.bytes);
          void webviewPanel.webview.postMessage({
            type: 'update',
            payload: { titleName: path.basename(picked[0].fsPath), fileCount: files.length, entries: all },
          });
        }
      } else if (msg.type === 'exportCsv' && typeof msg.content === 'string') {
        const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(fsPath + '.csv'), filters: { CSV: ['csv'] } });
        if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(msg.content, 'utf8'));
      }
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void load(); }, 250);
    };
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(path.dirname(fsPath)), baseName)
    );
    watcher.onDidChange(scheduleLoad);
    watcher.onDidCreate(scheduleLoad);

    webviewPanel.onDidDispose(() => {
      if (timer) clearTimeout(timer);
      watcher.dispose();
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
