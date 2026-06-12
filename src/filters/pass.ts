import { FilterRegistry, type FilterDefinition } from '../core/types';

const PASS_WGSL = `
@group(0) @binding(1) var videoSampler: sampler;
@group(0) @binding(0) var videoTexture: texture_2d<f32>;

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  return textureSample(videoTexture, videoSampler, uv);
}
`;

FilterRegistry.register({
  id: 'none',
  label: 'None',
  fragment: PASS_WGSL,
});
