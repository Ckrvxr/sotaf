import { FilterRegistry } from '../core/types';
import { CNN_WEIGHTS, CNN_PASSES } from './cnn_weights';

function loadTexFn(): string {
  return `
fn loadTex(tex: texture_2d<f32>, x: i32, y: i32, size: vec2u) -> vec4f {
  let cx = clamp(x, 0, i32(size.x) - 1);
  let cy = clamp(y, 0, i32(size.y) - 1);
  return textureLoad(tex, vec2i(cx, cy), 0);
}
fn readV4(off: u32) -> vec4f {
  return vec4f(w[off], w[off+1], w[off+2], w[off+3]);
}
`;
}

function makePass0WGSL(info: typeof CNN_PASSES[0]): string {
  return `
struct Uniforms { outputSize: vec2f, pad: vec2f }
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var src0: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(1) @binding(0) var<storage, read> w: array<f32>;
${loadTexFn()}
fn toLuma(c: vec4f) -> f32 { return dot(c.rgb, vec3f(0.2126, 0.7152, 0.0722)); }
@fragment
fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let px = i32(pos.x), py = i32(pos.y);
  let os = vec2u(u.outputSize);
  let q = (py & 1) * 2 + (px & 1);
  var r = readV4(${info.offset}u + u32(q) * 4u);
  let wOff = ${info.offset}u + 16u + u32(q) * 36u;
  let sx = px / 2 - 1, sy = py / 2 - 1;
  r += readV4(wOff + 0u)  * toLuma(loadTex(src0, sx+0, sy+0, os));
  r += readV4(wOff + 4u)  * toLuma(loadTex(src0, sx+1, sy+0, os));
  r += readV4(wOff + 8u)  * toLuma(loadTex(src0, sx+2, sy+0, os));
  r += readV4(wOff + 12u) * toLuma(loadTex(src0, sx+0, sy+1, os));
  r += readV4(wOff + 16u) * toLuma(loadTex(src0, sx+1, sy+1, os));
  r += readV4(wOff + 20u) * toLuma(loadTex(src0, sx+2, sy+1, os));
  r += readV4(wOff + 24u) * toLuma(loadTex(src0, sx+0, sy+2, os));
  r += readV4(wOff + 28u) * toLuma(loadTex(src0, sx+1, sy+2, os));
  r += readV4(wOff + 32u) * toLuma(loadTex(src0, sx+2, sy+2, os));
  return r;
}`;
}

function makeMidPassWGSL(info: typeof CNN_PASSES[0], passIndex: number): string {
  const isPass6 = passIndex === 6;
  const hasRelu = info.applyReLU;
  const srcCount = isPass6 ? 2 : 1;
  const headerSrcs = srcCount === 2
    ? `@group(0) @binding(1) var src0: texture_2d<f32>;\n@group(0) @binding(2) var src1: texture_2d<f32>;\n@group(0) @binding(3) var smp: sampler;`
    : `@group(0) @binding(1) var src0: texture_2d<f32>;\n@group(0) @binding(2) var smp: sampler;`;

  const body = isPass6
    ? `  var r = readV4(${info.offset}u);\n  let wOff = ${info.offset}u + 4u;\n  for (var dy=0;dy<3;dy++){for(var dx=0;dx<3;dx++){let sx=px-1+dx,sy=py-1+dy;let v=(loadTex(src0,sx,sy,os)+loadTex(src1,sx,sy,os))*0.5;let b=wOff+u32((dy*3+dx)*4)*4u;r+=v.x*readV4(b)+v.y*readV4(b+4u)+v.z*readV4(b+8u)+v.w*readV4(b+12u);}}`
    : `  let q=(py&1)*2+(px&1);\n  var r=readV4(${info.offset}u+u32(q)*4u);\n  let wOff=${info.offset}u+16u+u32(q)*144u;\n  for(var dy=0;dy<3;dy++){for(var dx=0;dx<3;dx++){let sx=px-1+dx,sy=py-1+dy;let v=loadTex(src0,sx,sy,os);let b=wOff+u32((dy*3+dx)*4)*4u;r+=v.x*readV4(b)+v.y*readV4(b+4u)+v.z*readV4(b+8u)+v.w*readV4(b+12u);}}`;

  const relu = hasRelu ? `return max(r,vec4f(0.0));` : `return r;`;

  return `
struct Uniforms{outputSize:vec2f,pad:vec2f}
@group(0)@binding(0)var<uniform>u:Uniforms;
${headerSrcs}
@group(1)@binding(0)var<storage,read>w:array<f32>;
${loadTexFn()}
@fragment
fn fs_main(@builtin(position)pos:vec4f)->@location(0)vec4f{
  let px=i32(pos.x),py=i32(pos.y);let os=vec2u(u.outputSize);
${body}
  ${relu}
}`;
}

function makeDTSWGSL(): string {
  return `//DTS
struct Uniforms{outputSize:vec2f,pad:vec2f}
@group(0)@binding(0)var<uniform>u:Uniforms;
@group(0)@binding(1)var src0:texture_2d<f32>;
@group(0)@binding(2)var smp:sampler;
fn loadTex(tex:texture_2d<f32>,x:i32,y:i32,size:vec2u)->vec4f{
  let cx=clamp(x,0,i32(size.x)-1);let cy=clamp(y,0,i32(size.y)-1);
  return textureLoad(tex,vec2i(cx,cy),0);
}
@fragment
fn fs_main(@builtin(position)pos:vec4f)->@location(0)vec4f{
  let px=i32(pos.x),py=i32(pos.y);let os=vec2u(u.outputSize/2.0);
  let t=loadTex(src0,px/2,py/2,os);let q=(py&1)*2+(px&1);let l=t[q];
  return vec4f(l,l,l,1.0);
}`;
}

const passFragments = CNN_PASSES.map((info, i) => {
  if (info.type === 'depth-to-space') return makeDTSWGSL();
  if (i === 0) return makePass0WGSL(info);
  return makeMidPassWGSL(info, i);
});

const passList = CNN_PASSES.map((info, i) => {
  let sources: number[];
  if (info.type === 'depth-to-space') {
    sources = [6]; // read from pass 6 output
  } else if (i === 6) {
    sources = [0, 5]; // skip connection: conv2d + conv2d_5
  } else if (i === 0) {
    sources = [-1]; // video
  } else {
    sources = [i - 1];
  }
  return { sources, fragment: passFragments[i] };
});

async function loadResources(device: GPUDevice, _baseUrl: string): Promise<GPUBindGroupEntry[]> {
  const buf = device.createBuffer({
    size: CNN_WEIGHTS.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(buf, 0, CNN_WEIGHTS);
  return [{ binding: 0, resource: { buffer: buf } }];
}

FilterRegistry.register({
  id: 'artcnn',
  label: 'artCNN',
  passes: passList,
  loadResources,
});
