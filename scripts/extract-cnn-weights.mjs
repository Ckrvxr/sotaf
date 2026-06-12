// Extract ArtCNN C4F16 weights from GLSL and precompute compact rowsum format
// for the unpacked 4-channel texture approach (9 texel reads per pass, not 36).

import { readFileSync, writeFileSync } from 'fs';

const glsl = readFileSync('ArtCNN_C4F16.glsl', 'utf8');
const sections = glsl.split(/\/\/\!DESC ArtCNN C4F16 /).slice(1);
console.log(`Found ${sections.length} pass sections`);

// --- Helpers ---

/** Parse GLSL-column-major M4 string into a 4×4 array of columns (each column = vec4 of [row0..row3]) */
function parseM4(src) {
  const vals = src.split(',').map(v => parseFloat(v.trim()));
  if (vals.length !== 16) throw new Error(`M4 needs 16 values, got ${vals.length}`);
  // GLSL mat4 is column-major: M[col] = column[0..3]
  // Return as array of 4 columns, each an array of 4 rows
  return [
    [vals[0], vals[1], vals[2], vals[3]],   // col 0 = rows 0..3
    [vals[4], vals[5], vals[6], vals[7]],   // col 1
    [vals[8], vals[9], vals[10], vals[11]], // col 2
    [vals[12], vals[13], vals[14], vals[15]],// col 3
  ];
}

/** Parse GLSL V4 string */
function parseV4(src) {
  return src.split(',').map(v => parseFloat(v.trim()));
}

/** Compute rowsum of M4: for each row r, sum of M[col][r] over all cols */
function rowsumM4(m4) {
  // m4[col][row]
  const rs = [];
  for (let row = 0; row < 4; row++) {
    rs.push(m4[0][row] + m4[1][row] + m4[2][row] + m4[3][row]);
  }
  return rs;
}

function parseConvPass(src) {
  // Extract biases per result group
  const biasRe = /V4 (result[0-3])\s*=\s*V4\(([^)]+)\);/g;
  const biases = [];
  let m;
  while ((m = biasRe.exec(src)) !== null) {
    biases[parseInt(m[1].replace('result', ''))] = parseV4(m[2]);
  }

  // Extract weights: resultN += (M4|V4)(vals) * inp_CH_DX_DY
  const weightRe = /(result[0-3])\s*\+=\s*(M4|V4)\(([^)]+)\)\s*\*\s*inp_(\d+)_(\d+)_(\d+)/g;
  const weights = {}; // key: "result_ch_dy_dx"
  while ((m = weightRe.exec(src)) !== null) {
    const key = `${m[1]}_${parseInt(m[4])}_${parseInt(m[6])}_${parseInt(m[5])}`;
    weights[key] = { type: m[2], vals: m[3] };
  }

  return { biases, weights };
}

// --- Build compact weight buffer ---
const flat = [];
const passInfo = [];
const PassDesc = [];

for (let p = 0; p < sections.length; p++) {
  const section = sections[p];
  const name = section.split('\n')[0].trim();
  const isDTS = name.includes('Depth-To-Space');

  console.log(`\nPass ${p}: ${name}${isDTS ? ' (SKIP)' : ''}`);

  const offset = flat.length * 4;
  passInfo.push({ name, offset });

  if (isDTS) {
    PassDesc.push({ type: 'depth-to-space' });
    continue;
  }

  const { biases, weights } = parseConvPass(section);
  const resultCount = biases.length;
  const isPass1 = resultCount === 4 && name === '(Conv2D)'; // V4 weights (not M4)
  const isPass6 = resultCount === 1;

  // --- Determine weight structure ---
  // For pass 0 (V4): 4 results × 9 positions × V4
  // For passes 1-5 (M4): 4 results × 9 positions × 4 channels × rowsum(V4)
  // For pass 6 (M4): 1 result × 9 positions × 4 channels × rowsum(V4)

  // --- Append biases ---
  let totalWeights = 0;
  flat.push(...Array.from({ length: resultCount }, (_, q) => biases[q] || [0,0,0,0]).flat());
  totalWeights += resultCount * 4;

  if (isPass1) {
    // Pass 0: V4 weights, 4 results × 9 positions
    for (let q = 0; q < 4; q++) {
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const key = `result${q}_0_${dy}_${dx}`;
          const w = weights[key];
          if (!w) { throw new Error(`Pass ${p}: missing V4 ${key}`); }
          const vals = parseV4(w.vals);
          flat.push(...vals);
          totalWeights += 4;
        }
      }
    }
  } else if (isPass6) {
    // Pass 6: 1 result, 36 M4 weights, convert to 4 channel-rowsums per position
    for (let q = 0; q < 1; q++) {
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          for (let ch = 0; ch < 4; ch++) {
            const key = `result${q}_${ch}_${dy}_${dx}`;
            const w = weights[key];
            if (!w) { throw new Error(`Pass ${p}: missing M4 ${key}`); }
            const m4 = parseM4(w.vals);
            const rs = rowsumM4(m4);
            flat.push(...rs);
            totalWeights += 4;
          }
        }
      }
    }
  } else {
    // Passes 1-5: 4 results, each with 36 M4 weights → 4 channel-rowsums per position
    for (let q = 0; q < 4; q++) {
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          for (let ch = 0; ch < 4; ch++) {
            const key = `result${q}_${ch}_${dy}_${dx}`;
            const w = weights[key];
            if (!w) { throw new Error(`Pass ${p}: missing M4 ${key}`); }
            const m4 = parseM4(w.vals);
            const rs = rowsumM4(m4);
            flat.push(...rs);
            totalWeights += 4;
          }
        }
      }
    }
  }

  PassDesc.push({
    type: isPass1 ? 'v4' : 'm4_rowsum',
    resultCount,
    totalValues: totalWeights,
    applyReLU: name.includes('ReLU'),
  });

  console.log(`  results=${resultCount}, total=${totalWeights} f32, totalOffset=${flat.length * 4}`);
}

// --- Write binary buffer ---
const buf = new Float32Array(flat);
writeFileSync('scripts/cnn_weights.bin', Buffer.from(buf.buffer));
console.log(`\n=== Summary ===`);
console.log(`Total: ${buf.length} f32 values, ${buf.byteLength} bytes`);

// --- Write TypeScript wrapper with offsets ---
let ts = `// Auto-generated CNN weight buffer (compact rowsum format)
// Generated from ArtCNN_C4F16.glsl
// ${buf.length} f32 values, ${buf.byteLength} bytes

export interface PassInfo {
  type: 'v4' | 'm4_rowsum' | 'depth-to-space';
  offset: number;
  resultCount: number;
  totalValues: number;
  applyReLU: boolean;
}

export const CNN_PASSES: PassInfo[] = [
`;

for (let p = 0; p < PassDesc.length; p++) {
  const pd = PassDesc[p];
  if (pd.type === 'depth-to-space') {
    ts += `  { type: 'depth-to-space', offset: ${passInfo[p].offset}, resultCount: 0, totalValues: 0, applyReLU: false },\n`;
  } else {
    ts += `  { type: '${pd.type}', offset: ${passInfo[p].offset}, resultCount: ${pd.resultCount}, totalValues: ${pd.totalValues}, applyReLU: ${pd.applyReLU} },\n`;
  }
}

ts += `];

export const CNN_WEIGHTS = new Float32Array([\n`;

// Format 8 values per line
for (let i = 0; i < flat.length; i += 8) {
  ts += '  ' + flat.slice(i, i + 8).map(v => {
    let s = v.toFixed(8);
    if (s.length > 12) s = v.toExponential(7);
    return s;
  }).join(', ') + ',\n';
}

ts += `]);\n`;

writeFileSync('src/filters/cnn_weights.ts', ts, 'utf8');
console.log(`Written: src/filters/cnn_weights.ts`);

// --- Print pass table ---
console.log(`\nPass table:`);
for (let p = 0; p < PassDesc.length; p++) {
  const pd = PassDesc[p];
  const pi = passInfo[p];
  if (pd.type === 'depth-to-space') {
    console.log(`  ${p}: Depth-To-Space`);
  } else {
    console.log(`  ${p}: ${pd.type.padEnd(12)} offset=${pi.offset} results=${pd.resultCount} values=${pd.totalValues}${pd.applyReLU ? ' +ReLU' : ''}`);
  }
}
