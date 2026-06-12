import { FilterRegistry, type FilterBinding } from '../core/types';
import { LUT as LUT3_DATA } from './ravu_zoom_lut3';
import { LUT as LUT_AR_DATA } from './ravu_zoom_lut3_ar';

const RAVU_WGSL = `
@group(0) @binding(0) var videoTexture: texture_2d<f32>;
@group(0) @binding(1) var videoSampler: sampler;
@group(1) @binding(0) var lut3: texture_2d<f32>;
@group(1) @binding(1) var lut_ar: texture_2d<f32>;

fn sampleVideo(p: vec2f) -> vec3f {
  return textureSample(videoTexture, videoSampler, p).rgb;
}

fn sampleLut(tex: texture_2d<f32>, coord: vec2f) -> vec4f {
  return textureSampleLevel(tex, videoSampler, coord, 0.0);
}

struct ArResult {
  h: vec3f,
  l: vec3f,
  h2: vec3f,
  l2: vec3f,
}

fn cmul(a: mat4x3f, b: mat4x3f) -> mat4x3f {
  return mat4x3f(a[0]*b[0], a[1]*b[1], a[2]*b[2], a[3]*b[3]);
}

fn processAr(w: vec4f, c1: vec3f, c2: vec3f) -> ArResult {
  var cg = mat4x3f(0.1 + c1, 1.1 - c1, 0.1 + c2, 1.1 - c2);
  let cg1 = cg;
  cg = cmul(cg, cg); cg = cmul(cg, cg); cg = cmul(cg, cg); cg = cmul(cg, cg); cg = cmul(cg, cg);
  let h = cg[0] * w[0] + cg[2] * w[1];
  let l = cg[1] * w[0] + cg[3] * w[1];
  cg = cmul(cg, cg1);
  let h2 = cg[0] * w[0] + cg[2] * w[1];
  let l2 = cg[1] * w[0] + cg[3] * w[1];
  return ArResult(h, l, h2, l2);
}

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let texSize = vec2f(textureDimensions(videoTexture));
  let pt = 1.0 / texSize;
  let pos_px = uv * texSize;
  let subpix = fract(pos_px - 0.5);
  let pos_int = pos_px - subpix;
  let p = pos_int * pt;

  let s = mix(vec2f(0.5 / 9.0), vec2f(1.0 - 0.5 / 9.0), subpix);
  let si = 1.0 - s;
  let sn = s / vec2f(5.0, 288.0);
  let sinv = si / vec2f(5.0, 288.0);
  let sar = s / vec2f(2.0, 288.0);
  let siar = si / vec2f(2.0, 288.0);

  let s0 = sampleVideo(p + vec2f(-2.0,-2.0)*pt);
  let s1 = sampleVideo(p + vec2f(-2.0,-1.0)*pt);
  let s2 = sampleVideo(p + vec2f(-2.0, 0.0)*pt);
  let s3 = sampleVideo(p + vec2f(-2.0, 1.0)*pt);
  let s4 = sampleVideo(p + vec2f(-2.0, 2.0)*pt);
  let s5 = sampleVideo(p + vec2f(-2.0, 3.0)*pt);
  let s6 = sampleVideo(p + vec2f(-1.0,-2.0)*pt);
  let s7 = sampleVideo(p + vec2f(-1.0,-1.0)*pt);
  let s8 = sampleVideo(p + vec2f(-1.0, 0.0)*pt);
  let s9 = sampleVideo(p + vec2f(-1.0, 1.0)*pt);
  let s10 = sampleVideo(p + vec2f(-1.0, 2.0)*pt);
  let s11 = sampleVideo(p + vec2f(-1.0, 3.0)*pt);
  let s12 = sampleVideo(p + vec2f(0.0,-2.0)*pt);
  let s13 = sampleVideo(p + vec2f(0.0,-1.0)*pt);
  let s14 = sampleVideo(p + vec2f(0.0, 0.0)*pt);
  let s15 = sampleVideo(p + vec2f(0.0, 1.0)*pt);
  let s16 = sampleVideo(p + vec2f(0.0, 2.0)*pt);
  let s17 = sampleVideo(p + vec2f(0.0, 3.0)*pt);
  let s18 = sampleVideo(p + vec2f(1.0,-2.0)*pt);
  let s19 = sampleVideo(p + vec2f(1.0,-1.0)*pt);
  let s20 = sampleVideo(p + vec2f(1.0, 0.0)*pt);
  let s21 = sampleVideo(p + vec2f(1.0, 1.0)*pt);
  let s22 = sampleVideo(p + vec2f(1.0, 2.0)*pt);
  let s23 = sampleVideo(p + vec2f(1.0, 3.0)*pt);
  let s24 = sampleVideo(p + vec2f(2.0,-2.0)*pt);
  let s25 = sampleVideo(p + vec2f(2.0,-1.0)*pt);
  let s26 = sampleVideo(p + vec2f(2.0, 0.0)*pt);
  let s27 = sampleVideo(p + vec2f(2.0, 1.0)*pt);
  let s28 = sampleVideo(p + vec2f(2.0, 2.0)*pt);
  let s29 = sampleVideo(p + vec2f(2.0, 3.0)*pt);
  let s30 = sampleVideo(p + vec2f(3.0,-2.0)*pt);
  let s31 = sampleVideo(p + vec2f(3.0,-1.0)*pt);
  let s32 = sampleVideo(p + vec2f(3.0, 0.0)*pt);
  let s33 = sampleVideo(p + vec2f(3.0, 1.0)*pt);
  let s34 = sampleVideo(p + vec2f(3.0, 2.0)*pt);
  let s35 = sampleVideo(p + vec2f(3.0, 3.0)*pt);

  var abd = vec3f(0.0);
  var gx: f32; var gy: f32;
  gx = (s13.x - s1.x) * 0.5; gy = (s8.x - s6.x) * 0.5;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.04792235409415088;
  gx = (s14.x - s2.x) * 0.5; gy = (-s10.x + 8.0*s9.x - 8.0*s7.x + s6.x) / 12.0;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.06153352068439959;
  gx = (s15.x - s3.x) * 0.5; gy = (-s11.x + 8.0*s10.x - 8.0*s8.x + s7.x) / 12.0;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.06153352068439959;
  gx = (s16.x - s4.x) * 0.5; gy = (s11.x - s9.x) * 0.5;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.04792235409415088;
  gx = (-s25.x + 8.0*s19.x - 8.0*s7.x + s1.x) / 12.0; gy = (s14.x - s12.x) * 0.5;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.06153352068439959;
  gx = (-s26.x + 8.0*s20.x - 8.0*s8.x + s2.x) / 12.0;
  gy = (-s16.x + 8.0*s15.x - 8.0*s13.x + s12.x) / 12.0;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.07901060453704994;
  gx = (-s27.x + 8.0*s21.x - 8.0*s9.x + s3.x) / 12.0;
  gy = (-s17.x + 8.0*s16.x - 8.0*s14.x + s13.x) / 12.0;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.07901060453704994;
  gx = (-s28.x + 8.0*s22.x - 8.0*s10.x + s4.x) / 12.0; gy = (s17.x - s15.x) * 0.5;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.06153352068439959;
  gx = (-s31.x + 8.0*s25.x - 8.0*s13.x + s7.x) / 12.0; gy = (s20.x - s18.x) * 0.5;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.06153352068439959;
  gx = (-s32.x + 8.0*s26.x - 8.0*s14.x + s8.x) / 12.0;
  gy = (-s22.x + 8.0*s21.x - 8.0*s19.x + s18.x) / 12.0;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.07901060453704994;
  gx = (-s33.x + 8.0*s27.x - 8.0*s15.x + s9.x) / 12.0;
  gy = (-s23.x + 8.0*s22.x - 8.0*s20.x + s19.x) / 12.0;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.07901060453704994;
  gx = (-s34.x + 8.0*s28.x - 8.0*s16.x + s10.x) / 12.0; gy = (s23.x - s21.x) * 0.5;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.06153352068439959;
  gx = (s31.x - s19.x) * 0.5; gy = (s26.x - s24.x) * 0.5;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.04792235409415088;
  gx = (s32.x - s20.x) * 0.5; gy = (-s28.x + 8.0*s27.x - 8.0*s25.x + s24.x) / 12.0;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.06153352068439959;
  gx = (s33.x - s21.x) * 0.5; gy = (-s29.x + 8.0*s28.x - 8.0*s26.x + s25.x) / 12.0;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.06153352068439959;
  gx = (s34.x - s22.x) * 0.5; gy = (s29.x - s27.x) * 0.5;
  abd += vec3f(gx*gx, gx*gy, gy*gy) * 0.04792235409415088;

  let a = abd.x; let b = abd.y; let d = abd.z;
  let T = a + d; let D = a * d - b * b;
  let delta = sqrt(max(T * T / 4.0 - D, 0.0));
  let L1 = T / 2.0 + delta; let L2 = T / 2.0 - delta;
  let sqrtL1 = sqrt(L1); let sqrtL2 = sqrt(L2);
  let theta = select(0.0, (atan2(L1 - a, b) + 3.14159265) % 3.14159265, abs(b) >= 1.192092896e-7);
  let lambda = sqrtL1;
  let mu = select((sqrtL1 - sqrtL2) / (sqrtL1 + sqrtL2), 0.0, sqrtL1 + sqrtL2 < 1.192092896e-7);
  let angle = floor(theta * 24.0 / 3.14159265);
  let strength = select(select(0.0, 1.0, lambda >= 0.004), select(2.0, 3.0, lambda >= 0.05), lambda >= 0.016);
  let coherence = select(select(0.0, 1.0, mu >= 0.25), 2.0, mu >= 0.5);
  let coord_y = ((angle * 4.0 + strength) * 3.0 + coherence) / 288.0;

  var w: vec4f;
  w = sampleLut(lut3, vec2f(0.0, coord_y) + sn);
  var res = s0 * w[0] + s1 * w[1] + s2 * w[2] + s3 * w[3];
  w = sampleLut(lut3, vec2f(0.2, coord_y) + sn);
  res += s4 * w[0] + s5 * w[1] + s6 * w[2] + s7 * w[3];
  w = sampleLut(lut3, vec2f(0.4, coord_y) + sn);
  res += s8 * w[0] + s9 * w[1] + s10 * w[2] + s11 * w[3];
  w = sampleLut(lut3, vec2f(0.6, coord_y) + sn);
  res += s12 * w[0] + s13 * w[1] + s14 * w[2] + s15 * w[3];
  w = sampleLut(lut3, vec2f(0.8, coord_y) + sn);
  res += s16 * w[0] + s17 * w[1];
  w = sampleLut(lut3, vec2f(0.0, coord_y) + sinv);
  res += s35 * w[0] + s34 * w[1] + s33 * w[2] + s32 * w[3];
  w = sampleLut(lut3, vec2f(0.2, coord_y) + sinv);
  res += s31 * w[0] + s30 * w[1] + s29 * w[2] + s28 * w[3];
  w = sampleLut(lut3, vec2f(0.4, coord_y) + sinv);
  res += s27 * w[0] + s26 * w[1] + s25 * w[2] + s24 * w[3];
  w = sampleLut(lut3, vec2f(0.6, coord_y) + sinv);
  res += s23 * w[0] + s22 * w[1] + s21 * w[2] + s20 * w[3];
  w = sampleLut(lut3, vec2f(0.8, coord_y) + sinv);
  res += s19 * w[0] + s18 * w[1];

  var hi = vec3f(0.0); var lo = vec3f(0.0);
  var hi2 = vec3f(0.0); var lo2 = vec3f(0.0);

  w = sampleLut(lut_ar, vec2f(0.0, coord_y) + sar);
  let r0 = processAr(w, s7, s8); hi += r0.h; lo += r0.l; hi2 += r0.h2; lo2 += r0.l2;
  let r1 = processAr(w, s9, s10); hi += r1.h; lo += r1.l; hi2 += r1.h2; lo2 += r1.l2;
  w = sampleLut(lut_ar, vec2f(0.5, coord_y) + sar);
  let r2 = processAr(w, s13, s14); hi += r2.h; lo += r2.l; hi2 += r2.h2; lo2 += r2.l2;
  let r3 = processAr(w, s15, s16); hi += r3.h; lo += r3.l; hi2 += r3.h2; lo2 += r3.l2;
  w = sampleLut(lut_ar, vec2f(0.0, coord_y) + siar);
  let r4 = processAr(w, s28, s27); hi += r4.h; lo += r4.l; hi2 += r4.h2; lo2 += r4.l2;
  let r5 = processAr(w, s26, s25); hi += r5.h; lo += r5.l; hi2 += r5.h2; lo2 += r5.l2;
  w = sampleLut(lut_ar, vec2f(0.5, coord_y) + siar);
  let r6 = processAr(w, s22, s21); hi += r6.h; lo += r6.l; hi2 += r6.h2; lo2 += r6.l2;
  let r7 = processAr(w, s20, s19); hi += r7.h; lo += r7.l; hi2 += r7.h2; lo2 += r7.l2;

  hi = hi2 / hi - 0.1;
  lo = 1.1 - lo2 / lo;
  res = mix(res, clamp(res, lo, hi), 0.8);
  return vec4f(res, 1.0);
}
`;

const bindings: FilterBinding[] = [
  { binding: 0, type: 'texture' },
  { binding: 1, type: 'texture' },
];

FilterRegistry.register({
  id: 'ravu',
  label: 'RAVU Zoom',
  fragment: RAVU_WGSL,
  bindings,
  async loadResources(device: GPUDevice, _baseUrl: string) {
    async function createTex(data: Uint8Array, width: number, height: number, binding: number): Promise<GPUBindGroupEntry> {
      device.pushErrorScope('validation');
      const texture = device.createTexture({
        size: [width, height],
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      let err = await device.popErrorScope();
      if (err) throw new Error(`createTexture: ${err.message}`);

      device.pushErrorScope('validation');
      device.queue.writeTexture(
        { texture },
        data.buffer,
        { bytesPerRow: width * 8, rowsPerImage: height },
        [width, height],
      );
      err = await device.popErrorScope();
      if (err) throw new Error(`writeTexture: ${err.message}`);

      device.pushErrorScope('validation');
      const view = texture.createView();
      err = await device.popErrorScope();
      if (err) throw new Error(`createView: ${err.message}`);

      return { binding, resource: view };
    }

    return await Promise.all([
      createTex(LUT3_DATA, 45, 2592, 0),
      createTex(LUT_AR_DATA, 18, 2592, 1),
    ]);
  },
});
