#!/usr/bin/env python
"""Headless particle migrator for HD2 mods (no Blender / no Qt / no scipy).
Migrates outdated particle/fx resources (0x6D..0x72) to the current game format (0x73) using the
ORIGINAL hd2-particle-modder parser (particle_core), then rebuilds the .patch TOC (data offsets +
sizes) preserving layout. Usage:
    python particle_migrate.py <mod_folder_or_patch_file> [--dry]
"""
import os, sys, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import particle_core as P

PART = 0xa8193123526fad64  # particle/fx typeID
CUR = P.CURRENT_PARTICLE_EFFECT_VERSION  # 0x73


def migrate_blob(data):
    """Return (migrated_bytes, changed). Uses the original tested parser; never alters content
    beyond the documented version up-migration."""
    pe = P.ParticleEffect()
    pe.from_memory_stream(P.MemoryStream(bytearray(data)))
    if pe.version == CUR:
        return data, False
    ms = P.MemoryStream(bytearray(data))
    pe.write_to_memory_stream(ms)
    out = bytes(ms.data)
    # sanity: must re-parse as current version
    chk = P.ParticleEffect()
    chk.from_memory_stream(P.MemoryStream(bytearray(out)))
    if chk.version != CUR or struct.unpack_from('<I', out, 0)[0] != CUR:
        raise RuntimeError('migration did not reach 0x%x' % CUR)
    return out, True


def migrate_patch_file(path, dry=False):
    b = open(path, 'rb').read()
    if len(b) < 16:
        return 0
    nt = struct.unpack_from('<I', b, 4)[0]
    na = struct.unpack_from('<I', b, 8)[0]
    if nt > 0x2710 or na > 0x186a0:
        return 0
    at_start = 0x48 + 0x20 * nt           # asset header table
    data_start = at_start + 0x50 * na     # data section
    if data_start > len(b):
        return 0
    assets = []
    for i in range(na):
        hp = at_start + i * 0x50
        tid = struct.unpack_from('<Q', b, hp + 8)[0]
        doff = struct.unpack_from('<Q', b, hp + 16)[0]
        dsize = struct.unpack_from('<I', b, hp + 56)[0]
        assets.append({'i': i, 'hp': hp, 'tid': tid, 'doff': doff, 'dsize': dsize})

    migrated = {}
    changed = 0
    for a in assets:
        if a['tid'] == PART and a['dsize'] > 0:
            mig, ch = migrate_blob(b[a['doff']:a['doff'] + a['dsize']])
            if ch:
                migrated[a['i']] = mig
                changed += 1
    if changed == 0:
        return 0
    if dry:
        return changed

    # rebuild data section in offset order, preserving inter-asset padding, substituting migrated
    withdata = sorted([a for a in assets if a['dsize'] > 0], key=lambda a: a['doff'])
    out = bytearray(b[:data_start])
    cursor = data_start
    pos_orig = data_start
    new_off = {}
    for a in withdata:
        gap = b[pos_orig:a['doff']]            # alignment/padding before this asset
        out += gap; cursor += len(gap)
        new_off[a['i']] = cursor
        region = migrated.get(a['i'], b[a['doff']:a['doff'] + a['dsize']])
        out += region; cursor += len(region)
        pos_orig = a['doff'] + a['dsize']
    out += b[pos_orig:]                          # trailing bytes after last data

    # patch headers: new dataOffset for every relocated asset; new dataSize for migrated ones
    for a in withdata:
        struct.pack_into('<Q', out, a['hp'] + 16, new_off[a['i']])
        if a['i'] in migrated:
            struct.pack_into('<I', out, a['hp'] + 56, len(migrated[a['i']]))

    open(path, 'wb').write(out)
    return changed


def iter_patches(folder):
    for root, _, files in os.walk(folder):
        for f in files:
            # main patch file only (no .stream/.gpu_resources)
            if '.patch_' in f and '.' not in f.split('.patch_')[1]:
                yield os.path.join(root, f)


def migrate_path(target, dry=False):
    total = 0
    if os.path.isfile(target):
        files = [target]
    else:
        files = list(iter_patches(target))
    for pf in files:
        try:
            n = migrate_patch_file(pf, dry=dry)
            if n:
                total += n
                print(('[dry] would migrate ' if dry else 'migrated ') + str(n) + ' particle(s) in ' + os.path.relpath(pf, target if os.path.isdir(target) else os.path.dirname(target)))
        except Exception as e:
            print('ERROR ' + pf + ' -> ' + repr(e))
    print(('[dry] ' if dry else '') + 'total particles migrated: ' + str(total))
    return total


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    dry = '--dry' in sys.argv
    if not args:
        print('usage: python particle_migrate.py <mod_folder_or_patch> [--dry]'); sys.exit(1)
    migrate_path(args[0], dry=dry)
