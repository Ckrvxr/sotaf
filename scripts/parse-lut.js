const fs = require('fs');
const path = require('path');

const hookFile = process.argv[2] || 'ravu-zoom-ar-r3-yuv.hook';
const outDir = process.argv[3] || 'dist';

const content = fs.readFileSync(hookFile, 'utf8');
const lines = content.split('\n');

let current = null;
let hexData = '';

for (const line of lines) {
  const texMatch = line.match(/^\/\/!TEXTURE\s+(\S+)/);
  const sizeMatch = line.match(/^\/\/!SIZE\s+(\d+)\s+(\d+)/);
  const formatMatch = line.match(/^\/\/!FORMAT\s+(\S+)/);

  if (texMatch) {
    if (current && hexData) {
      writeLut(current, hexData, outDir);
    }
    current = { name: texMatch[1], width: 0, height: 0, format: '' };
    hexData = '';
  } else if (sizeMatch && current) {
    current.width = parseInt(sizeMatch[1]);
    current.height = parseInt(sizeMatch[2]);
  } else if (formatMatch && current) {
    current.format = formatMatch[1];
  } else if (current && line && !line.startsWith('//') && line.trim()) {
    hexData += line.trim();
  }
}

if (current && hexData) {
  writeLut(current, hexData, outDir);
}

function writeLut(tex, hex, dir) {
  const byteCount = hex.length / 2;
  const buf = Buffer.alloc(byteCount);
  for (let i = 0; i < byteCount; i++) {
    buf[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  const filename = `${tex.name}.bin`;
  const outPath = path.join(dir, filename);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(outPath, buf);
  const w = tex.width;
  const h = tex.height;
  const expected = w * h * 8; // rgba16f = 8 bytes/pixel
  console.log(`Wrote ${filename}: ${w}x${h}, ${buf.length} bytes (expected ${expected})`);
}
