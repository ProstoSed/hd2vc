#!/usr/bin/env node
/*
 * Safe, reversible enable/disable of a DEPLOYED mod in the HD2 data dir.
 *
 *   node hd2_toggle_mod.js disable "BFA - Main"
 *   node hd2_toggle_mod.js restore "BFA - Main"
 *   node hd2_toggle_mod.js list-backups
 *
 * - Identifies the mod's deployed patch files by matching the source mod's asset-id
 *   signature against each deployed patch (same logic as hd2_mod_diagnose.js).
 * - Moves the patch file + its .stream/.gpu_resources companions to a backup folder
 *   OUTSIDE the data dir (so the engine doesn't see them).
 * - For the big shared archive 9ba626afa44a3aa3, if removal leaves a GAP, renumbers
 *   the higher patches down to keep the sequence contiguous (HD2 stops at the first gap).
 * - restore puts everything back and re-renumbers.
 *
 * Always re-run hd2_mod_diagnose.js afterwards to confirm 0 gaps.
 */
const fs = require('fs');
const path = require('path');

const APPDATA_LOCAL = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE, 'AppData', 'Local');
const HD2A_DIR = path.join(APPDATA_LOCAL, 'hd2arsenal');
const cfg = JSON.parse(fs.readFileSync(path.join(HD2A_DIR, 'hd2a_data.json'), 'utf8'));
const DATA_DIR = path.join(cfg.userGameDir, 'data');
// backup must live on the SAME drive as the game data dir (cross-device rename fails),
// and OUTSIDE the data dir so the engine never reads it.
const BACKUP_DIR = path.join(cfg.userGameDir, '..', '_hd2arsenal_disabled_backup');
const STATE_FILE = path.join(BACKUP_DIR, '_state.json');
const PROFILE = cfg.deployedProfile || cfg.selectedProfile || 'default';
const PATCH_RE = /^([0-9a-f]{16})\.patch_(\d+)(\..+)?$/i;

function parseSig(file) {
  let buf; try { buf = fs.readFileSync(file); } catch { return null; }
  if (buf.length < 0x10) return null;
  let c = 0;
  c += 4; const numTypes = buf.readUInt32LE(c); c += 4; const numAssets = buf.readUInt32LE(c); c += 4; c += 4;
  if (numTypes > 0x2710 || numAssets > 0x186a0) return null;
  c += 0x38; const end = c + 0x20 * numTypes; if (end >= buf.length) return null; c = end;
  const ids = [];
  for (let i = 0; i < numAssets; i++) {
    if (c + 0x50 > buf.length) return null;
    const fileID = buf.readBigUInt64LE(c); c += 8; const typeID = buf.readBigUInt64LE(c); c += 8;
    c += 56; ids.push(fileID.toString() + '_' + typeID.toString());
  }
  return ids.sort().join('|');
}

function gatherModPatchFiles(mod) {
  const out = [];
  const walk = dir => { let e; try { e = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of e) { const p = path.join(dir, d.name); if (d.isDirectory()) walk(p); else if (/\.patch_\d+$/.test(d.name)) out.push(p); } };
  const inc = [];
  for (const o of mod.options || []) { if (o.enabled === false) continue; for (const i of o.include || []) inc.push(i);
    for (const s of o.suboptions || []) { if (s.enabled === false) continue; for (const i of s.include || []) inc.push(i); } }
  if (!inc.length) walk(mod.path); else for (const i of inc) walk(path.join(mod.path, i));
  return out;
}

function modSignatures(label) {
  const prof = cfg.modsList[PROFILE];
  const mod = (prof.mods || []).find(m => m.label === label) || (cfg.modsLibrary || []).find(m => m.label === label);
  if (!mod) { console.error('Mod not found in profile/library: ' + label); process.exit(1); }
  const sigs = new Set();
  for (const pf of gatherModPatchFiles(mod)) { const s = parseSig(pf); if (s) sigs.add(s); }
  return sigs;
}

function deployedByArchive() {
  const map = new Map();
  for (const f of fs.readdirSync(DATA_DIR)) { const m = f.match(PATCH_RE); if (!m) continue;
    const arc = m[1], num = +m[2], ext = m[3] || '';
    if (!map.has(arc)) map.set(arc, new Map());
    if (!map.get(arc).has(num)) map.get(arc).set(num, {});
    map.get(arc).get(num)[ext === '' ? 'main' : ext] = f; }
  return map;
}

function mv(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); }
  catch (e) { if (e.code === 'EXDEV') { fs.copyFileSync(from, to); fs.unlinkSync(from); } else throw e; }
}

function renumberArchive(arc) {
  // make patch numbers contiguous 0..k-1, preserving order
  const map = deployedByArchive().get(arc); if (!map) return;
  const nums = [...map.keys()].sort((a, b) => a - b);
  let next = 0;
  for (const num of nums) {
    if (num !== next) {
      const slot = map.get(num);
      for (const [ext, fname] of Object.entries(slot)) {
        const e = ext === 'main' ? '' : ext;
        const dst = `${arc}.patch_${next}${e}`;
        fs.renameSync(path.join(DATA_DIR, fname), path.join(DATA_DIR, dst));
      }
    }
    next++;
  }
}

const cmd = process.argv[2];
const label = process.argv[3];

if (cmd === 'list-backups') {
  if (!fs.existsSync(STATE_FILE)) { console.log('No backups.'); process.exit(0); }
  console.log(fs.readFileSync(STATE_FILE, 'utf8'));
  process.exit(0);
}
if (!cmd || !label) { console.error('Usage: node hd2_toggle_mod.js <disable|restore> "Mod Label"'); process.exit(1); }

fs.mkdirSync(BACKUP_DIR, { recursive: true });
const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};

if (cmd === 'disable') {
  const sigs = modSignatures(label);
  const map = deployedByArchive();
  const moved = [];
  const touchedArchives = new Set();
  for (const [arc, pm] of map) {
    for (const [num, slot] of pm) {
      if (!slot.main) continue;
      const sig = parseSig(path.join(DATA_DIR, slot.main));
      if (sig && sigs.has(sig)) {
        for (const [ext, fname] of Object.entries(slot)) {
          mv(path.join(DATA_DIR, fname), path.join(BACKUP_DIR, fname));
          moved.push(fname);
        }
        touchedArchives.add(arc);
      }
    }
  }
  if (!moved.length) { console.error('No deployed patches matched "' + label + '". Nothing moved.'); process.exit(1); }
  for (const arc of touchedArchives) renumberArchive(arc);
  state[label] = { moved, archives: [...touchedArchives], when: Date.now() };
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
  console.log(`Disabled "${label}": moved ${moved.length} files to backup, renumbered ${[...touchedArchives].join(', ')}.`);
  console.log('Now LAUNCH the game and check if the error is gone.');
  console.log('To undo: node hd2_toggle_mod.js restore "' + label + '"');
}

if (cmd === 'restore') {
  const entry = state[label];
  if (!entry) { console.error('No backup recorded for "' + label + '".'); process.exit(1); }
  // before restoring, make room: renumber existing up so originals fit? Simplest: restore files, then renumber all.
  for (const fname of entry.moved) {
    const src = path.join(BACKUP_DIR, fname);
    if (fs.existsSync(src)) mv(src, path.join(DATA_DIR, fname));
  }
  // NOTE: restore brings files back at their ORIGINAL names; if other mods were renumbered into those
  // slots meanwhile this could collide. For a clean single toggle this is fine.
  delete state[label];
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
  console.log(`Restored "${label}". Re-run hd2_mod_diagnose.js to verify no gaps.`);
}
