// Full extractor: <ArsenalRoot>\resources\app.asar -> resources\app\  (every packed file).
// Root-relative: works from any HD2Arsenal install. Skips `unpacked` entries (merged separately).
process.noAsar = true; // when run via Electron-as-node, treat app.asar as a plain file (no asar hook)
const fs = require('fs'), path = require('path');
const RES = process.argv[2] || path.resolve(__dirname, '..', '..', 'resources');
const ASAR = path.join(RES, 'app.asar');
const OUT = path.join(RES, 'app');

const fd = fs.openSync(ASAR, 'r');
const head = Buffer.alloc(16); fs.readSync(fd, head, 0, 16, 0);
const headerSize = head.readUInt32LE(12);
const jb = Buffer.alloc(headerSize); fs.readSync(fd, jb, 0, headerSize, 16);
const header = JSON.parse(jb.toString('utf8'));
const base = 8 + head.readUInt32LE(4); // correct asar data base offset (8 + header pickle size)

let count = 0, bytes = 0;
function walk(node, prefix) {
  for (const name in node.files) {
    const f = node.files[name];
    const rel = prefix + '/' + name;
    if (f.files) { walk(f, rel); continue; }
    if (f.unpacked) continue; // lives in app.asar.unpacked, merged separately
    const dest = OUT + rel;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (f.size === 0) { fs.writeFileSync(dest, Buffer.alloc(0)); count++; continue; }
    const off = parseInt(f.offset, 10);
    const buf = Buffer.alloc(f.size);
    fs.readSync(fd, buf, 0, f.size, base + off);
    fs.writeFileSync(dest, buf);
    count++; bytes += f.size;
    if (count % 3000 === 0) console.log('  extracted', count, 'files...');
  }
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
walk(header, '');
console.log('extracted', count, 'files,', (bytes / 1048576).toFixed(0), 'MB to', OUT);
