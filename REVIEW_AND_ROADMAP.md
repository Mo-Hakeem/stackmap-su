# StackMap (`stackmap-su`) — Code & Feature Review (`v0.2.0`)

A technical review of **StackMap — GCC Stack Usage Analyzer** (`stack_usage_ext` v0.2.0) covering **code/UX findings** and **recommended new features**.

---

## 1. Findings (Bugs, Edge Cases & Improvements)

### 1.1 `dynamic,bounded` frames are misclassified as unbounded `k-dynamic`
- **Where:** `src/webview.ts` (lines 93, 122)
- **What happens:** Both `dynCount` and `kCls` check `e.kind.includes('dynamic')` before `e.kind.includes('bounded')`. Standard GCC `dynamic,bounded` frames are therefore counted as `Dynamic / Unbounded` and styled red (`k-dynamic`), making the `k-bounded` amber badge unreachable.
- **Fix:** Check `e.kind.includes('bounded')` first, then `e.kind.includes('dynamic')`.

### 1.2 File-group sorting & `maxFile` header break when changing sort column
- **Where:** `src/webview.ts` (lines 87–89, 92, 109)
- **What happens:** Group cards sort by `(b.items[0]?.bytes ?? 0)` and display `maxFile = g.items[0].bytes`, assuming `items` is sorted descending by `bytes`. Once the user sorts by `func`, `line`, or ascending `bytes`, `items[0]` is no longer the max frame, corrupting both the `max X B` label and card order. `top = DATA.entries[0]` also ignores active search filters.
- **Fix:** Compute `maxFile` via `Math.max(...g.items.map(x => x.bytes))` independently of the table sort order.

### 1.3 Folder scan state is overwritten on rebuild & scanning blocks extension host
- **Where:** `src/extension.ts` (lines 7–14, 38–41, 57–65, 83–87)
- **What happens:**
  - `collectSuFiles` and `fs.readFileSync` run synchronously on the extension host without async I/O or symlink-cycle protection.
  - When a rebuild triggers the single-file `FileSystemWatcher`, `load()` overwrites the user's **Scan Build Folder (.su)** aggregated view with `{ fileCount: 1, entries }`.
- **Fix:** Track the active scanned folder, use async `fs.promises` with visited-realpath protection, and re-scan `**/*.su` on rebuild when in folder mode.

### 1.4 Missing flat ranked table, click-to-jump-to-source, and export feedback
- **Where:** `src/webview.ts` (lines 81–137, 127–128, 158–162); `src/extension.ts` (lines 72–75)
- **What happens:**
  - Only grouped-by-file cards are rendered (no toggle for a global flat ranked table across all `.su` files).
  - `e.file` and `e.line` are static text instead of clickable links to open the C/C++ source line.
  - CSV export exports unfiltered `DATA.entries` with no confirmation toast.

### 1.5 Minimal test coverage & silent line drops
- **Where:** `test/parser.test.js` (lines 1–2); `src/parser.ts` (lines 15–24)
- **What happens:** Only 1 fixture test exists; there are no tests for Windows `C:\...` paths, C++ `ns::cls::fn()` colons, `dynamic,bounded`, or malformed lines (which are silently skipped).

---

## 2. Recommended New Features

1. **Worst-Case Call-Graph Stack Depth (WCSS) Calculator**: Combine `.su` frame sizes with GCC `-fcallgraph-info` (`.ci`) or ELF call edges to compute total worst-case stack depth from `main`, RTOS tasks, and ISRs, highlighting recursion/cycles.
2. **RTOS / ISR Stack Budgets & Editor Diagnostics**: Configurable byte thresholds (warning/error) that publish VS Code `DiagnosticCollection` warnings/CodeLens directly on C/C++ function definitions.
3. **Click-to-Open Source Line**: Clicking a function or `file:line` opens the source file at that exact line to inspect VLAs/`alloca`/large local arrays.
4. **Global Flat View + Baseline Regression Diff**: Toggle between *Grouped by File* and *Global Ranked Table*, plus **Compare Baseline** to catch stack growth between commits.
5. **Persistent Folder Watch & CI Export (SARIF / Markdown)**: Live-watch `**/*.su` in the build folder and export Markdown/SARIF reports for CI stack gates.

---

## 3. Suggested Priority Order

| Priority | Item | Effort | Impact |
| :--- | :--- | :--- | :--- |
| **P0** | Fix `dynamic,bounded` classification & independent `maxFile` calculation | Small | Correctness on standard GCC `.su` |
| **P0** | Preserve folder-scan mode on rebuild + async `collectSuFiles` | Small | Fixes aggregated build-folder workflow |
| **P1** | Click-to-open `file:line` + Global Ranked Table toggle | Small–Medium | Huge daily usability upgrade |
| **P1** | Expand `test/parser.test.js` (Windows paths, C++ `::`, `dynamic,bounded`) | Small | Regression safety |
| **P2** | Baseline `.su` diff + Stack budget warnings | Medium | Prevents stack-overflow regressions |
| **P3** | Call-graph WCSS calculator (`.ci` / ELF integration) | Large | True worst-case task stack analysis |
