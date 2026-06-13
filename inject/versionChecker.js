// HD2 Arsenal add-on: resource format-version checker (load / runtime / sound classes).
// Self-contained, NOT obfuscated. Runs in the main process. No external deps beyond fs/path.
// Detects mods whose unit/material/particle resources are an OLDER format than the current game,
// which cause Fatal Error 0x44415441 (load) or in-mission crashes (runtime); plus wwise last-wins
// "silent override" sound collisions.
'use strict';
const fs = require('fs');
const path = require('path');

const UNIT = '16187218042980615487';        // 0xE0A48D0BE9A7453F
const MATERIAL = '16915718763308572383';    // 0xEAC0B497876ADEDF
const PARTICLE = '12112766700566326628';    // 0xA8193123526FAD64
const WBANK = '6006249203084351385';         // 0x535A7BD3E650D799
const WEVENT = '12624162998411505776';       // 0xAF32095C82F2B070
const PATCH_RE = /^([0-9a-f]{16})\.patch_(\d+)$/i;

// version field offset within each resource's data payload
const VTYPES = [
  { id: UNIT, name: 'unit', off: 0x2C, brk: 'load' },
  { id: MATERIAL, name: 'material', off: 0x00, brk: 'load' },
  { id: PARTICLE, name: 'particle/fx', off: 0x00, brk: 'runtime' },
];

function parsePatch(file) {
  let buf; try { buf = fs.readFileSync(file); } catch { return null; }
  if (buf.length < 0x10) return null;
  let c = 4;
  const numTypes = buf.readUInt32LE(c); c += 4;
  const numAssets = buf.readUInt32LE(c); c += 4; c += 4;
  if (numTypes > 0x2710 || numAssets > 0x186a0) return null;
  c += 0x38; const at = c + 0x20 * numTypes; if (at >= buf.length) return null; c = at;
  const out = [];
  for (let i = 0; i < numAssets; i++) {
    if (c + 0x50 > buf.length) break;
    const fileID = buf.readBigUInt64LE(c).toString();
    const typeID = buf.readBigUInt64LE(c + 8).toString();
    const dOff = Number(buf.readBigUInt64LE(c + 16));
    const dSize = buf.readUInt32LE(c + 56);
    let version = null;
    const vt = VTYPES.find(v => v.id === typeID);
    if (vt && dSize > 0 && dOff + vt.off + 4 <= buf.length) version = buf.readUInt32LE(dOff + vt.off);
    const isSound = typeID === WBANK || typeID === WEVENT;
    // for sound assets, fingerprint the data so we can tell if two mods modify a bank identically
    // (mnimal conflict) or differently (real last-wins conflict)
    let sig = null;
    if (isSound) {
      if (dSize > 0 && dOff + dSize <= buf.length) {
        let h = 0x811c9dc5; const end = dOff + dSize, step = dSize > 4096 ? 64 : 1;
        for (let p = dOff; p < end; p += step) { h ^= buf[p]; h = (h * 0x01000193) >>> 0; }
        sig = dSize + ':' + h.toString(16);
      } else sig = dSize + ':0';
    }
    out.push({ fileID, typeID, version, isSound, sig });
    c += 0x50;
  }
  return out;
}

function walkPatchFiles(dir) {
  const out = [];
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkPatchFiles(p));
    else if (/\.patch_\d+$/.test(e.name)) out.push(p);
  }
  return out;
}

function modPatchFiles(mod) {
  const inc = [];
  for (const o of mod.options || []) {
    if (o.enabled === false) continue;
    for (const i of o.include || []) inc.push(i);
    for (const s of o.suboptions || []) { if (s.enabled === false) continue; for (const i of s.include || []) inc.push(i); }
  }
  const dirs = inc.length ? inc.map(i => path.join(mod.path, i)) : [mod.path];
  const out = [];
  for (const d of dirs) out.push(...walkPatchFiles(d));
  return out;
}

// scan the deployed game data dir to learn the current (working) version per type
function deployedCurrentVersions(gameDataDir) {
  const cur = {}; // typeName -> {ver:count}
  let files; try { files = fs.readdirSync(gameDataDir); } catch { return cur; }
  for (const f of files) {
    if (!PATCH_RE.test(f)) continue;
    const assets = parsePatch(path.join(gameDataDir, f));
    if (!assets) continue;
    for (const a of assets) {
      const vt = VTYPES.find(v => v.id === a.typeID);
      if (vt && a.version != null) { (cur[vt.name] ||= {})[a.version] = (cur[vt.name]?.[a.version] || 0) + 1; }
    }
  }
  return cur;
}

/**
 * @param {string} gameDataDir  e.g. <gameDir>/data
 * @param {Array} mods          mod objects [{label, path, options}]
 * @param {object} opts         { selectedUuids?: string[], bundleRef?: {unit:{current},...} }
 * @returns { current, mods:[{label,types:{unit:{vers,min}},...}], incompatible:{load:[],runtime:[]}, soundCollisions:[] }
 */
function checkModVersions(gameDataDir, mods, opts = {}) {
  const deployed = deployedCurrentVersions(gameDataDir);
  const bundleRef = opts.bundleRef || {};
  const current = {};
  for (const vt of VTYPES) {
    const dk = Object.keys(deployed[vt.name] || {}).map(Number);
    if (dk.length) current[vt.name] = Math.min(...dk);                       // floor among proven-working
    else if (bundleRef[vt.name === 'particle/fx' ? 'particle_fx' : vt.name]) current[vt.name] = bundleRef[vt.name === 'particle/fx' ? 'particle_fx' : vt.name].current;
    else current[vt.name] = null;
  }

  let list = mods;
  if (opts.selectedUuids && opts.selectedUuids.length) {
    const set = new Set(opts.selectedUuids);
    list = mods.filter(m => set.has(m.uuid));
  }

  const perMod = [];
  const soundOwners = new Map(); // soundKey -> Map(label -> {enabled, order})
  const soundSig = new Map();    // soundKey -> Map(label -> sig)
  for (let order = 0; order < list.length; order++) {
    const mod = list[order];
    const types = {}; // name -> {versions:Set, count}
    for (const pf of modPatchFiles(mod)) {
      const assets = parsePatch(pf);
      if (!assets) continue;
      for (const a of assets) {
        const vt = VTYPES.find(v => v.id === a.typeID);
        if (vt && a.version != null) { (types[vt.name] ||= { versions: new Set(), count: 0 }); types[vt.name].versions.add(a.version); types[vt.name].count++; }
        if (a.isSound) { const k = a.typeID + ':' + a.fileID; if (!soundOwners.has(k)) soundOwners.set(k, new Map()); soundOwners.get(k).set(mod.label, { enabled: mod.enabled !== false, order });
          if (!soundSig.has(k)) soundSig.set(k, new Map()); soundSig.get(k).set(mod.label, a.sig); }
      }
    }
    perMod.push({ label: mod.label, uuid: mod.uuid, modPath: mod.path || '', folder: mod.path ? path.basename(mod.path) : '', types });
  }

  const incompatible = { load: [], runtime: [] };
  for (const m of perMod) {
    for (const vt of VTYPES) {
      const t = m.types[vt.name]; if (!t) continue;
      const cur = current[vt.name]; if (cur == null) continue;
      const maxv = Math.max(...t.versions);
      if (maxv < cur) {
        const rec = { label: m.label, uuid: m.uuid, folder: m.folder, modPath: m.modPath, type: vt.name, modVer: Math.min(...t.versions), current: cur, count: t.count };
        incompatible[vt.brk].push(rec);
      }
    }
  }

  // sound: last-wins silent overrides — group by mod-SET (dedupe), attach shared asset details + winner
  const bySet = new Map();
  for (const [k, owners] of soundOwners) {
    if (owners.size < 2) continue;
    const labels = [...owners.keys()].sort();
    const setKey = labels.join('|');
    if (!bySet.has(setKey)) bySet.set(setKey, { modInfo: owners, mods: labels, assets: [], keys: [] });
    const sep = k.indexOf(':');
    const typeId = k.slice(0, sep), fileID = k.slice(sep + 1);
    bySet.get(setKey).assets.push({ kind: typeId === WBANK ? 'bank' : 'event', fileID });
    bySet.get(setKey).keys.push(k);
  }
  // Return collision sets. realConflict = mods modify a shared asset with DIFFERENT content
  // (true last-wins loss). If all identical -> mnimal (any order, nothing lost). WINNER computed by IPC.
  const soundCollisions = [...bySet.values()].map(c => {
    const banks = c.assets.filter(a => a.kind === 'bank').length, events = c.assets.filter(a => a.kind === 'event').length;
    let realConflict = false;
    for (const k of c.keys) {
      const sm = soundSig.get(k); if (!sm) continue;
      const sigs = c.mods.map(l => sm.get(l)).filter(s => s != null);
      if (new Set(sigs).size > 1) { realConflict = true; break; }
    }
    return { mods: c.mods, assets: c.assets, banks, events, realConflict };
  });

  return { current, scope: opts.scope || '', priority: opts.firstWins ? 'first-mod wins (Set first mod = highest priority)' : 'last-mod wins (Set last mod = highest priority)', mods: perMod.map(m => ({ label: m.label, uuid: m.uuid, folder: m.folder, types: Object.fromEntries(Object.entries(m.types).map(([n, t]) => [n, { count: t.count, versions: [...t.versions] }])) })), incompatible, soundCollisions };
}

module.exports = { checkModVersions };
