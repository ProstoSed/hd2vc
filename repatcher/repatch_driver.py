#!/usr/bin/env python
"""Headless driver for RaidingForPants/hd2-repatcher (unit format migration), no GUI.

Loads upstream/update_unit_mods.py SOURCE, strips the interactive tkinter loop at the
bottom (works with the unmodified upstream file, any version), and runs the migration
functions directly.

Usage: python repatch_driver.py <game_data_dir> <mod_folder_to_repatch>
"""
import os, sys, time, types

HERE = os.path.dirname(os.path.abspath(__file__))
UPSTREAM = os.path.join(HERE, 'upstream')
sys.path.insert(0, UPSTREAM)

game_data = sys.argv[1]
mod_dir = sys.argv[2]

# load upstream source and cut the top-level interactive loop (GUI file dialogs)
src_path = os.path.join(UPSTREAM, 'update_unit_mods.py')
src = open(src_path, encoding='utf-8-sig').read()
for marker in ('\nwhile True:', '\ndef _gui_main'):
    cut = src.find(marker)
    if cut > 0:
        src = src[:cut]
        break

uum = types.ModuleType('update_unit_mods')
uum.__file__ = src_path
exec(compile(src, src_path, 'exec'), uum.__dict__)

import slim

print("game data:", game_data)
print("mod dir   :", mod_dir)

t0 = time.time()
uum.game_resource_path = game_data
slim.slim_init(game_data)
print("slim version (bundles.nxa):", slim.is_slim_version())
print("loading game unit resource map (scans bundles)...", flush=True)
uum.load_game_resources()
print("  mapped %d game unit ids in %.1fs" % (len(uum.game_resource_mapping), time.time() - t0), flush=True)

patches = []
for root, dirs, files in os.walk(mod_dir):
    for f in files:
        if "patch" in os.path.splitext(f)[1]:
            patches.append(os.path.join(root, f))
print("patch files to update: %d" % len(patches), flush=True)

ok = 0
for p in patches:
    try:
        uum.update_patch_file(p)
        ok += 1
    except Exception as e:
        print("  ERROR on", os.path.basename(p), "->", repr(e))
print("done: updated %d/%d patch files in %.1fs" % (ok, len(patches), time.time() - t0))
