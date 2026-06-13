#!/usr/bin/env python
"""Fetch the upstream community tool SOURCES at install time (not redistributed in this repo,
since those repos carry no license). Downloads:
  - RaidingForPants/hd2-repatcher  : slim.py, update_unit_mods.py   -> ../repatcher/upstream/
  - RaidingForPants/hd2-particle-modder : particle_modder.py -> built into particle_core.py (Qt/scipy
    stripped, scipy Rotation stubbed) for the headless particle migrator.

These are only needed by the one-click Fix buttons. Run by install.bat when Python is available.
"""
import os, sys, re, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))                 # HD2VC/inject
UP = os.path.normpath(os.path.join(HERE, '..', 'repatcher', 'upstream'))
os.makedirs(UP, exist_ok=True)

REPATCHER_TAG = 'v0.2.5'
PARTICLE_TAG = 'v2.0.10'
RAW = 'https://raw.githubusercontent.com/RaidingForPants/'

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'HD2VC-installer'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode('utf-8', 'replace')

def main():
    # 1. repatcher sources (used verbatim by repatch_driver.py / material_migrate.py via slim)
    for name in ('slim.py', 'update_unit_mods.py'):
        try:
            txt = get(RAW + 'hd2-repatcher/' + REPATCHER_TAG + '/' + name)
            open(os.path.join(UP, name), 'w', encoding='utf-8').write(txt)
            print('  fetched repatcher/' + name)
        except Exception as e:
            print('  [!] failed ' + name + ': ' + repr(e))

    # 2. particle parser -> trimmed headless core (data classes only, no Qt/matplotlib/scipy)
    try:
        src = get(RAW + 'hd2-particle-modder/' + PARTICLE_TAG + '/particle_modder.py')
        lines = src.split('\n')
        # slice from the first data class up to (but excluding) the first Qt GUI widget class
        def line_index(pred, default):
            for i, ln in enumerate(lines):
                if pred(ln):
                    return i
            return default
        start = line_index(lambda l: l.startswith('class EmitterPosition'), 0)
        # back up to include the module constants just above the first class
        const = line_index(lambda l: l.startswith('CURRENT_PARTICLE_EFFECT_VERSION'), start)
        start = min(start, max(0, const - 1))
        end = line_index(lambda l: l.startswith('class ') and 'View' in l and 'QWidget' in l, len(lines))
        if end <= start:
            end = line_index(lambda l: l.strip().startswith('class EmitterView'), len(lines))
        body = '\n'.join(lines[start:end])
        # drop the QMessageBox error block (keep the `raise ParticleParseException()` that follows)
        body = re.sub(r'\s*error_message_box = QMessageBox\(\).*?error_message_box\.exec\(\)', '', body, flags=re.S)
        header = (
            'import struct\nimport math\n\n'
            '# scipy.spatial.transform.Rotation stand-in: echoes the matrix rows verbatim so a\n'
            '# parse->write round-trip reproduces rotation bytes exactly (no float drift). Migration\n'
            '# never alters rotations.\n'
            'class Rotation:\n'
            '    def __init__(self, rows):\n'
            '        self._rows = [list(rows[0]), list(rows[1]), list(rows[2])]\n'
            '    @classmethod\n'
            '    def from_matrix(cls, m):\n'
            '        return cls(m)\n'
            '    def as_matrix(self):\n'
            '        return self._rows\n'
            '    def as_quat(self):\n'
            '        return [0.0, 0.0, 0.0, 1.0]\n\n'
        )
        out = os.path.join(HERE, 'particle_core.py')
        open(out, 'w', encoding='utf-8').write(header + body)
        # sanity: must import and expose the classes
        sys.path.insert(0, HERE)
        import importlib
        pc = importlib.import_module('particle_core')
        assert hasattr(pc, 'ParticleEffect') and hasattr(pc, 'MemoryStream'), 'particle_core build incomplete'
        print('  built particle_core.py (ParticleEffect, MemoryStream OK)')
    except Exception as e:
        print('  [!] failed building particle_core.py: ' + repr(e))

if __name__ == '__main__':
    main()
    print('upstream fetch done.')
