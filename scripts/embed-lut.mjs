import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '..', 'src', 'filters');
const lutsDir = path.resolve(__dirname, '..', 'luts');

function f32ToF16(f32) {
  const buf = new ArrayBuffer(4);
  const view = new DataView(buf);
  view.setFloat32(0, f32, true);
  const bits = view.getUint32(0, true);
  const sign = (bits >> 16) & 0x8000;
  let exp = ((bits >> 23) & 0xff) - 127 + 15;
  let mant = (bits >> 13) & 0x3ff;
  if (exp <= 0) {
    mant = (mant | 0x400) >> (1 - exp);
    exp = 0;
  } else if (exp >= 31) {
    if ((bits & 0x7fffffff) === 0x7f800000) { exp = 31; mant = 0; }
    else { exp = 31; mant = 0x200; }
  }
  return sign | (exp << 10) | mant;
}

function toTs(name) {
  const buf = fs.readFileSync(path.join(lutsDir, name + '.bin'));
  const f32 = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const f16 = new Uint16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    f16[i] = f32ToF16(f32[i]);
  }
  const f16Bytes = new Uint8Array(f16.buffer);
  const b64 = Buffer.from(f16Bytes).toString('base64');
  const chunks = [];
  for (let i = 0; i < b64.length; i += 32768) {
    chunks.push(JSON.stringify(b64.slice(i, i + 32768)));
  }
  const code = `export const LUT_B64 = ${chunks.join(' +\n  ')};
export const LUT = Uint8Array.from(atob(LUT_B64), c => c.charCodeAt(0));\n`;
  fs.writeFileSync(path.join(srcDir, name + '.ts'), code);
  const oldKiB = buf.length / 1024;
  const newKiB = f16Bytes.length / 1024;
  console.log(`Generated ${name}.ts (${oldKiB.toFixed(0)} KiB f32 → ${newKiB.toFixed(0)} KiB f16)`);
}

toTs('ravu_zoom_lut3');
toTs('ravu_zoom_lut3_ar');
