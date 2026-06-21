# HD2VC — Helldivers 2 mod **version checker & one‑click fixer** for HD2Arsenal

> Every Helldivers 2 patch silently breaks mods. Some refuse to load (`Fatal Error 0x44415441`),
> others load but crash mid‑mission. HD2VC tells you **exactly which mods are outdated and why —
> before you launch the game — and fixes most of them with one click**, right inside the
> [HD2Arsenal](https://www.nexusmods.com/helldivers2/mods/4664) mod manager.

<p align="center">
  <img src="docs/panel_arenal.jpeg" width="880" alt="HD2VC running inside HD2Arsenal: bottom toolbar + result window">
</p>

HD2VC adds a small toolbar to the bottom of HD2Arsenal…

<p align="center">
  <img src="docs/panel_bar.png" width="430" alt="HD2VC bottom toolbar">
</p>

…and a draggable, copyable result window that flags every outdated / conflicting mod:

<p align="center">
  <img src="docs/panel_result.png" width="620" alt="HD2VC result window: outdated mods, fix buttons, sound overrides">
</p>

---

## What it does

HD2 mods are HD2 game‑archive patches. When Arrowhead ships an update, the binary **format version**
of game resources (`unit`, `material`, `particle`...) is bumped. A mod built for the old format is now
incompatible:

| Symptom | Cause | HD2VC |
|---|---|---|
| **`Fatal Error 0x44415441` on launch** | a `unit` or `material` is an older format than the game | ❌ **WILL NOT LOAD** — and a **Fix ▸** button |
| **Crash a few minutes into a mission** | a `particle/fx` is outdated (only checked when the effect spawns) | ❌ **CRASHES IN‑MISSION** — and a **Fix ▸** button |
| **A sound mod went silent** | two mods overwrite the same wwise bank (last‑wins) | 🔇 **SOUND OVERRIDE** — shows which one actually plays |

### Features
- **Reads the live game** on every click — the "current" format version is learned from what your
  installed HD2 actually loads, so it keeps working after future game updates with no edits.
- **Two scopes:** `✓ Check` (enabled/green mods of the deployed profile) and `▦ All folders`
  (your whole library, annotated with `[folder]` and `{profiles}`).
- **One‑click `Fix ▸`** (headless, no Blender): `unit` and `particle` mods are migrated to the current
  format; non‑custom `material`s are grafted from the current game. Auto‑backs up, then auto‑clicks
  Arsenal's **Deploy**.
- **Sound conflict detail:** which mod **plays**, which is **silenced/dropped**, whether the conflict is
  *real* (different audio) or harmless (identical), plus the wwise asset ids.
- **Auto‑check on game update:** if HD2 was patched since last run, the panel checks your mods on start.
- **Draggable, scrollable, copyable** result window. Tool launchers for the standalone modding tools and
  for Blender + HD2SDK.

---

## Install (Windows)

1. Download / clone this repo and put the **`HD2VC` folder inside your HD2Arsenal install folder**
   (next to `HD2Arsenal.exe`). Example: `…\HD2Arsenal\HD2VC\`.
2. Double‑click **`HD2VC\install.bat`**.
   It downloads the standalone fixer tools, injects the panel into Arsenal, and (optionally) sets up the
   Python bits used by the one‑click fixers.
3. Launch HD2Arsenal — the HD2VC buttons appear on the bottom bar.

> **Arsenal's updater wipes the whole install folder.** When HD2Arsenal updates it runs a NSIS
> `RMDir /r` over its entire install directory — this removes the injection **and the `HD2VC` folder
> itself** (along with anything else you put there). You then need to reinstall. Two ways to handle it:

### Option A — manual (simplest)
Just **re‑run `install.bat` after every HD2Arsenal update**. It re‑downloads anything missing and
re‑applies the injection (idempotent, version‑agnostic). If the whole `HD2VC` folder was wiped, clone it
again first.

### Option B — auto, survives updates (recommended)
Set it up once so you never touch it again:

1. Do **Option A** once (so the tools + Python bits are fetched and the panel works).
2. **Move the `HD2VC` folder out** of the Arsenal install dir to a sibling location that the updater
   never touches — e.g. `…\Games\HD2VC-src\`.
3. From that moved folder, run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File setup_autoreinject.ps1
   ```
   This registers a Scheduled Task (`HD2VC-AutoReinject`, at‑logon + hourly) that mirrors the master copy
   back into the install dir and re‑applies the injection **whenever it detects the injection is missing**
   — i.e. automatically after each Arsenal update. The check is cheap; the heavy work only runs post‑update.

The master copy lives outside the install dir, so the updater's `RMDir /r` can't reach it; the working copy
and injection are rebuilt by the task. To remove auto‑mode: `Unregister-ScheduledTask HD2VC-AutoReinject`.

> **Known gap:** if Arsenal auto‑updates *and* relaunches within the ≤1 h window before the next task tick,
> that one session won't have the panel until the task next runs (then relaunch Arsenal once). Logs:
> `HD2VC-src\state\reinject.log`.

**Requirements**
- HD2Arsenal (any version) and Helldivers 2 installed.
- No Node.js needed — the installer uses Arsenal's own bundled runtime.
- The **one‑click Fix** buttons need **Python 3 + `lz4`** (`pip install lz4`). Everything else (checks,
  tool launchers) works without Python.
- The **`🧩 SDK`** button needs **Blender 4.0–4.3** + the HD2SDK addon — only for rebuilding custom
  meshes/materials that can't be migrated automatically.

**Uninstall / rollback:** delete `…\HD2Arsenal\resources\app`, rename `app.asar.bak` back to `app.asar`.

---

## Credits

HD2VC stands on the shoulders of the Helldivers 2 modding community:
- **[RaidingForPants/hd2-repatcher](https://github.com/RaidingForPants/hd2-repatcher)** — unit format
  migration + the bundle (`slim`) reader.
- **[RaidingForPants/hd2-particle-modder](https://github.com/RaidingForPants/hd2-particle-modder)** — the
  particle parser/migrator. HD2VC builds a trimmed, GUI‑free `particle_core.py` from its data classes.
- **[RaidingForPants/hd2-audio-modder](https://github.com/RaidingForPants/hd2-audio-modder)** — wwise
  audio editor (launched for sound‑mod merging).
- **[Boxofbiscuits97/HD2SDK-CommunityEdition](https://github.com/Boxofbiscuits97/HD2SDK-CommunityEdition)**
  — Blender SDK for mesh/material authoring.
- **[HD2Arsenal by Orbit Studios](https://www.nexusmods.com/helldivers2/mods/4664)** — the mod manager
  HD2VC plugs into.

**None of the upstream code is redistributed in this repo.** Those projects carry no license, so
`install.bat` **downloads** them from their authors' GitHub at install time onto your machine:
the prebuilt `.exe` tools from the releases, and the migrator Python sources (`slim.py`,
`update_unit_mods.py`, `particle_modder.py` → built into `particle_core.py`) pinned to known tags.
This repo contains only HD2VC's own code. If any author prefers a different arrangement, open an issue.

---
---

# Technical reference

Everything below is how it actually works — formats reverse‑engineered, detection logic, the fixers, and
what gets injected. Read this if you want to audit, extend, or port it.

## 1. HD2 patch archive format
A deployed mod is `<archive_id>.patch_N` (+ optional `.stream` / `.gpu_resources` companions). The main
file (magic `0xF0000011`):

```
0x00  u32 magic (0xF0000011)
0x04  u32 numTypes
0x08  u32 numAssets
0x0C  u32 (unknown)
0x10  56‑byte header blob
0x48  type table : 32 bytes * numTypes   (u64 typeID, u64 count, ...)
      asset table: 80 bytes * numAssets:
        u64 fileID(name hash), u64 typeID, u64 dataOffset, u64 streamOffset, u64 gpuOffset,
        u64 x2 unknown, u32 dataSize, u32 streamSize, u32 gpuSize, u32 x2, u32 entryIndex
      data section (payloads; offsets are file‑relative)
```
Base game archives live inside `bundles.*.nxa` (lz4‑compressed, read via upstream `slim.py`, fetched by
the installer). The
asar of HD2Arsenal itself is parsed with the **correct data base offset `8 + readUInt32LE(4)`** (a common
off‑by‑one corrupts every binary file).

## 2. Resource format‑version fields (the core discovery)
Each moddable resource carries a little‑endian `u32` version in its payload. Migrating a mod = bringing
these to the values the current game uses (learned live from deployed/working resources):

| type | typeID | version offset | break class |
|---|---|---|---|
| `unit` | `0xE0A48D0BE9A7453F` | payload **+0x2C** | **load** (`0x44415441`) |
| `material` | `0xEAC0B497876ADEDF` | payload **+0x00** | **load** |
| `particle/fx` | `0xA8193123526FAD64` | payload **+0x00** | **runtime** (in‑mission) |
| `wwise_bank` | `0x535A7BD3E650D799` | — | **sound** (last‑wins) |
| `wwise_event` | `0xAF32095C82F2B070` | — | **sound** |

`texture` (`0xCD4238C6A0C69E32`) has no simple version field; `bones` (`0x18DEAD01056B72E9`) first u32 is
a count, not a version — both are intentionally excluded to avoid false positives.

**Why a byte‑flip doesn't work:** the struct *layout* changed (e.g. the unit header grew `0xA0 → 0x110`
and gained hash fields). The repatcher bumps `item_format` enums by +4 and grafts the current LOD group
from the live game; the particle migrator inserts the new fields the format added. Both keep the mod's
real content (mesh / particle data).

## 3. Detection (`inject/versionChecker.js`)
Runs in Arsenal's main process. For the chosen scope it parses every mod's patches, reads the version of
each `unit/material/particle`, compares against the **floor of versions seen in the currently‑deployed
(working) data** (falls back to a bundle reference `current_versions.json`). Classifies each mod into
**load‑break / runtime‑break / sound‑override**. Sound winners are computed from the *deployed* profile
(enabled + deploy order + the `setTopPriority` setting), and a content fingerprint marks whether a sound
collision is a *real* conflict (different bank bytes) or harmless (identical).

## 4. Fixers (headless, no Blender)
- **unit** → `repatcher/repatch_driver.py` (loads the unmodified upstream `update_unit_mods.py`, strips its
  tkinter dialog loop, runs the migration).
- **particle** → `inject/particle_migrate.py` (parses with `particle_core.py`, re‑serialises to the current
  version, rebuilds the patch TOC preserving layout & padding).
- **material** → `repatcher/material_migrate.py` (if the material's fileID exists in the current game it is
  **non‑custom** and gets grafted to the current version; **custom** materials are skipped — those need the
  Blender SDK).
- Each fix **backs up** the mod's patch files first (`state/fix_backup/`, keeps the 2 newest per mod), then
  the panel clicks Arsenal's real **`#deploy-button`** so it's truly one click.

## 5. Arsenal integration (`inject/`)
Arsenal is an Electron app; its source is packed (and obfuscated) in `resources/app.asar`. `install.bat`
runs `apply_integration.js` (via Arsenal's own Electron‑as‑Node, `ELECTRON_RUN_AS_NODE=1`,
`ELECTRON_NO_ASAR=1`):
1. extracts `app.asar` → `resources/app/` and merges `app.asar.unpacked` natives,
2. drops `versionChecker.js` (+ `current_versions.json`) into `main/modules/`,
3. **appends** an IPC block to `ipcHandlers.js` (`hd2vc:check / launch / fix / gamestate`) and a
   `contextBridge` block to `preload.js` (never edits the obfuscated code, only appends — idempotent,
   re‑appliable),
4. adds `renderer/_versionPanel.js` (the UI) via a `<script>` in `main.structure.html`,
5. renames `app.asar` → `app.asar.bak` so Electron loads the folder.

All HD2VC code, tools and state live under the single `HD2VC/` folder so the Arsenal install stays clean.
Paths are resolved relative to `HD2VC/`, so it works on any install location / drive.

**Auto‑reinject (`reinject.ps1` + `setup_autoreinject.ps1`).** Because Arsenal's NSIS updater does
`RMDir /r` over the whole install dir (verified by RE'ing the uninstaller — it emits the `Remove folder` /
`Delete file` NSIS strings with no selective sub‑path operands, i.e. electron‑builder's default
`RMDir /r $INSTDIR`), nothing left in the install folder survives an update. Option B keeps the **master
copy outside** the install dir and a Scheduled Task runs `reinject.ps1`, which: locates the Arsenal root
(registry `Uninstall` entry → `InstallLocation`/`DisplayIcon`, falling back to a sibling probe), `robocopy
/MIR`s the master into `<root>\HD2VC`, then runs `apply_integration.js` via Arsenal's Electron. It only acts
when the injection is actually missing (`resources\app.asar.bak` + `resources\app`) and skips while Arsenal
is running (the asar is locked), so the hourly check is near‑free until an update removes the injection.

## 6. Standalone diagnostics (`diag/`)
`hd2_mod_diagnose.js` — full read‑only audit of the deployed `data` dir (numbering gaps, corrupt/truncated
patches, stream/gpu out‑of‑bounds & tiling, asset collisions, a load‑order merge simulation, and the
version classes). `hd2_toggle_mod.js` — safely disable/restore a deployed mod with gap‑free renumbering.
Run with system Node from anywhere.

> Modding HD2 is unofficial and entirely at your own risk. HD2VC only touches local mod files and your
> local HD2Arsenal copy, always backing up before it changes anything.
