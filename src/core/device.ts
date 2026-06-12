let device: GPUDevice | null = null;
let adapter: GPUAdapter | null = null;

export async function getGPUDevice(): Promise<GPUDevice> {
  if (device) return device;
  if (!navigator.gpu) throw new Error('WebGPU not supported');
  adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No GPU adapter found');
  device = await adapter.requestDevice();
  return device;
}

export function getGPUAdapter(): GPUAdapter | null {
  return adapter;
}
