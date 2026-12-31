import { COARSE_DIVISOR, FIELD_GRID, PARTICLE_STRIDE } from '../../core/constants';
import { PARAMS_BYTE_LENGTH } from '../../core/params';
import { type BindLayouts, SCENE_FORMAT } from './pipelines';

const [GRID_X, GRID_Y, GRID_Z] = FIELD_GRID;

type Pair<T> = readonly [T, T];

/** GPU 上のバッファ・テクスチャと、それらをシェーダーへ渡す組み合わせ */
export class WebGpuResources {
  readonly params: GPUBuffer;
  /** 粒子の位置と速度。読む側と書く側を毎フレーム交換する（Ping-Pong） */
  readonly particles: Pair<GPUBuffer>;
  /** マスごとの速度の合計と粒子数（固定小数点の整数） */
  readonly cells: GPUBuffer;

  readonly paramsGroup: GPUBindGroup;
  /** particleGroups[i] は particles[i] を読み、もう一方へ書く */
  readonly particleGroups: Pair<GPUBindGroup>;
  readonly splatGroup: GPUBindGroup;
  readonly fieldGroup: GPUBindGroup;
  readonly fieldSamplingGroup: GPUBindGroup;

  sceneView!: GPUTextureView;
  sceneGroup!: GPUBindGroup;

  readonly #device: GPUDevice;
  readonly #layouts: BindLayouts;
  readonly #fields: Pair<GPUTexture>;
  #scene: GPUTexture | null = null;

  constructor(device: GPUDevice, layouts: BindLayouts, capacity: number) {
    this.#device = device;
    this.#layouts = layouts;
    const { UNIFORM, STORAGE, VERTEX, COPY_DST, COPY_SRC } = GPUBufferUsage;

    this.params = device.createBuffer({ label: 'params', size: PARAMS_BYTE_LENGTH, usage: UNIFORM | COPY_DST });
    const particleBuffer = (label: string): GPUBuffer =>
      device.createBuffer({ label, size: capacity * PARTICLE_STRIDE, usage: STORAGE | VERTEX | COPY_SRC });
    this.particles = [particleBuffer('particles-a'), particleBuffer('particles-b')];
    this.cells = device.createBuffer({
      label: 'cells',
      size: GRID_X * GRID_Y * GRID_Z * 4 * Int32Array.BYTES_PER_ELEMENT,
      usage: STORAGE | COPY_DST,
    });

    const fieldTexture = (label: string, divisor: number): GPUTexture =>
      device.createTexture({
        label,
        dimension: '3d',
        size: [GRID_X / divisor, GRID_Y / divisor, GRID_Z / divisor],
        format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      });
    this.#fields = [fieldTexture('field-fine', 1), fieldTexture('field-coarse', COARSE_DIVISOR)];
    const [fineView, coarseView] = [this.#fields[0].createView(), this.#fields[1].createView()];
    const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

    this.paramsGroup = this.#bind('params', layouts.params, [{ buffer: this.params }]);
    const [a, b] = this.particles;
    this.particleGroups = [
      this.#bind('read-a-write-b', layouts.particles, [{ buffer: a }, { buffer: b }]),
      this.#bind('read-b-write-a', layouts.particles, [{ buffer: b }, { buffer: a }]),
    ];
    this.splatGroup = this.#bind('splat', layouts.splat, [{ buffer: this.cells }]);
    this.fieldGroup = this.#bind('field', layouts.field, [{ buffer: this.cells }, fineView, coarseView]);
    this.fieldSamplingGroup = this.#bind('field-sampling', layouts.fieldSampling, [fineView, coarseView, sampler]);
  }

  /** 画面の大きさに合わせて、加算合成用の画像を作り直す */
  resizeScene(width: number, height: number): void {
    this.#scene?.destroy();
    this.#scene = this.#device.createTexture({
      label: 'scene',
      size: [width, height],
      format: SCENE_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.sceneView = this.#scene.createView();
    this.sceneGroup = this.#bind('scene', this.#layouts.scene, [this.sceneView]);
  }

  #bind(label: string, layout: GPUBindGroupLayout, resources: GPUBindingResource[]): GPUBindGroup {
    return this.#device.createBindGroup({
      label,
      layout,
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  }
}
