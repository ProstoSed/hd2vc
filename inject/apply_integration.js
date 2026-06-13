#!/usr/bin/env node
/*
 * Apply / re-apply the HD2VC panel into HD2Arsenal. Root-relative: works on any install.
 * Arsenal's auto-updater restores app.asar -> run this again to re-inject.
 *
 *   node apply_integration.js
 *
 * Idempotent. Rollback: delete <root>\resources\app, rename app.asar.bak -> app.asar.
 */
process.noAsar = true; // Electron-as-node: don't intercept app.asar as an archive
const fs = require('fs'), path = require('path'), cp = require('child_process');
const INJ = __dirname;                                   // <root>\HD2VC\inject
const ROOT = path.resolve(INJ, '..', '..');              // <ArsenalRoot>
const RES = path.join(ROOT, 'resources');
const APP = path.join(RES, 'app');
const ASAR = path.join(RES, 'app.asar');
const ASAR_BAK = path.join(RES, 'app.asar.bak');
const log = m => console.log('[apply] ' + m);

let asarSrc = fs.existsSync(ASAR) ? ASAR : (fs.existsSync(ASAR_BAK) ? ASAR_BAK : null);
if (!asarSrc) { console.error('No app.asar / app.asar.bak in ' + RES); process.exit(1); }
// extractor reads resources/app.asar; if only .bak exists, restore the name first
if (!fs.existsSync(ASAR) && fs.existsSync(ASAR_BAK)) fs.renameSync(ASAR_BAK, ASAR);

log('extracting app.asar -> app/');
cp.execFileSync(process.execPath, [path.join(INJ, 'extract_all.js'), RES], { stdio: 'inherit', env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ASAR: '1' }) });

log('merging native modules (app.asar.unpacked)');
const UNP = path.join(RES, 'app.asar.unpacked');
(function mergeDir(src, dst) {
  if (!fs.existsSync(src)) return;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); mergeDir(s, d); }
    else fs.copyFileSync(s, d);
  }
})(UNP, APP);

const MAIN = path.join(APP, 'obfuscated_src', 'main');
const REND = path.join(APP, 'obfuscated_src', 'renderer');
const HTML = path.join(APP, 'obfuscated_src', 'main.structure.html');

fs.copyFileSync(path.join(INJ, 'versionChecker.js'), path.join(MAIN, 'modules', 'versionChecker.js'));
fs.copyFileSync(path.join(INJ, 'current_versions.json'), path.join(MAIN, 'modules', 'current_versions.json'));
fs.copyFileSync(path.join(INJ, '_versionPanel.js'), path.join(REND, '_versionPanel.js'));

function appendHook(file, marker, snippet) {
  let s = fs.readFileSync(file, 'utf8');
  const i = s.indexOf(marker);
  if (i >= 0) { const ls = s.lastIndexOf(';', i); s = s.slice(0, ls >= 0 ? ls : i); }   // strip old block
  s = s.replace(/\s+$/, '') + '\n' + fs.readFileSync(snippet, 'utf8');
  fs.writeFileSync(file, s);
  log((i >= 0 ? 'replaced' : 'appended') + ' hook in ' + path.basename(file));
}
appendHook(path.join(MAIN, 'ipcHandlers.js'), 'HD2VC add-on', path.join(INJ, 'ipc_append.js'));
appendHook(path.join(MAIN, 'preload.js'), 'HD2VC add-on', path.join(INJ, 'preload_append.js'));

let h = fs.readFileSync(HTML, 'utf8');
if (!h.includes('_versionPanel.js')) {
  h = h.replace('<script type="module" src="./renderer/main.js"></script>',
    '<script type="module" src="./renderer/main.js"></script>\n  <script src="./renderer/_versionPanel.js"></script>');
  fs.writeFileSync(HTML, h);
  log('added panel <script> to main.structure.html');
}

if (fs.existsSync(ASAR)) { fs.renameSync(ASAR, ASAR_BAK); log('app.asar -> app.asar.bak'); }
log('DONE. Launch HD2Arsenal — HD2VC buttons appear on the bottom bar.');
