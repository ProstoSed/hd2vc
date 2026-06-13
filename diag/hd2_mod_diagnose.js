#!/usr/bin/env node
/*
 * HD2 Mod Conflict / Crash Diagnostic  (standalone, read-only)
 * ------------------------------------------------------------
 * Reuses HD2Arsenal's exact patch-archive parse format.
 *
 * What it does:
 *  1. Reads the DEPLOYED game data dir, groups files by base archive + patch number.
 *  2. Detects numbering GAPS  (HD2 stops loading patches at the first missing index).
 *  3. Parses every deployed .patch_N -> flags CORRUPT / unparseable patches (crash the engine).
 *  4. Cross-checks companion files (.stream / .gpu_resources) sizes vs what the header expects.
 *  5. Reads the active profile's mod library, parses each enabled mod's patches, and
 *     ATTRIBUTES each deployed patch_N back to the source mod (by asset-id set match).
 *  6. Reports ASSET COLLISIONS: which mods fight over the same (fileID,typeID) in the same archive.
 *
 * Usage:
 *   node hd2_mod_diagnose.js                 (uses paths from hd2a_data.json)
 *   node hd2_mod_diagnose.js --profile NAME  (analyze a specific profile instead of deployed)
 */
const fs = require('fs');
const path = require('path');

const APPDATA_LOCAL = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE, 'AppData', 'Local');
const HD2A_DIR = path.join(APPDATA_LOCAL, 'hd2arsenal');
const DATA_JSON = path.join(HD2A_DIR, 'hd2a_data.json');

// known HD2 (Stingray) asset type murmur64 hashes -> human name
const TYPE_NAMES = {
  '16915718763308572383': 'material',     // 0xEAC0B497876ADEDF
  '16187218042980615487': 'unit',         // 0xE0A48D0BE9A7453F
  '12624162998411505776': 'wwise_event',  // 0xAF32095C82F2B070
  '6006249203084351385': 'wwise_bank',    // 0x535A7BD3E650D799
  '14791653903438781185': 'texture',      // 0xCD4238C6A0C69E... (approx)
  '1796326600331513696': 'wwise_dep',
};
const typeName = id => TYPE_NAMES[id] ? `${TYPE_NAMES[id]}` : `type#${id}`;

function die(m) { console.error('FATAL: ' + m); process.exit(1); }
if (!fs.existsSync(DATA_JSON)) die('hd2a_data.json not found at ' + DATA_JSON);
const cfg = JSON.parse(fs.readFileSync(DATA_JSON, 'utf8'));
const GAME_DIR = cfg.userGameDir;
const DATA_DIR = path.join(GAME_DIR, 'data');
if (!fs.existsSync(DATA_DIR)) die('Game data dir not found: ' + DATA_DIR);

const argProfile = (() => {
  const i = process.argv.indexOf('--profile');
  return i >= 0 ? process.argv[i + 1] : null;
})();
const PROFILE = argProfile || cfg.deployedProfile || cfg.selectedProfile || 'default';

// ---- exact HD2 patch parser (ported from patchAssetCollectorWorker.js) ----
function parsePatchFile(file) {
  let buf;
  try { buf = fs.readFileSync(file); } catch { return null; }
  if (buf.length < 0x10) return { corrupt: true, reason: 'file < 16 bytes', size: buf.length };
  let c = 0;
  const magic = buf.readUInt32LE(c); c += 4;
  const numTypes = buf.readUInt32LE(c); c += 4;
  const numAssets = buf.readUInt32LE(c); c += 4;
  const unk = buf.readUInt32LE(c); c += 4;
  if (numTypes > 0x2710 || numAssets > 0x186a0)
    return { corrupt: true, reason: `insane counts types=${numTypes} assets=${numAssets}`, magic };
  c += 0x38;                       // 56-byte header blob
  const typeTableEnd = c + 0x20 * numTypes;
  if (typeTableEnd >= buf.length)
    return { corrupt: true, reason: `type table overruns file (need ${typeTableEnd}, have ${buf.length})`, magic, numTypes, numAssets };
  c = typeTableEnd;
  const assets = [];
  let sumStream = 0n, sumGpu = 0n, sumData = 0n;
  const ENTRY = 0x50;
  for (let i = 0; i < numAssets; i++) {
    if (c + ENTRY > buf.length)
      return { corrupt: true, reason: `asset entry ${i}/${numAssets} overruns file`, magic, numTypes, numAssets, assets };
    const fileID = buf.readBigUInt64LE(c); c += 8;
    const typeID = buf.readBigUInt64LE(c); c += 8;
    const dataOffset = buf.readBigUInt64LE(c); c += 8;
    const streamDataOffset = buf.readBigUInt64LE(c); c += 8;
    const gpuResourceOffset = buf.readBigUInt64LE(c); c += 8;
    c += 8; // unknownA
    c += 8; // unknownB
    const dataSize = buf.readUInt32LE(c); c += 4;
    const streamDataSize = buf.readUInt32LE(c); c += 4;
    const gpuResourceSize = buf.readUInt32LE(c); c += 4;
    c += 4; // unknown32A
    c += 4; // unknown32B
    const entryIndex = buf.readUInt32LE(c); c += 4;
    sumData += BigInt(dataSize); sumStream += BigInt(streamDataSize); sumGpu += BigInt(gpuResourceSize);
    // `unit` resources carry a format-version u32 at payload offset +44. The current game build
    // expects one specific value; an older value = incompatible -> Fatal Error 0x44415441.
    let unitVersion = null, materialVersion = null, particleVersion = null;
    const dOff = Number(dataOffset);
    const tIdStr = typeID.toString();
    if (tIdStr === '16187218042980615487' && dataSize > 0 && dOff + 48 <= buf.length)
      unitVersion = buf.readUInt32LE(dOff + 44);          // unit format version @ payload+0x2C
    if (tIdStr === '16915718763308572383' && dataSize > 0 && dOff + 4 <= buf.length)
      materialVersion = buf.readUInt32LE(dOff);            // material format version @ payload+0x00
    if (tIdStr === '12112766700566326628' && dataSize > 0 && dOff + 4 <= buf.length)
      particleVersion = buf.readUInt32LE(dOff);            // particle/fx format version @ payload+0x00 (0xA8193123526FAD64)
    assets.push({ fileID: fileID.toString(), typeID: tIdStr, entryIndex, dataSize, streamDataSize, gpuResourceSize,
      streamEnd: streamDataOffset + BigInt(streamDataSize), gpuEnd: gpuResourceOffset + BigInt(gpuResourceSize), unitVersion, materialVersion, particleVersion });
  }
  return { corrupt: false, magic, numTypes, numAssets, assets, sumData, sumStream, sumGpu };
}

// ---- enumerate deployed data dir ----
const PATCH_RE = /^([0-9a-f]{16})\.patch_(\d+)(\..+)?$/i;
const files = fs.readdirSync(DATA_DIR);
const sizeOf = f => { try { return fs.statSync(path.join(DATA_DIR, f)).size; } catch { return -1; } };

// archive -> { patches: Map<num, {main,stream,gpu}> }
const archives = new Map();
for (const f of files) {
  const m = f.match(PATCH_RE);
  if (!m) continue;
  const [, arc, numS, ext] = m;
  const num = parseInt(numS, 10);
  if (!archives.has(arc)) archives.set(arc, new Map());
  const pm = archives.get(arc);
  if (!pm.has(num)) pm.set(num, {});
  const slot = pm.get(num);
  if (!ext) slot.main = f;
  else if (ext === '.stream') slot.stream = f;
  else if (ext === '.gpu_resources') slot.gpu = f;
  else slot.other = (slot.other || []).concat(f);
}

console.log('================ HD2 MOD DIAGNOSTIC ================');
console.log('Game data dir :', DATA_DIR);
console.log('Active profile:', PROFILE);
console.log('Archives with patches:', archives.size);
console.log('');

// ---- per-archive structural analysis ----
const problems = [];
const deployedParsed = new Map(); // "arc#num" -> parse result (main)
for (const [arc, pm] of [...archives.entries()].sort()) {
  const nums = [...pm.keys()].sort((a, b) => a - b);
  const max = nums[nums.length - 1];
  const gaps = [];
  for (let i = 0; i <= max; i++) if (!pm.has(i)) gaps.push(i);

  console.log(`--- archive ${arc}  (patches: ${nums.length}, range 0..${max})`);
  if (gaps.length) {
    console.log(`  !! NUMBERING GAP at patch_${gaps.join(', patch_')}`);
    console.log(`     HD2 stops loading at the first gap -> patch_${gaps[0]}+ are IGNORED (mods "fall out").`);
    problems.push({ kind: 'gap', arc, firstGap: gaps[0], lostFrom: gaps[0], maxPatch: max });
  }
  for (const num of nums) {
    const slot = pm.get(num);
    if (!slot.main) { console.log(`  patch_${num}: (no main file, only companions)`); continue; }
    const full = path.join(DATA_DIR, slot.main);
    const r = parsePatchFile(full);
    deployedParsed.set(arc + '#' + num, r);
    if (!r) { console.log(`  patch_${num}: UNREADABLE`); problems.push({ kind: 'unreadable', arc, num, file: slot.main }); continue; }
    if (r.corrupt) {
      console.log(`  patch_${num}: !! CORRUPT -> ${r.reason}   [${slot.main}]`);
      problems.push({ kind: 'corrupt', arc, num, file: slot.main, reason: r.reason });
      continue;
    }
    // companion size sanity + STRICT offset bounds (this is what the engine validates -> 0x44415441 "DATA")
    const notes = [];
    const streamSize = BigInt(slot.stream ? sizeOf(slot.stream) : 0);
    const gpuSize = BigInt(slot.gpu ? sizeOf(slot.gpu) : 0);
    if (r.sumStream > 0n && (!slot.stream || streamSize === 0n)) {
      notes.push(`expects ${r.sumStream} stream bytes but .stream is ${slot.stream ? streamSize + 'B' : 'MISSING'}`);
      problems.push({ kind: 'stream-missing', arc, num, file: slot.main, expected: r.sumStream.toString() });
    }
    if (r.sumGpu > 0n && (!slot.gpu || gpuSize === 0n)) {
      notes.push(`expects ${r.sumGpu} gpu bytes but .gpu_resources is ${slot.gpu ? gpuSize + 'B' : 'MISSING'}`);
      problems.push({ kind: 'gpu-missing', arc, num, file: slot.main, expected: r.sumGpu.toString() });
    }
    // per-asset bounds: an offset+size beyond the companion file = data corruption the engine rejects
    let streamOOB = 0, gpuOOB = 0, worstStream = 0n, worstGpu = 0n;
    for (const a of r.assets) {
      if (a.streamDataSize > 0 && a.streamEnd > streamSize) { streamOOB++; if (a.streamEnd > worstStream) worstStream = a.streamEnd; }
      if (a.gpuResourceSize > 0 && a.gpuEnd > gpuSize) { gpuOOB++; if (a.gpuEnd > worstGpu) worstGpu = a.gpuEnd; }
    }
    if (streamOOB) {
      notes.push(`STREAM OUT-OF-BOUNDS: ${streamOOB} asset(s) point past .stream end (need ${worstStream}, have ${streamSize})`);
      problems.push({ kind: 'oob-stream', arc, num, file: slot.main, count: streamOOB });
    }
    if (gpuOOB) {
      notes.push(`GPU OUT-OF-BOUNDS: ${gpuOOB} asset(s) point past .gpu_resources end (need ${worstGpu}, have ${gpuSize})`);
      problems.push({ kind: 'oob-gpu', arc, num, file: slot.main, count: gpuOOB });
    }
    const tag = notes.length ? '  !! ' + notes.join('; ') : '';
    console.log(`  patch_${num}: ok  assets=${r.numAssets} types=${r.numTypes}${tag}`);
  }
  console.log('');
}

// ---- map active profile mods -> their source asset sets ----
function gatherModPatchFiles(mod) {
  // returns array of absolute patch-file paths for ENABLED options/suboptions
  const out = [];
  const base = mod.path;
  const walkDir = dir => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walkDir(p);
      else if (/\.patch_\d+$/.test(e.name)) out.push(p); // main patch only (assets live here)
    }
  };
  const includes = [];
  for (const opt of mod.options || []) {
    if (opt.enabled === false) continue;
    for (const inc of opt.include || []) includes.push(inc);
    for (const sub of opt.suboptions || []) {
      if (sub.enabled === false) continue;
      for (const inc of sub.include || []) includes.push(inc);
    }
  }
  if (includes.length === 0) {
    // no options metadata -> deploy whole mod root
    walkDir(base);
  } else {
    for (const inc of includes) walkDir(path.join(base, inc));
  }
  return out;
}

const profile = (cfg.modsList || {})[PROFILE];
if (!profile) die('Profile not found: ' + PROFILE);
const profMods = profile.mods || [];
console.log('================ MOD ASSET MAP (profile mods: ' + profMods.length + ') ================\n');

// assetKey "arc?fileID_typeID" -> [{mod, patchNum?}]
// Build per-mod: archive -> Set(fileID_typeID), plus a content signature per source patch file.
const modAssetOwners = new Map(); // key -> Set(modLabel)
const modSummaries = [];
// signature of a parsed patch = sorted "fileID_typeID" joined -> to attribute deployed patch to mod
const sigToMod = new Map(); // signature -> modLabel

const UNIT_TYPE = '16187218042980615487';
for (const mod of profMods) {
  const pfs = gatherModPatchFiles(mod);
  const perArchive = new Map();
  const typeCounts = {};            // typeID -> count
  const unitVersions = {};          // version -> count
  const materialVersions = {};      // version -> count
  const particleVersions = {};      // version -> count
  let totalAssets = 0, parsedFiles = 0, corruptFiles = 0;
  for (const pf of pfs) {
    const m = path.basename(pf).match(PATCH_RE);
    const arc = m ? m[1] : 'unknown';
    const r = parsePatchFile(pf);
    if (!r) continue;
    if (r.corrupt) { corruptFiles++; continue; }
    parsedFiles++;
    const ids = [];
    for (const a of r.assets) {
      typeCounts[a.typeID] = (typeCounts[a.typeID] || 0) + 1;
      if (a.unitVersion != null) unitVersions[a.unitVersion] = (unitVersions[a.unitVersion] || 0) + 1;
      if (a.materialVersion != null) materialVersions[a.materialVersion] = (materialVersions[a.materialVersion] || 0) + 1;
      if (a.particleVersion != null) particleVersions[a.particleVersion] = (particleVersions[a.particleVersion] || 0) + 1;
      const idk = a.fileID + '_' + a.typeID;
      ids.push(idk);
      const fullKey = arc + '?' + idk;
      if (!modAssetOwners.has(fullKey)) modAssetOwners.set(fullKey, new Set());
      modAssetOwners.get(fullKey).add(mod.label);
      if (!perArchive.has(arc)) perArchive.set(arc, new Set());
      perArchive.get(arc).add(idk);
      totalAssets++;
    }
    const sig = ids.slice().sort().join('|');
    if (sig) sigToMod.set(sig, mod.label);
  }
  const unitCount = typeCounts[UNIT_TYPE] || 0;
  modSummaries.push({ label: mod.label, files: pfs.length, parsedFiles, corruptFiles, archives: perArchive, unitCount, unitVersions, materialVersions, particleVersions, ts: (mod.nexusData || {}).updateTimestamp });
  const arcList = [...perArchive.entries()].map(([a, s]) => `${a}(${s.size})`).join(', ');
  const unitTag = unitCount ? `  [replaces ${unitCount} UNIT — breaks on game updates]` : '';
  console.log(`  ${mod.label}: ${parsedFiles} patch files${corruptFiles ? ', ' + corruptFiles + ' CORRUPT' : ''} | archives: ${arcList || 'none'}${unitTag}`);
}

// ---- REAL resource-format-version checks (prove 0x44415441 incompatibility, not a date guess) ----
// Each moddable resource type carries a format-version field in its payload. The current game build
// expects one specific value; a mod whose resources are an OLDER version is parsed with the wrong
// struct layout -> Fatal Error 0x44415441. We learn "current" from what the game currently loads:
//   1) resources present in the DEPLOYED data dir (validated by a successful launch), else
//   2) the highest version seen across all profile mods (versions increment over time).
const hx = v => '0x' + Number(v).toString(16);
// optional bundle reference (current game versions per type) produced by hd2-repatcher/dump_current_versions.py
let bundleRef = {};
try { bundleRef = JSON.parse(fs.readFileSync(path.join(__dirname, 'current_versions.json'), 'utf8')); } catch {}

// resource types that carry a usable format-version field, and how a mismatch manifests:
//   break 'load'    -> validated at startup, older = Fatal Error 0x44415441 (game won't launch)
//   break 'runtime' -> not checked at load; older = crash IN-MISSION when the resource is instantiated
const VERSIONED_TYPES = [
  { name: 'unit',        key: 'unitVersions',     sel: m => m.unitVersions,     refKey: 'unit',        break: 'load' },
  { name: 'material',    key: 'materialVersions', sel: m => m.materialVersions, refKey: 'material',    break: 'load' },
  { name: 'particle/fx', key: 'particleVersions', sel: m => m.particleVersions, refKey: 'particle_fx', break: 'runtime' },
];
function versionCheck(t) {
  const deployedVers = {};
  for (const r of deployedParsed.values()) { if (!r || r.corrupt) continue;
    for (const a of r.assets) { const v = t.name === 'unit' ? a.unitVersion : t.name === 'material' ? a.materialVersion : a.particleVersion;
      if (v != null) deployedVers[v] = (deployedVers[v] || 0) + 1; } }
  // threshold = lowest version among DEPLOYED-and-working assets (proven OK); fall back to bundle ref.
  const deployedKeys = Object.keys(deployedVers).map(Number);
  let current, basis;
  if (deployedKeys.length) { current = Math.min(...deployedKeys); basis = `min of ${Object.values(deployedVers).reduce((a, b) => a + b, 0)} live deployed`; }
  else if (bundleRef[t.refKey]) { current = bundleRef[t.refKey].current; basis = 'game bundle reference'; }
  else { const all = new Set(); for (const m of modSummaries) for (const v of Object.keys(t.sel(m))) all.add(Number(v)); current = Math.max(0, ...all); basis = 'newest mod (no live sample)'; }
  const mods = modSummaries.map(m => { const vers = Object.keys(t.sel(m)).map(Number); return { m, vers, n: Object.values(t.sel(m)).reduce((a, b) => a + b, 0) }; })
    .filter(x => x.n > 0).map(x => ({ ...x, minVer: Math.min(...x.vers), maxVer: Math.max(...x.vers) }))
    .sort((a, b) => a.minVer - b.minVer || b.n - a.n);
  const sym = t.break === 'load' ? 'Fatal Error 0x44415441 at startup' : 'crash IN-MISSION when the effect/asset spawns';
  console.log(`\n================ ${t.name.toUpperCase()} FORMAT-VERSION CHECK  [${t.break === 'load' ? 'LOAD-break' : 'RUNTIME-break'}] ================`);
  console.log(`  Current ${t.name} version: ${hx(current)}  (${basis})`);
  console.log(`  Older ${t.name} => ${sym}.\n`);
  if (!mods.length) { console.log(`  (no ${t.name}-bearing mods in this profile)`); return []; }
  const bad = [];
  for (const x of mods) {
    const verStr = x.vers.sort((a, b) => a - b).map(hx).join(',');
    const incompat = x.maxVer < current;
    if (incompat) bad.push({ label: x.m.label, minVer: x.minVer, current, type: t.name, break: t.break });
    console.log(`  ${incompat ? '❌' : '✅'} ${x.m.label}  — ${x.n} ${t.name} @ ${verStr}${incompat ? `  INCOMPATIBLE (current ${hx(current)})` : ''}`);
  }
  return bad;
}
const allBad = [];
for (const t of VERSIONED_TYPES) allBad.push(...versionCheck(t));
if (allBad.length) {
  const byMod = new Map();
  for (const b of allBad) { if (!byMod.has(b.label)) byMod.set(b.label, []); byMod.get(b.label).push(b); }
  const loadBreak = [...byMod].filter(([, v]) => v.some(b => b.break === 'load'));
  const runBreak = [...byMod].filter(([, v]) => v.every(b => b.break === 'runtime'));
  console.log('\n  >>> INCOMPATIBLE MODS (outdated resource format vs current game):');
  if (loadBreak.length) {
    console.log('     -- WILL NOT LOAD (Fatal Error 0x44415441 at startup):');
    for (const [k, v] of loadBreak) console.log(`        ${k}  (${v.map(b => `${b.type} @ ${hx(b.minVer)}`).join(', ')})`);
  }
  if (runBreak.length) {
    console.log('     -- LOADS but CRASHES IN-MISSION (effect/asset spawns):');
    for (const [k, v] of runBreak) console.log(`        ${k}  (${v.map(b => `${b.type} @ ${hx(b.minVer)}`).join(', ')})`);
  }
}

// ---- attribute deployed patches to source mods ----
console.log('\n================ DEPLOYED PATCH -> SOURCE MOD ================\n');
for (const [arc, pm] of [...archives.entries()].sort()) {
  const nums = [...pm.keys()].sort((a, b) => a - b);
  for (const num of nums) {
    const r = deployedParsed.get(arc + '#' + num);
    if (!r || r.corrupt) continue;
    const sig = r.assets.map(a => a.fileID + '_' + a.typeID).sort().join('|');
    const owner = sigToMod.get(sig);
    console.log(`  ${arc}.patch_${num}  -> ${owner || '??? (no exact source match)'}`);
  }
}

// ---- cross-mod asset collisions ----
console.log('\n================ ASSET COLLISIONS (mods fighting over same asset) ================\n');
const collisions = [];
for (const [key, owners] of modAssetOwners) {
  if (owners.size > 1) {
    const [arc, idk] = key.split('?');
    collisions.push({ arc, idk, mods: [...owners] });
  }
}
if (collisions.length === 0) {
  console.log('  No cross-mod asset-id collisions in profile "' + PROFILE + '".');
} else {
  // group by mod-pair
  const byPair = new Map();
  for (const c of collisions) {
    const k = c.mods.slice().sort().join('  <->  ');
    if (!byPair.has(k)) byPair.set(k, []);
    byPair.get(k).push(c);
  }
  for (const [pair, list] of [...byPair.entries()].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${pair}`);
    console.log(`     -> ${list.length} shared asset(s). Last-deployed wins; incompatible data here can crash.`);
    for (const c of list.slice(0, 4)) { const [fid, tid] = c.idk.split('_'); console.log(`        archive ${c.arc}  ${typeName(tid)}  file=${fid}`); }
    if (list.length > 4) console.log(`        ... and ${list.length - 4} more`);
    console.log('');
  }
}

// ---- LOAD-ORDER MERGE SIMULATION (mimics HD2 building one asset index over base + patch_0..N) ----
// HD2 overlays patches in numeric order onto a base archive. Each (fileID,typeID) is one logical
// asset. When a patch re-introduces a key already present in the chain, the merged index gets a
// duplicate entry -> the engine rejects the data ("Fatal Error ... 0x44415441 'DATA'").
// Sound assets (wwise_*) are commonly stackable; unit/material duplicates in the same archive are
// the classic hard load-failure. We process in load order and report the FIRST crash-class clash.
console.log('\n================ LOAD-ORDER MERGE SIMULATION (engine emulation) ================\n');
const CRASH_TYPES = new Set(['16187218042980615487' /*unit*/, '16915718763308572383' /*material*/]);
const sigOf = r => r.assets.map(a => a.fileID + '_' + a.typeID).sort().join('|');
const modOfPatch = (arc, num) => { const r = deployedParsed.get(arc + '#' + num); return r && !r.corrupt ? (sigToMod.get(sigOf(r)) || '??? ' + arc + '.patch_' + num) : '??? '; };
let firstClash = null;
const clashLog = [];
for (const [arc, pm] of [...archives.entries()].sort()) {
  const seen = new Map(); // key -> {num, idx}
  const nums = [...pm.keys()].sort((a, b) => a - b);
  for (const num of nums) {
    const r = deployedParsed.get(arc + '#' + num);
    if (!r || r.corrupt) continue;
    const ownMod = modOfPatch(arc, num);
    r.assets.forEach((a, idx) => {
      const key = a.fileID + '_' + a.typeID;
      if (seen.has(key)) {
        const prev = seen.get(key);
        const rec = { arc, key, fileID: a.fileID, typeID: a.typeID, type: typeName(a.typeID),
          firstNum: prev.num, firstMod: modOfPatch(arc, prev.num), dupNum: num, dupMod: ownMod,
          crashClass: CRASH_TYPES.has(a.typeID) };
        clashLog.push(rec);
        if (rec.crashClass && !firstClash) firstClash = rec;
      } else seen.set(key, { num, idx });
    });
  }
}
if (clashLog.length === 0) {
  console.log('  No duplicate asset keys across the patch chain. (Engine would NOT throw 0x44415441 from a merge clash.)');
} else {
  const crashClash = clashLog.filter(c => c.crashClass);
  const soundClash = clashLog.filter(c => !c.crashClass);
  console.log(`  Duplicate asset keys found: ${clashLog.length}  (crash-class unit/material: ${crashClash.length}, sound/other: ${soundClash.length})`);
  if (firstClash) {
    console.log('\n  >>> FIRST crash-class duplicate the engine reaches while merging (= most likely 0x44415441 trigger):');
    console.log(`      archive ${firstClash.arc}  ${firstClash.type}  file=${firstClash.fileID}`);
    console.log(`      first defined in patch_${firstClash.firstNum}  [${firstClash.firstMod}]`);
    console.log(`      RE-defined  in patch_${firstClash.dupNum}  [${firstClash.dupMod}]   <-- engine chokes here`);
  }
  // which mod-pairs produce crash-class duplicates, ranked
  const pairs = new Map();
  for (const c of crashClash) {
    const k = [c.firstMod, c.dupMod].sort().join('  <->  ');
    if (!pairs.has(k)) pairs.set(k, { unit: 0, material: 0 });
    pairs.get(k)[c.type === 'unit' ? 'unit' : 'material']++;
  }
  if (pairs.size) {
    console.log('\n  Crash-class (unit/material) duplicate sources, ranked:');
    for (const [k, v] of [...pairs.entries()].sort((a, b) => (b[1].unit + b[1].material) - (a[1].unit + a[1].material)))
      console.log(`      ${k}   ->  ${v.unit} unit, ${v.material} material`);
  }
  // detailed dump of crash-class duplicates (patch numbers + fileIDs)
  console.log('\n  --- crash-class duplicate detail (load order) ---');
  for (const c of crashClash.slice(0, 30))
    console.log(`      patch_${c.firstNum} [${c.firstMod}]  vs  patch_${c.dupNum} [${c.dupMod}]   ${c.type} file=${c.fileID}`);
  if (crashClash.length > 30) console.log(`      ... and ${crashClash.length - 30} more`);
  if (soundClash.length) {
    const sp = new Set(soundClash.map(c => [c.firstMod, c.dupMod].sort().join(' <-> ')));
    console.log('\n  Sound/other duplicates (usually NOT fatal, engine tends to last-win):');
    for (const p of sp) console.log(`      ${p}`);
  }
}

// ---- summary ----
console.log('\n================ SUMMARY ================');
const gapP = problems.filter(p => p.kind === 'gap');
const corruptP = problems.filter(p => p.kind === 'corrupt' || p.kind === 'unreadable');
const compP = problems.filter(p => p.kind === 'stream-missing' || p.kind === 'gpu-missing');
const oobP = problems.filter(p => p.kind === 'oob-stream' || p.kind === 'oob-gpu');
console.log(`  numbering gaps     : ${gapP.length}`);
console.log(`  corrupt patches    : ${corruptP.length}`);
console.log(`  companion mismatch : ${compP.length}`);
console.log(`  offset out-of-bnds : ${oobP.length}`);
console.log(`  asset collisions   : ${collisions.length}`);
if (oobP.length) {
  console.log('\n  >>> LIKELY 0x44415441 ("DATA") CAUSE: patch references data beyond its companion file:');
  for (const o of oobP) {
    const owner = (() => { const r = deployedParsed.get(o.arc + '#' + o.num); if (!r) return '?'; const sig = r.assets.map(a => a.fileID + '_' + a.typeID).sort().join('|'); return sigToMod.get(sig) || '???'; })();
    console.log(`      ${o.file}  (${o.kind === 'oob-stream' ? 'stream' : 'gpu'} OOB x${o.count})  -> mod: ${owner}`);
  }
}
if (gapP.length) {
  console.log('\n  >>> MOST LIKELY "mods fall out" CAUSE: numbering gap.');
  for (const g of gapP) console.log(`      archive ${g.arc}: first gap at patch_${g.firstGap} (patches above are ignored by the engine).`);
}
if (corruptP.length) {
  console.log('\n  >>> MOST LIKELY CRASH CAUSE: corrupt/truncated patch file(s):');
  for (const c of corruptP) console.log(`      ${c.file}  (${c.reason || 'unreadable'})`);
}
console.log('\nDone.');
