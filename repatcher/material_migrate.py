#!/usr/bin/env python
"""Headless material fixer for HD2 mods (no Blender).
For each outdated `material` resource in a mod, if the SAME fileID exists in the current game
(i.e. NON-custom / a vanilla material the mod references), graft the current game version in
(current format) and rebuild the .patch TOC. CUSTOM materials (fileID not in game) are SKIPPED
(they need the SDK). Grafting reverts the material to the current game version — correct for
dependency materials; a material-edit mod would lose its tweak (reported).

Usage: python material_migrate.py <game_data_dir> <mod_folder> [--dry]
"""
import os, struct, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'upstream'))
import slim

MAT = 0xeac0b497876adedf
VOFF = 0  # material version u32 at payload offset 0

_gamemap = None
def game_material_map(game_data):
    global _gamemap
    if _gamemap is not None:
        return _gamemap
    _gamemap = {}
    bdb = open(os.path.join(game_data, "bundle_database.data"), 'rb').read()
    npk = int.from_bytes(bdb[4:8], "little")
    names = [bdb[0x10 + 0x33 * i:0x10 + 0x33 * i + 0x33].decode(errors="ignore").split("\x17")[0] for i in range(npk)]
    for nm in names:
        try:
            toc = slim.get_package_toc(nm)
        except Exception:
            continue
        if not toc or len(toc) < 12:
            continue
        magic, nt, nf, unk = struct.unpack_from("<IIII", toc, 0)
        base = 72 + 32 * nt
        for n in range(nf):
            o = base + n * 80
            if o + 80 > len(toc):
                break
            fid, tid, doff, soff, goff, u1, u2, dsz, ssz, gsz, u3, u4, ei = struct.unpack_from("<QQQQQQQIIIIII", toc, o)
            if tid == MAT and dsz > 0:
                _gamemap[fid] = (nm, doff, dsz)
    return _gamemap


def fix_patch(path, game_data, dry=False):
    b = open(path, 'rb').read()
    if len(b) < 16:
        return (0, 0)
    nt = struct.unpack_from('<I', b, 4)[0]
    na = struct.unpack_from('<I', b, 8)[0]
    if nt > 0x2710 or na > 0x186a0:
        return (0, 0)
    at = 0x48 + 0x20 * nt
    data_start = at + 0x50 * na
    if data_start > len(b):
        return (0, 0)
    assets = []
    for i in range(na):
        hp = at + i * 0x50
        tid = struct.unpack_from('<Q', b, hp + 8)[0]
        fid = struct.unpack_from('<Q', b, hp)[0]
        doff = struct.unpack_from('<Q', b, hp + 16)[0]
        dsize = struct.unpack_from('<I', b, hp + 56)[0]
        assets.append({'i': i, 'hp': hp, 'tid': tid, 'fid': fid, 'doff': doff, 'dsize': dsize})

    gmap = game_material_map(game_data)
    grafted = {}
    fixed = 0
    custom = 0
    for a in assets:
        if a['tid'] == MAT and a['dsize'] > 0:
            modver = struct.unpack_from('<I', b, a['doff'] + VOFF)[0]
            if a['fid'] in gmap:
                pk, go, gs = gmap[a['fid']]
                gbytes = bytes(slim.get_resource_from_package(pk, go, gs))
                gver = struct.unpack_from('<I', gbytes, VOFF)[0] if len(gbytes) >= 4 else 0
                if modver < gver:
                    grafted[a['i']] = gbytes
                    fixed += 1
            else:
                if modver < 0x11f:  # heuristic current; custom & old
                    custom += 1
    if fixed == 0:
        return (0, custom)
    if dry:
        return (fixed, custom)

    withdata = sorted([a for a in assets if a['dsize'] > 0], key=lambda a: a['doff'])
    out = bytearray(b[:data_start])
    cursor = data_start
    pos = data_start
    newoff = {}
    for a in withdata:
        gap = b[pos:a['doff']]
        out += gap; cursor += len(gap)
        newoff[a['i']] = cursor
        region = grafted.get(a['i'], b[a['doff']:a['doff'] + a['dsize']])
        out += region; cursor += len(region)
        pos = a['doff'] + a['dsize']
    out += b[pos:]
    for a in withdata:
        struct.pack_into('<Q', out, a['hp'] + 16, newoff[a['i']])
        if a['i'] in grafted:
            struct.pack_into('<I', out, a['hp'] + 56, len(grafted[a['i']]))
    open(path, 'wb').write(out)
    return (fixed, custom)


def iter_patches(folder):
    for root, _, files in os.walk(folder):
        for f in files:
            if '.patch_' in f and '.' not in f.split('.patch_')[1]:
                yield os.path.join(root, f)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    dry = '--dry' in sys.argv
    if len(args) < 2:
        print('usage: python material_migrate.py <game_data_dir> <mod_folder> [--dry]'); sys.exit(1)
    game_data, target = args[0], args[1]
    slim.slim_init(game_data)
    files = [target] if os.path.isfile(target) else list(iter_patches(target))
    tot_fixed = tot_custom = 0
    for pf in files:
        try:
            fx, cu = fix_patch(pf, game_data, dry=dry)
            tot_fixed += fx; tot_custom += cu
            if fx or cu:
                print(('[dry] ' if dry else '') + 'grafted %d, custom-skipped %d in %s' % (fx, cu, os.path.basename(pf)))
        except Exception as e:
            print('ERROR ' + pf + ' -> ' + repr(e))
    print(('[dry] ' if dry else '') + 'total materials grafted: %d  (custom skipped, need SDK: %d)' % (tot_fixed, tot_custom))
