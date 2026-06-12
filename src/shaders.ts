/**
 * GLSL shader source code for video filtering.
 * Contains pass-through, RAVU edge-directed, and artCNN-style shaders.
 */

// ===== VERTEX SHADER =====
export const VERTEX_SHADER = `
  attribute vec2 a_position;
  attribute vec2 a_texCoord;
  varying vec2 v_texCoord;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texCoord = a_texCoord;
  }
`;

// ===== PASS-THROUGH (no filter) =====
export const FRAG_PASSTHROUGH = `
  precision highp float;
  varying vec2 v_texCoord;
  uniform sampler2D u_texture;
  void main() {
    gl_FragColor = texture2D(u_texture, v_texCoord);
  }
`;

// ===== RAVU (Edge-Directed Interpolation) =====
// Inspired by the mpv ravu-luma shader.
// Uses luma gradient information to interpolate along edges
// rather than across them, producing sharper results.
export const FRAG_RAVU = `
  precision highp float;
  varying vec2 v_texCoord;
  uniform sampler2D u_texture;
  uniform vec2 u_texSize;

  // Helper: compute approximate luma (BT.709)
  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  void main() {
    vec2 px = 1.0 / u_texSize;

    // 4x4 neighborhood for edge analysis
    vec2 coord = v_texCoord;

    // Sample a 3x3 block
    vec3 c00 = texture2D(u_texture, coord + vec2(-px.x, -px.y)).rgb;
    vec3 c10 = texture2D(u_texture, coord + vec2( 0.0,  -px.y)).rgb;
    vec3 c20 = texture2D(u_texture, coord + vec2( px.x, -px.y)).rgb;
    vec3 c01 = texture2D(u_texture, coord + vec2(-px.x,  0.0)).rgb;
    vec3 c11 = texture2D(u_texture, coord + vec2( 0.0,   0.0)).rgb;
    vec3 c21 = texture2D(u_texture, coord + vec2( px.x,  0.0)).rgb;
    vec3 c02 = texture2D(u_texture, coord + vec2(-px.x,  px.y)).rgb;
    vec3 c12 = texture2D(u_texture, coord + vec2( 0.0,   px.y)).rgb;
    vec3 c22 = texture2D(u_texture, coord + vec2( px.x,  px.y)).rgb;

    // Compute luma values
    float y00 = luma(c00), y10 = luma(c10), y20 = luma(c20);
    float y01 = luma(c01), y11 = luma(c11), y21 = luma(c21);
    float y02 = luma(c02), y12 = luma(c12), y22 = luma(c22);

    // Compute horizontal and vertical gradients (Sobel-like)
    float gx = (y20 + 2.0*y21 + y22) - (y00 + 2.0*y01 + y02);
    float gy = (y02 + 2.0*y12 + y22) - (y00 + 2.0*y10 + y20);

    // Edge direction: interpolate along edges, not across
    float edge_angle = atan(gy, gx);
    float edge_strength = sqrt(gx*gx + gy*gy);

    // Compute interpolation weights based on edge direction
    vec2 offset = vec2(cos(edge_angle), sin(edge_angle)) * 0.5;

    // Weighted sampling along edge direction
    float w = clamp(edge_strength * 4.0, 0.0, 1.0);
    vec2 sample_pos = coord + mix(vec2(0.0), offset * px, w);

    // Final output: blend between standard bilinear and edge-directed
    vec3 color = texture2D(u_texture, sample_pos).rgb;

    // Subtle sharpening via unsharp mask
    vec3 blur = (c00 + c10 + c20 + c01 + c11 + c21 + c02 + c12 + c22) / 9.0;
    color = mix(blur, color, 1.2);

    gl_FragColor = vec4(color, 1.0);
  }
`;

// ===== artCNN-style (CNN-Inspired Denoising / Enhancement) =====
// Simplified CNN-inspired filter that:
// 1. Detects edges and fine details via laplacian
// 2. Reduces banding / blocking artifacts
// 3. Applies adaptive sharpening
// This mimics the behavior of artCNN's artifact reduction pipeline.
export const FRAG_ARTCNN = `
  precision highp float;
  varying vec2 v_texCoord;
  uniform sampler2D u_texture;
  uniform vec2 u_texSize;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  void main() {
    vec2 px = 1.0 / u_texSize;
    vec2 coord = v_texCoord;

    // 5x5 convolution sampling
    // Layer 1: feature extraction (edge, texture, smooth)
    vec3 t[25];
    float idx = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        t[int(idx)] = texture2D(u_texture, coord + vec2(float(x)*px.x, float(y)*px.y)).rgb;
        idx += 1.0;
      }
    }

    // Conv1: 3x3 edge detection kernels (simplified CNN layer)
    // Kernel 1: horizontal edges
    float e_h = 0.0;
    e_h += luma(t[0]) * -1.0; e_h += luma(t[1]) * -2.0; e_h += luma(t[2]) * -1.0;
    e_h += luma(t[5]) *  0.0; e_h += luma(t[6]) *  0.0; e_h += luma(t[7]) *  0.0;
    e_h += luma(t[10]) * 1.0; e_h += luma(t[11]) * 2.0; e_h += luma(t[12]) * 1.0;

    // Kernel 2: vertical edges
    float e_v = 0.0;
    e_v += luma(t[0]) * -1.0; e_v += luma(t[1]) *  0.0; e_v += luma(t[2]) *  1.0;
    e_v += luma(t[5]) * -2.0; e_v += luma(t[6]) *  0.0; e_v += luma(t[7]) *  2.0;
    e_v += luma(t[10]) * -1.0; e_v += luma(t[11]) * 0.0; e_v += luma(t[12]) * 1.0;

    // Kernel 3: texture detail (laplacian)
    float detail = 0.0;
    detail += luma(t[0]) *  0.0; detail += luma(t[1]) * -1.0; detail += luma(t[2]) *  0.0;
    detail += luma(t[5]) * -1.0; detail += luma(t[6]) *  5.0; detail += luma(t[7]) * -1.0;
    detail += luma(t[10]) * 0.0; detail += luma(t[11]) * -1.0; detail += luma(t[12]) * 0.0;

    // ReLU activation (simplified: clamp negative)
    e_h = max(0.0, e_h);
    e_v = max(0.0, e_v);
    detail = max(0.0, detail);

    // Conv2: combine features
    float edge_mag = sqrt(e_h*e_h + e_v*e_v);
    float feature = clamp(edge_mag * 0.5 + detail * 0.5, 0.0, 1.0);

    // Adaptive smoothing based on features
    // Stronger smoothing in flat areas, less at edges
    float smooth_weight = 1.0 - feature * 0.8;

    // Gaussian blur (5x5, sigma ~1.0)
    vec3 blur = vec3(0.0);
    float kernel[25] = float[](
      1.0, 4.0, 7.0, 4.0, 1.0,
      4.0, 16.0, 26.0, 16.0, 4.0,
      7.0, 26.0, 41.0, 26.0, 7.0,
      4.0, 16.0, 26.0, 16.0, 4.0,
      1.0, 4.0, 7.0, 4.0, 1.0
    );
    float ksum = 273.0;

    for (int i = 0; i < 25; i++) {
      blur += t[i] * kernel[i] / ksum;
    }

    // Blend between original and smooth based on feature map
    vec3 result = mix(blur, t[12], 1.0 - smooth_weight);

    // Subtle detail enhancement (unsharp mask)
    vec3 detail_enhance = t[12] + (t[12] - blur) * 0.3 * feature;
    result = mix(result, detail_enhance, feature * 0.5);

    // Tone mapping: prevent overshoot
    result = clamp(result, 0.0, 1.0);

    gl_FragColor = vec4(result, 1.0);
  }
`;

/** Filter types available for selection */
export type FilterType = 'none' | 'ravu' | 'artcnn';

/** Get fragment shader source for a given filter type */
export function getFragmentShader(filter: FilterType): string {
  switch (filter) {
    case 'ravu': return FRAG_RAVU;
    case 'artcnn': return FRAG_ARTCNN;
    default: return FRAG_PASSTHROUGH;
  }
}
