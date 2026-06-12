/**
 * WebGL renderer that applies shader filters to video frames.
 * Creates an overlay canvas, captures video frames via requestVideoFrameCallback,
 * and renders them through the selected GLSL filter.
 */

import { VERTEX_SHADER, getFragmentShader, type FilterType } from './shaders';

export class VideoRenderer {
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private video: HTMLVideoElement | null = null;
  private animFrameId: number = 0;
  private filter: FilterType = 'none';
  private enabled: boolean = false;

  // WebGL state
  private positionBuffer: WebGLBuffer | null = null;
  private texCoordBuffer: WebGLBuffer | null = null;
  private texture: WebGLTexture | null = null;

  // Uniform locations
  private uTextureLoc: WebGLUniformLocation | null = null;
  private uTexSizeLoc: WebGLUniformLocation | null = null;

  constructor() {
    this.renderLoop = this.renderLoop.bind(this);
    this.handleResize = this.handleResize.bind(this);
  }

  /** Attach to a video element and start rendering */
  attach(video: HTMLVideoElement): void {
    if (this.video === video && this.enabled) return;
    this.detach();

    this.video = video;

    // Create overlay canvas
    this.canvas = document.createElement('canvas');
    const videoZ = window.getComputedStyle(video).zIndex;
    const canvasZ = videoZ && videoZ !== 'auto' ? videoZ : '1';
    this.canvas.style.cssText = `
      position: absolute;
      pointer-events: none;
      z-index: ${canvasZ};
    `;

    // Insert canvas after the video element
    video.parentElement?.insertBefore(this.canvas, video.nextSibling);

    // Hide original video
    video.style.opacity = '0';

    // Init WebGL
    this.initWebGL();

    // Start render loop
    this.enabled = true;
    this.renderLoop();

    // Listen for resize
    window.addEventListener('resize', this.handleResize);
  }

  /** Detach from video and clean up */
  detach(): void {
    this.enabled = false;
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = 0;
    }
    if (this.video) {
      this.video.style.opacity = '1';
    }
    if (this.canvas?.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
    if (this.gl) {
      const ext = this.gl.getExtension('WEBGL_lose_context');
      ext?.loseContext();
    }
    this.gl = null;
    this.program = null;
    this.canvas = null;
    this.video = null;
    this.texture = null;
    window.removeEventListener('resize', this.handleResize);
  }

  /** Set the active filter */
  setFilter(filter: FilterType): void {
    this.filter = filter;
    if (this.gl && this.enabled) {
      this.compileShader(filter);
    }
  }

  /** Toggle on/off */
  setEnabled(on: boolean): void {
    if (on) {
      if (this.video && !this.enabled) {
        this.attach(this.video);
      }
    } else {
      this.detach();
    }
  }

  /** Check if currently attached to a video */
  isEnabled(): boolean {
    return this.enabled;
  }

  /** Get current filter */
  getFilter(): FilterType {
    return this.filter;
  }

  private handleResize(): void {
    if (this.canvas && this.video && this.video.parentElement) {
      const rect = this.video.getBoundingClientRect();
      const parentRect = this.video.parentElement.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.style.left = Math.round(rect.left - parentRect.left) + 'px';
      this.canvas.style.top = Math.round(rect.top - parentRect.top) + 'px';
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
    }
  }

  private initWebGL(): void {
    if (!this.canvas) return;

    // Match canvas size to video
    this.handleResize();

    this.gl = this.canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false,
    });

    if (!this.gl) {
      console.warn('[Sotaf] WebGL not supported, falling back to passthrough');
      return;
    }

    // Setup geometry
    this.initGeometry();

    // Create texture
    this.texture = this.gl.createTexture();
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);

    // Compile initial shader
    this.compileShader(this.filter);
  }

  private initGeometry(): void {
    const gl = this.gl;
    if (!gl) return;

    // Full-screen quad positions
    this.positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    // Texture coordinates
    this.texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.texCoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]),
      gl.STATIC_DRAW
    );
  }

  private compileShader(filter: FilterType): void {
    const gl = this.gl;
    if (!gl) return;

    // Delete old program
    if (this.program) {
      gl.deleteProgram(this.program);
    }

    const fragSrc = getFragmentShader(filter);
    const program = this.createProgram(VERTEX_SHADER, fragSrc);
    if (!program) return;

    this.program = program;
    gl.useProgram(program);

    // Get attribute locations
    const posAttrib = gl.getAttribLocation(program, 'a_position');
    const texAttrib = gl.getAttribLocation(program, 'a_texCoord');

    // Bind position buffer
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
    gl.enableVertexAttribArray(posAttrib);
    gl.vertexAttribPointer(posAttrib, 2, gl.FLOAT, false, 0, 0);

    // Bind texcoord buffer
    gl.bindBuffer(gl.ARRAY_BUFFER, this.texCoordBuffer);
    gl.enableVertexAttribArray(texAttrib);
    gl.vertexAttribPointer(texAttrib, 2, gl.FLOAT, false, 0, 0);

    // Get uniform locations
    this.uTextureLoc = gl.getUniformLocation(program, 'u_texture');
    this.uTexSizeLoc = gl.getUniformLocation(program, 'u_texSize');
  }

  private createProgram(vertSrc: string, fragSrc: string): WebGLProgram | null {
    const gl = this.gl;
    if (!gl) return null;

    const vertShader = this.compileShaderSource(gl.VERTEX_SHADER, vertSrc);
    const fragShader = this.compileShaderSource(gl.FRAGMENT_SHADER, fragSrc);
    if (!vertShader || !fragShader) return null;

    const program = gl.createProgram();
    if (!program) return null;

    gl.attachShader(program, vertShader);
    gl.attachShader(program, fragShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('[Sotaf] Shader link error:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      gl.deleteShader(vertShader);
      gl.deleteShader(fragShader);
      return null;
    }

    // Clean up shaders after link
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);

    return program;
  }

  private compileShaderSource(type: number, source: string): WebGLShader | null {
    const gl = this.gl;
    if (!gl) return null;

    const shader = gl.createShader(type);
    if (!shader) return null;

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('[Sotaf] Shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }

    return shader;
  }

  private renderLoop(): void {
    if (!this.enabled) return;

    this.renderFrame();
    this.animFrameId = requestAnimationFrame(this.renderLoop);
  }

  private renderFrame(): void {
    const gl = this.gl;
    const video = this.video;
    const canvas = this.canvas;

    if (!gl || !video || !canvas || !this.program) return;

    // Check that video is ready
    if (video.readyState < 2 || video.videoWidth === 0) return;

    // Sync canvas size and position to video display rect
    const rect = video.getBoundingClientRect();
    const parentRect = video.parentElement!.getBoundingClientRect();
    const cw = Math.round(rect.width);
    const ch = Math.round(rect.height);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
      canvas.style.width = cw + 'px';
      canvas.style.height = ch + 'px';
    }
    // Always sync position (handles scroll / layout shifts)
    canvas.style.left = Math.round(rect.left - parentRect.left) + 'px';
    canvas.style.top = Math.round(rect.top - parentRect.top) + 'px';

    gl.viewport(0, 0, canvas.width, canvas.height);

    // Upload video frame as texture
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);

    // Set uniforms
    gl.uniform1i(this.uTextureLoc, 0);
    gl.uniform2f(this.uTexSizeLoc, video.videoWidth, video.videoHeight);

    // Draw
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
