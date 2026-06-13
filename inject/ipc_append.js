
;/* ===== HD2VC add-on: mod resource-version checker + tool launcher + fixer IPC ===== */
try {
  const { ipcMain: _vcIpc } = require('electron');
  const _vcPath = require('path');
  const _vcFs = require('fs');
  const _vcCp = require('child_process');
  const { checkModVersions: _vcCheck } = require('./modules/versionChecker');

  // this file lives at <ArsenalRoot>\resources\app\obfuscated_src\main\ipcHandlers.js
  const _vcRoot = _vcPath.resolve(__dirname, '..', '..', '..', '..');
  const _vcDir = _vcPath.join(_vcRoot, 'HD2VC');
  const _vcState = _vcPath.join(_vcDir, 'state');

  function _vcReadCfg() {
    const local = process.env.LOCALAPPDATA || _vcPath.join(process.env.USERPROFILE, 'AppData', 'Local');
    return JSON.parse(_vcFs.readFileSync(_vcPath.join(local, 'hd2arsenal', 'hd2a_data.json'), 'utf8'));
  }

  _vcIpc.handle('hd2vc:check', (_e, mode) => {
    try {
      const cfg = _vcReadCfg();
      const gameData = _vcPath.join(cfg.userGameDir, 'data');
      const profName = cfg.deployedProfile || cfg.selectedProfile || 'default';
      const prof = (cfg.modsList || {})[profName] || { mods: [] };
      let bundleRef = {};
      try { bundleRef = require('./modules/current_versions.json'); } catch (e) {}
      let mods, scope;
      if (mode === 'library') { mods = cfg.modsLibrary || []; scope = 'library — ' + mods.length + ' mods, all folders'; }
      else if (mode === 'all') { mods = prof.mods || []; scope = 'profile "' + profName + '" — ' + mods.length + ' mods (on+off)'; }
      else { mods = (prof.mods || []).filter(m => m.enabled !== false); scope = 'enabled in "' + profName + '" — ' + mods.length + ' green mods'; }
      const res = _vcCheck(gameData, mods, { bundleRef, scope, firstWins: cfg.setTopPriority !== false });
      const uuidToProfiles = {};
      for (const [pName, p] of Object.entries(cfg.modsList || {})) {
        for (const m of (p.mods || [])) { (uuidToProfiles[m.uuid] ||= []).push(pName); }
      }
      for (const arr of [res.incompatible.load, res.incompatible.runtime]) {
        for (const r of arr) r.profiles = uuidToProfiles[r.uuid] || [];
      }
      const depMap = {};
      (prof.mods || []).forEach((m, idx) => { depMap[m.label] = { order: idx, enabled: m.enabled !== false }; });
      const firstWins = cfg.setTopPriority !== false;
      for (const c of (res.soundCollisions || [])) {
        c.modsInfo = c.mods.map(label => { const d = depMap[label]; return { label: label, deployed: !!d, enabled: d ? d.enabled : false }; });
        const cand = (prof.mods || []).map((m, idx) => ({ label: m.label, order: idx, enabled: m.enabled !== false }))
          .filter(m => c.mods.indexOf(m.label) >= 0 && m.enabled);
        c.winner = cand.length ? cand.reduce(firstWins ? function (a, b) { return b.order < a.order ? b : a; } : function (a, b) { return b.order > a.order ? b : a; }).label : null;
        c.deployedProfile = profName; c.firstWins = firstWins;
      }
      return res;
    } catch (err) {
      return { error: String((err && err.message) || err) };
    }
  });

  // game-update detector: compares bundle_database.data mtime with last seen value
  _vcIpc.handle('hd2vc:gamestate', () => {
    try {
      const cfg = _vcReadCfg();
      const bdb = _vcPath.join(cfg.userGameDir, 'data', 'bundle_database.data');
      const mtime = _vcFs.statSync(bdb).mtimeMs;
      const stFile = _vcPath.join(_vcState, 'game_state.json');
      let prev = null;
      try { prev = JSON.parse(_vcFs.readFileSync(stFile, 'utf8')).mtime; } catch (e) {}
      _vcFs.mkdirSync(_vcState, { recursive: true });
      _vcFs.writeFileSync(stFile, JSON.stringify({ mtime: mtime, seen: new Date().toISOString() }));
      return { ok: true, gameUpdated: prev != null && prev !== mtime, firstRun: prev == null };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });

  const _vcTools = {
    repatcher: _vcPath.join(_vcDir, 'tools', 'repatcher.exe'),
    particle: _vcPath.join(_vcDir, 'tools', 'particle-modder', 'particle_modder.exe'),
    audio: _vcPath.join(_vcDir, 'tools', 'audio-modder', 'audio_modder.exe'),
  };
  function _vcFindBlender() {
    const cands = [];
    for (const base of ['C:\\Program Files\\Blender Foundation', 'C:\\Program Files (x86)\\Blender Foundation']) {
      try { for (const d of _vcFs.readdirSync(base)) { cands.push(_vcPath.join(base, d, 'blender.exe'), _vcPath.join(base, d, 'blender-launcher.exe')); } } catch (e) {}
    }
    for (const sroot of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam', 'D:\\Steam', 'C:\\Steam', 'S:\\Steam']) {
      try {
        const vdf = _vcFs.readFileSync(_vcPath.join(sroot, 'steamapps', 'libraryfolders.vdf'), 'utf8');
        const re = /"path"\s*"([^"]+)"/g; let m;
        while ((m = re.exec(vdf))) { const lib = m[1].replace(/\\\\/g, '\\'); cands.push(_vcPath.join(lib, 'steamapps', 'common', 'Blender', 'blender.exe'), _vcPath.join(lib, 'steamapps', 'common', 'Blender', 'blender-launcher.exe')); }
      } catch (e) {}
    }
    try {
      const r = _vcCp.spawnSync('reg', ['query', 'HKLM\\SOFTWARE\\Classes\\blendfile\\shell\\open\\command'], { encoding: 'utf8' });
      const mm = (r.stdout || '').match(/"([^"]*blender[^"]*\.exe)"/i);
      if (mm) cands.push(mm[1]);
    } catch (e) {}
    for (const c of cands) { try { if (_vcFs.existsSync(c)) return c; } catch (e) {} }
    return null;
  }
  _vcIpc.handle('hd2vc:launch', (_e, tool) => {
    try {
      let exe = _vcTools[tool];
      if (tool === 'blender') {
        exe = _vcFindBlender();
        if (!exe) return { ok: false, error: 'Blender not found — install Blender 4.0-4.3 + HD2SDK addon' };
      }
      if (!exe || !_vcFs.existsSync(exe)) return { ok: false, error: 'tool missing: ' + tool + ' — run HD2VC\\install.bat to download tools' };
      const child = _vcCp.spawn(exe, [], { cwd: _vcPath.dirname(exe), detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });

  function _vcPython() {
    for (const c of ['python', 'py', 'C:\\Python314\\python.exe']) {
      try { const r = _vcCp.spawnSync(c, ['--version']); if (r.status === 0 || (r.stdout || r.stderr)) return c; } catch (e) {}
    }
    return 'python';
  }
  function _vcBackupMains(modPath) {
    const bkRoot = _vcPath.join(_vcState, 'fix_backup');
    const base = _vcPath.basename(modPath);
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const bk = _vcPath.join(bkRoot, base + '__' + ts);
    let n = 0;
    _vcFs.mkdirSync(bk, { recursive: true });
    (function walk(d) {
      for (const e of _vcFs.readdirSync(d, { withFileTypes: true })) {
        const p = _vcPath.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.patch_\d+$/.test(e.name)) { const rel = _vcPath.relative(modPath, p), dst = _vcPath.join(bk, rel); _vcFs.mkdirSync(_vcPath.dirname(dst), { recursive: true }); _vcFs.copyFileSync(p, dst); n++; }
      }
    })(modPath);
    try { // rotation: keep 2 newest per mod
      const all = _vcFs.readdirSync(bkRoot).filter(d => d.startsWith(base + '__')).sort();
      while (all.length > 2) { const old = all.shift(); _vcFs.rmSync(_vcPath.join(bkRoot, old), { recursive: true, force: true }); }
    } catch (e) {}
    return { bk, n };
  }
  _vcIpc.handle('hd2vc:fix', (_e, modPath, type) => {
    try {
      if (!modPath || !_vcFs.existsSync(modPath)) return { ok: false, error: 'mod folder not found' };
      const py = _vcPython();
      const { bk } = _vcBackupMains(modPath);
      const cfg = _vcReadCfg();
      const gameData = _vcPath.join(cfg.userGameDir, 'data');
      let res;
      if (type === 'particle/fx') res = _vcCp.spawnSync(py, [_vcPath.join(_vcDir, 'inject', 'particle_migrate.py'), modPath], { encoding: 'utf8', timeout: 120000 });
      else if (type === 'unit') res = _vcCp.spawnSync(py, [_vcPath.join(_vcDir, 'repatcher', 'repatch_driver.py'), gameData, modPath], { encoding: 'utf8', timeout: 300000 });
      else if (type === 'material') res = _vcCp.spawnSync(py, [_vcPath.join(_vcDir, 'repatcher', 'material_migrate.py'), gameData, modPath], { encoding: 'utf8', timeout: 300000 });
      else return { ok: false, error: 'no headless fixer for type ' + type };
      const out = ((res.stdout || '') + (res.stderr || '')).trim();
      let count = 0;
      const m = out.match(/(?:migrated|grafted)[^\d]*(\d+)|updated (\d+)\//i);
      if (m) count = parseInt(m[1] || m[2], 10);
      const cu = out.match(/custom skipped[^\d]*(\d+)|need SDK:\s*(\d+)/i);
      const customSkipped = cu ? parseInt(cu[1] || cu[2], 10) : 0;
      if (res.status !== 0 && !/migrated|updated|total/i.test(out)) return { ok: false, error: (out || 'exit ' + res.status).slice(-300), backup: bk };
      return { ok: true, count: count, customSkipped: customSkipped, backup: bk, output: out.slice(-300) };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });

  console.log('[HD2VC] IPC ready (root: ' + _vcDir + ')');
} catch (e) {
  console.error('[HD2VC] init failed', e);
}
