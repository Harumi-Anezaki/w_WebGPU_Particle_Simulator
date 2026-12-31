import { COARSE_DIVISOR, FIELD_GRID, PARTICLE_STRIDE, WORKGROUP_SIZE } from '../../core/constants';
import type { SimulationParams } from '../../core/params';
import type { LostHandler, ShaderReport, SimulationBackend } from '../types';
import type { Pipelines } from './pipelines';
import type { WebGpuResources } from './resources';

/** field.wgsl の @workgroup_size(4, 4, 4) に対応する */
const FIELD_WORKGROUP = 4;

interface WebGpuBackendInit {
  readonly device: GPUDevice;
  readonly deviceName: string;
  readonly canvas: HTMLCanvasElement;
  readonly context: GPUCanvasContext;
  readonly pipelines: Pipelines;
  readonly resources: WebGpuResources;
  readonly maxParticles: number;
  readonly shaderReports: readonly ShaderReport[];
  readonly onLost: LostHandler;
}

/** Compute Shader で粒子を更新し、同じバッファをそのまま頂点として描く。準備は create.ts が行う */
export class WebGpuBackend implements SimulationBackend {
  readonly kind = 'webgpu';
  readonly deviceName: string;
  readonly canvas: HTMLCanvasElement;
  readonly maxParticles: number;
  readonly maxTextureSize: number;
  readonly shaderReports: readonly ShaderReport[];
  readonly runtimeErrors: string[] = [];
  pendingFrames = 0;
  gpuLatencyMs = 0;

  readonly #device: GPUDevice;
  readonly #context: GPUCanvasContext;
  readonly #pipelines: Pipelines;
  readonly #resources: WebGpuResources;
  /** 最新の粒子が入っている側（0 か 1） */
  #current: 0 | 1 = 0;

  constructor(init: WebGpuBackendInit) {
    this.deviceName = init.deviceName;
    this.canvas = init.canvas;
    this.maxParticles = init.maxParticles;
    this.maxTextureSize = init.device.limits.maxTextureDimension2D;
    this.shaderReports = init.shaderReports;
    this.#device = init.device;
    this.#context = init.context;
    this.#pipelines = init.pipelines;
    this.#resources = init.resources;
    init.device.addEventListener('uncapturederror', (event) => {
      this.runtimeErrors.push(event.error.message);
      console.error('WebGPU:', event.error.message);
    });
    init.device.lost.then(({ reason, message }) => {
      if (reason === 'destroyed') return;
      console.warn('WebGPU:', message);
      init.onLost();
    });
  }

  resize(width: number, height: number): void {
    this.canvas.width = width;
    this.canvas.height = height;
    this.#resources.resizeScene(width, height);
  }

  spawn(params: SimulationParams, start: number, end: number): void {
    params.setUint('rangeStart', start);
    params.setUint('rangeEnd', end);
    this.#upload(params);

    const encoder = this.#device.createCommandEncoder({ label: 'spawn' });
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.#pipelines.init);
    pass.setBindGroup(0, this.#resources.paramsGroup);
    // 初期配置は、次のフレームで読む側（最新の側）へ書く
    pass.setBindGroup(1, this.#resources.particleGroups[this.#other()]);
    pass.dispatchWorkgroups(Math.ceil((end - start) / WORKGROUP_SIZE));
    pass.end();
    this.#device.queue.submit([encoder.finish()]);
  }

  renderFrame(params: SimulationParams, count: number, usesField: boolean): void {
    this.#upload(params);
    const encoder = this.#device.createCommandEncoder({ label: 'frame' });
    this.#encodeSimulation(encoder, count, usesField);
    this.#encodeDrawing(encoder, count);
    this.#device.queue.submit([encoder.finish()]);
    this.#trackCompletion();
  }

  async readParticles(count: number): Promise<Float32Array> {
    const size = count * PARTICLE_STRIDE;
    const staging = this.#device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = this.#device.createCommandEncoder({ label: 'read' });
    encoder.copyBufferToBuffer(this.#resources.particles[this.#current], 0, staging, 0, size);
    this.#device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const values = new Float32Array(staging.getMappedRange().slice(0));
    staging.destroy();
    return values;
  }

  destroy(): void {
    this.#device.destroy();
    this.canvas.remove();
  }

  #other(): 0 | 1 {
    return this.#current === 0 ? 1 : 0;
  }

  #upload(params: SimulationParams): void {
    this.#device.queue.writeBuffer(this.#resources.params, 0, params.bytes);
  }

  /** [群衆のみ] マス目へ集計 → 全粒子の位置と速度を更新 → 読む側と書く側を交換 */
  #encodeSimulation(encoder: GPUCommandEncoder, count: number, usesField: boolean): void {
    const resources = this.#resources;
    const pipelines = this.#pipelines;
    const particleGroups = Math.ceil(count / WORKGROUP_SIZE);
    if (usesField) encoder.clearBuffer(resources.cells);

    const pass = encoder.beginComputePass({ label: 'simulate' });
    pass.setBindGroup(0, resources.paramsGroup);
    pass.setBindGroup(1, resources.particleGroups[this.#current]);
    if (usesField) {
      pass.setPipeline(pipelines.splat);
      pass.setBindGroup(2, resources.splatGroup);
      pass.dispatchWorkgroups(particleGroups);

      const [x, y, z] = FIELD_GRID;
      pass.setBindGroup(2, resources.fieldGroup);
      pass.setPipeline(pipelines.fine);
      pass.dispatchWorkgroups(x / FIELD_WORKGROUP, y / FIELD_WORKGROUP, z / FIELD_WORKGROUP);
      const coarse = COARSE_DIVISOR * FIELD_WORKGROUP;
      pass.setPipeline(pipelines.coarse);
      pass.dispatchWorkgroups(x / coarse, y / coarse, z / coarse);
    }
    pass.setPipeline(pipelines.integrate);
    pass.setBindGroup(2, resources.fieldSamplingGroup);
    pass.dispatchWorkgroups(particleGroups);
    pass.end();
    this.#current = this.#other();
  }

  /** 粒子を加算合成 → 画面用の明るさに変換 */
  #encodeDrawing(encoder: GPUCommandEncoder, count: number): void {
    const resources = this.#resources;
    const scene = encoder.beginRenderPass({
      label: 'draw',
      colorAttachments: [{ view: resources.sceneView, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
    });
    scene.setPipeline(this.#pipelines.draw);
    scene.setBindGroup(0, resources.paramsGroup);
    scene.setVertexBuffer(0, resources.particles[this.#current]);
    scene.draw(4, count);
    scene.end();

    const screen = encoder.beginRenderPass({
      label: 'tonemap',
      colorAttachments: [
        { view: this.#context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
      ],
    });
    screen.setPipeline(this.#pipelines.tonemap);
    screen.setBindGroup(0, resources.paramsGroup);
    screen.setBindGroup(1, resources.sceneGroup);
    screen.draw(3);
    screen.end();
  }

  #trackCompletion(): void {
    const submittedAt = performance.now();
    this.pendingFrames++;
    const finish = (): void => {
      this.pendingFrames--;
      this.gpuLatencyMs = performance.now() - submittedAt;
    };
    this.#device.queue.onSubmittedWorkDone().then(finish, finish);
  }
}
