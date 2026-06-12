export interface FilterBinding {
  binding: number;
  type: 'texture' | 'sampler';
}

export interface FilterPass {
  fragment: string;
  /** Source texture indices for this pass:
   *  -1 = video texture (original)
   *  0..N = intermediate texture index
   */
  sources: number[];
}

export interface FilterDefinition {
  id: string;
  label: string;
  fragment?: string;
  passes?: FilterPass[];
  bindings?: FilterBinding[];
  loadResources?: (device: GPUDevice, baseUrl: string) => Promise<GPUBindGroupEntry[]>;
}

export class FilterRegistry {
  private static filters = new Map<string, FilterDefinition>();

  static register(f: FilterDefinition): void {
    this.filters.set(f.id, f);
  }

  static get(id: string): FilterDefinition | undefined {
    return this.filters.get(id);
  }

  static getAll(): FilterDefinition[] {
    return Array.from(this.filters.values());
  }

  static getIds(): string[] {
    return Array.from(this.filters.keys());
  }
}
