import { getGPUDevice } from './device';
import { FilterRegistry, type FilterDefinition, type FilterPass } from './types';
import { VERTEX_WGSL } from '../shaders/vertex';

export class VideoRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private video: HTMLVideoElement | null = null;
  private enabled = false;
  private animFrameId = 0;
  private filterId = 'none';
  private device: GPUDevice | null = null;
  private context: GPUCanvasContext | null = null;
  private pipeline: GPURenderPipeline | null = null;
  private sampler: GPUSampler | null = null;
  private resourceBindGroup: GPUBindGroup | null = null;
  private videoTexPool: [GPUTexture | null, GPUTexture | null] = [null, null];
  private videoTexIndex = 0;
  private filter: FilterDefinition | null = null;
  private hasRendered = false;
  private currentBitmap: ImageBitmap | null = null;
  private bitmapPending = false;
  private uncapturederrorHandler: ((ev: GPUUncapturedErrorEvent) => void) | null = null;

  // multi-pass
  private passPipelines: GPURenderPipeline[] = [];
  private passOutputs: GPUTexture[] = [];
  private uniformBuffer: GPUBuffer | null = null;

  constructor() {
    this.renderLoop = this.renderLoop.bind(this);
    this.handleResize = this.handleResize.bind(this);
  }

  async attach(video: HTMLVideoElement): Promise<void> {
    if (this.video === video && this.enabled) return;
    this.detach();

    this.video = video;
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = `position: absolute; pointer-events: none; opacity: 0;`;
    video.parentElement?.insertBefore(this.canvas, video.nextSibling);
    this.hasRendered = false;

    this.device = await getGPUDevice();
    this.context = this.canvas.getContext('webgpu') as GPUCanvasContext;
    const format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device: this.device, format, alphaMode: 'opaque' });

    this.uncapturederrorHandler = (ev: GPUUncapturedErrorEvent) => {
      console.warn('SOTAF: GPU error:', ev.error.message || ev.error);
    };
    this.device.addEventListener('uncapturederror', this.uncapturederrorHandler);

    this.sampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    this.handleResize();
    await this.switchFilter(this.filterId);
    this.enabled = true;
    const videoZ = window.getComputedStyle(video).zIndex;
    const canvasZ = videoZ && videoZ !== 'auto' ? videoZ : '1';
    this.canvas.style.zIndex = canvasZ;
    this.fetchNextBitmap();
    this.renderLoop();
    window.addEventListener('resize', this.handleResize);
  }

  detach(): void {
    this.enabled = false;
    this.hasRendered = false;
    if (this.animFrameId) { cancelAnimationFrame(this.animFrameId); this.animFrameId = 0; }
    if (this.video) this.video.style.opacity = '1';
    if (this.canvas?.parentElement) this.canvas.parentElement.removeChild(this.canvas);
    if (this.device && this.uncapturederrorHandler) {
      this.device.removeEventListener('uncapturederror', this.uncapturederrorHandler);
    }
    this.uncapturederrorHandler = null;
    this.freeBitmap();
    this.freeTexPool();
    this.freePasses();
    this.pipeline = null;
    this.resourceBindGroup = null;
    this.context = null;
    this.canvas = null;
    this.video = null;
    window.removeEventListener('resize', this.handleResize);
  }

  async setFilter(filterId: string): Promise<void> {
    this.filterId = filterId;
    if (this.enabled && this.device) await this.switchFilter(filterId);
  }

  private async switchFilter(filterId: string): Promise<void> {
    const d = this.device;
    if (!d) return;
    const filter = FilterRegistry.get(filterId);
    if (!filter) return;
    this.filter = filter;

    this.freePasses();

    if (filter.passes && filter.passes.length > 0) {
      await this.setupMultiPass(d, filter);
    } else if (filter.fragment) {
      await this.setupSinglePass(d, filter);
    }
  }

  private async setupSinglePass(d: GPUDevice, filter: FilterDefinition): Promise<void> {
    const vertexModule = d.createShaderModule({ code: VERTEX_WGSL });
    const fragmentModule = d.createShaderModule({ code: filter.fragment! });
    const format = navigator.gpu.getPreferredCanvasFormat();

    d.pushErrorScope('validation');
    const pipeline = d.createRenderPipeline({
      layout: 'auto',
      vertex: { module: vertexModule, entryPoint: 'vs_main' },
      fragment: {
        module: fragmentModule,
        entryPoint: 'fs_main',
        targets: [{ format }],
      },
      primitive: { topology: 'triangle-list' },
    });
    const pipeErr = await d.popErrorScope();
    if (pipeErr) {
      console.error('SOTAF: pipeline error:', pipeErr.message);
      return;
    }

    this.pipeline = pipeline;

    if (filter.loadResources) {
      try {
        const entries = await filter.loadResources(d, chrome.runtime.getURL(''));
        const bg1 = pipeline.getBindGroupLayout(1);
        if (bg1) {
          this.resourceBindGroup = d.createBindGroup({ layout: bg1, entries });
        }
      } catch (err) {
        console.error('SOTAF: loadResources failed:', err);
      }
    }
  }

  private async setupMultiPass(d: GPUDevice, filter: FilterDefinition): Promise<void> {
    const passes = filter.passes!;
    const vertexModule = d.createShaderModule({ code: VERTEX_WGSL });

    // Load shared resources (weight buffer)
    let resourceEntries: GPUBindGroupEntry[] = [];
    if (filter.loadResources) {
      try {
        resourceEntries = await filter.loadResources(d, chrome.runtime.getURL(''));
      } catch (err) {
        console.error('SOTAF: loadResources failed:', err);
        return;
      }
    }

    // Uniform buffer: vec2f(outputSize)
    this.uniformBuffer = d.createBuffer({
      size: 8,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // Create pipelines
    this.passPipelines = [];
    for (let i = 0; i < passes.length; i++) {
      const pass = passes[i];
      const isLast = i === passes.length - 1;
      const outFmt = isLast ? navigator.gpu.getPreferredCanvasFormat() : 'rgba16float';

      const fragMod = d.createShaderModule({ code: pass.fragment });

      d.pushErrorScope('validation');
      const pipeline = d.createRenderPipeline({
        layout: 'auto',
        vertex: { module: vertexModule, entryPoint: 'vs_main' },
        fragment: {
          module: fragMod,
          entryPoint: 'fs_main',
          targets: [{ format: outFmt }],
        },
        primitive: { topology: 'triangle-list' },
      });
      const pipeErr = await d.popErrorScope();
      if (pipeErr) {
        console.error(`SOTAF: pass ${i} pipeline error:`, pipeErr.message);
        return;
      }

      this.passPipelines.push(pipeline);
      this.passOutputs.push(null!);
    }

    // Create shared bind group (group 1)
    if (resourceEntries.length > 0) {
      const bg1 = this.passPipelines[0].getBindGroupLayout(1);
      if (bg1) {
        this.resourceBindGroup = d.createBindGroup({ layout: bg1, entries: resourceEntries });
      }
    }
  }

  private freePasses(): void {
    this.passPipelines = [];
    for (const t of this.passOutputs) {
      if (t) t.destroy();
    }
    this.passOutputs = [];
    if (this.uniformBuffer) { this.uniformBuffer.destroy(); this.uniformBuffer = null; }
  }

  private handleResize(): void {
    if (!this.canvas || !this.video || !this.video.parentElement) return;
    const r = this.video.getBoundingClientRect();
    const pr = this.video.parentElement.getBoundingClientRect();
    this.canvas.width = Math.round(r.width);
    this.canvas.height = Math.round(r.height);
    this.canvas.style.left = Math.round(r.left - pr.left) + 'px';
    this.canvas.style.top = Math.round(r.top - pr.top) + 'px';
  }

  private freeTexPool(): void {
    for (let i = 0; i < 2; i++) {
      if (this.videoTexPool[i]) { this.videoTexPool[i]!.destroy(); this.videoTexPool[i] = null; }
    }
  }

  private ensureVideoTex(vw: number, vh: number): GPUTexture {
    const pool = this.videoTexPool;
    for (let i = 0; i < 2; i++) {
      const t = pool[i];
      if (t && t.width === vw && t.height === vh) return t;
    }
    this.videoTexIndex ^= 1;
    const d = this.device!;
    const old = pool[this.videoTexIndex];
    if (old) old.destroy();
    const tex = d.createTexture({
      size: [vw, vh],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    pool[this.videoTexIndex] = tex;
    return tex;
  }

  private freeBitmap(): void {
    if (this.currentBitmap) { this.currentBitmap.close(); this.currentBitmap = null; }
  }

  private fetchNextBitmap(): void {
    if (!this.video || this.bitmapPending) return;
    this.bitmapPending = true;
    createImageBitmap(this.video)
      .then(bmp => {
        this.freeBitmap();
        this.currentBitmap = bmp;
        this.bitmapPending = false;
      })
      .catch(() => {
        console.warn('SOTAF: createImageBitmap failed (cross-origin?), falling back');
        this.bitmapPending = false;
      });
  }

  private renderLoop(): void {
    if (!this.enabled) return;
    this.renderFrame();
    this.animFrameId = requestAnimationFrame(this.renderLoop);
  }

  private renderFrame(): void {
    const d = this.device;
    const outCanvas = this.canvas;
    const outCtx = this.context;
    const sampler = this.sampler;
    const bmp = this.currentBitmap;
    if (!d || !outCanvas || !outCtx || !sampler || !bmp) return;
    if (outCanvas.width === 0 || outCanvas.height === 0) return;

    const vw = bmp.width;
    const vh = bmp.height;

    try {
      const tex = this.ensureVideoTex(vw, vh);
      d.queue.copyExternalImageToTexture(
        { source: bmp, flipY: false },
        { texture: tex, origin: [0, 0] },
        [vw, vh],
      );

      const filter = this.filter;
      if (!filter) return;

      if (filter.passes && filter.passes.length > 0) {
        this.renderMultiPass(d, filter.passes, tex, vw, vh, outCtx);
      } else {
        this.renderSinglePass(d, tex, outCtx);
      }

      if (!this.hasRendered && this.video && this.canvas) {
        this.hasRendered = true;
        this.video.style.opacity = '0';
        this.canvas.style.opacity = '1';
      }

      this.fetchNextBitmap();
    } catch (err) {
      console.warn('SOTAF: renderFrame error:', err);
    }
  }

  private renderSinglePass(d: GPUDevice, videoTex: GPUTexture, outCtx: GPUCanvasContext): void {
    const pipeline = this.pipeline;
    if (!pipeline) return;

    const view = outCtx.getCurrentTexture().createView();
    const videoBindGroup = d.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: videoTex.createView() },
        { binding: 1, resource: this.sampler! },
      ],
    });

    const encoder = d.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view,
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, videoBindGroup);
    if (this.resourceBindGroup) pass.setBindGroup(1, this.resourceBindGroup);
    pass.draw(3);
    pass.end();
    d.queue.submit([encoder.finish()]);
  }

  private renderMultiPass(d: GPUDevice, passes: FilterPass[], videoTex: GPUTexture, vw: number, vh: number, outCtx: GPUCanvasContext): void {
    const outView = outCtx.getCurrentTexture().createView();
    const enc = d.createCommandEncoder();

    // output resolution for each pass
    function passSize(i: number) {
      if (i === 6) return { w: vw, h: vh }; // Conv2D-6 at 1×
      if (i === 7) return { w: vw * 2, h: vh * 2 }; // DTS at 2×
      return { w: vw * 2, h: vh * 2 }; // all other passes at 2×
    }

    // Ensure intermediate textures
    for (let i = 0; i < passes.length - 1; i++) {
      const { w, h } = passSize(i);
      const old = this.passOutputs[i];
      if (old && old.width === w && old.height === h) continue;
      if (old) old.destroy();
      this.passOutputs[i] = d.createTexture({
        size: [w, h],
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      });
    }

    // Run each pass
    for (let i = 0; i < passes.length; i++) {
      const pipeline = this.passPipelines[i];
      const isLast = i === passes.length - 1;
      const { w: outW, h: outH } = passSize(i);

      // Update uniform buffer
      d.queue.writeBuffer(this.uniformBuffer!, 0, new Float32Array([outW, outH]));

      // Build bind group 0 entries
      const entries: GPUBindGroupEntry[] = [];
      entries.push({ binding: 0, resource: { buffer: this.uniformBuffer! } });

      let bIdx = 1;
      for (const src of passes[i].sources) {
        if (src < 0) {
          entries.push({ binding: bIdx++, resource: videoTex.createView() });
        } else {
          entries.push({ binding: bIdx++, resource: this.passOutputs[src].createView() });
        }
      }
      entries.push({ binding: bIdx, resource: this.sampler! });

      const bg = d.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries,
      });

      // Render pass
      const rpDesc: GPURenderPassDescriptor = {
        colorAttachments: [{
          view: isLast ? outView : this.passOutputs[i].createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
        }],
      };

      const rp = enc.beginRenderPass(rpDesc);
      rp.setPipeline(pipeline);
      rp.setBindGroup(0, bg);
      if (this.resourceBindGroup) rp.setBindGroup(1, this.resourceBindGroup);
      rp.draw(3);
      rp.end();
    }

    d.queue.submit([enc.finish()]);
  }
}
