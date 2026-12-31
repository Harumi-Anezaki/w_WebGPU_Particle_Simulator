import { PARTICLE_STRIDE } from '../../core/constants';
import { wgslHeader } from '../../core/shader-header';
import type { ShaderReport } from '../types';
import common from './shaders/common.wgsl?raw';
import draw from './shaders/draw.wgsl?raw';
import field from './shaders/field.wgsl?raw';
import init from './shaders/init.wgsl?raw';
import integrate from './shaders/integrate.wgsl?raw';
import noise from './shaders/noise.wgsl?raw';
import spawn from './shaders/spawn.wgsl?raw';
import splat from './shaders/splat.wgsl?raw';
import tonemap from './shaders/tonemap.wgsl?raw';

const MODULE_SOURCES = {
  init: [common, spawn, init],
  splat: [common, splat],
  field: [common, field],
  integrate: [common, spawn, noise, integrate],
  draw: [common, draw],
  tonemap: [common, tonemap],
} as const;

type ModuleName = keyof typeof MODULE_SOURCES;
export type ShaderModules = Record<ModuleName, GPUShaderModule>;

export const SCENE_FORMAT: GPUTextureFormat = 'rgba16float';

/** 全 WGSL をコンパイルし、結果を報告として返す。エラーがあっても例外は投げない */
export async function compileModules(
  device: GPUDevice,
): Promise<{ modules: ShaderModules; reports: ShaderReport[] }> {
  const header = wgslHeader();
  const compiled = await Promise.all(
    (Object.keys(MODULE_SOURCES) as ModuleName[]).map(async (name) => {
      const code = [header, ...MODULE_SOURCES[name]].join('\n');
      const module = device.createShaderModule({ label: name, code });
      const { messages } = await module.getCompilationInfo();
      const collect = (type: GPUCompilationMessageType): string[] =>
        messages.filter((m) => m.type === type).map((m) => `${m.lineNum}行目: ${m.message}`);
      return { name, module, report: { name: `${name}.wgsl`, errors: collect('error'), warnings: collect('warning') } };
    }),
  );
  return {
    modules: Object.fromEntries(compiled.map(({ name, module }) => [name, module])) as ShaderModules,
    reports: compiled.map(({ report }) => report),
  };
}

export type BindLayouts = ReturnType<typeof createBindLayouts>;

export function createBindLayouts(device: GPUDevice) {
  const { COMPUTE, VERTEX, FRAGMENT } = GPUShaderStage;
  const field3d: GPUTextureBindingLayout = { viewDimension: '3d' };
  const fieldStorage: GPUStorageTextureBindingLayout = { format: 'rgba16float', viewDimension: '3d' };
  return {
    /** group 0: 全パス共通の uniform */
    params: device.createBindGroupLayout({
      label: 'params',
      entries: [{ binding: 0, visibility: COMPUTE | VERTEX | FRAGMENT, buffer: { type: 'uniform' } }],
    }),
    /** group 1: 読む側と書く側の粒子（Ping-Pong） */
    particles: device.createBindGroupLayout({
      label: 'particles',
      entries: [
        { binding: 0, visibility: COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: COMPUTE, buffer: { type: 'storage' } },
      ],
    }),
    /** group 2（splat）: 足し込み先のマス目 */
    splat: device.createBindGroupLayout({
      label: 'splat',
      entries: [{ binding: 0, visibility: COMPUTE, buffer: { type: 'storage' } }],
    }),
    /** group 2（field）: マス目から、ならした3Dテクスチャを作る */
    field: device.createBindGroupLayout({
      label: 'field',
      entries: [
        { binding: 0, visibility: COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: COMPUTE, storageTexture: fieldStorage },
        { binding: 2, visibility: COMPUTE, storageTexture: fieldStorage },
      ],
    }),
    /** group 2（integrate）: ならした3Dテクスチャを読む */
    fieldSampling: device.createBindGroupLayout({
      label: 'field-sampling',
      entries: [
        { binding: 0, visibility: COMPUTE, texture: field3d },
        { binding: 1, visibility: COMPUTE, texture: field3d },
        { binding: 2, visibility: COMPUTE, sampler: { type: 'filtering' } },
      ],
    }),
    /** group 1（tonemap）: 粒子を加算合成した画像 */
    scene: device.createBindGroupLayout({
      label: 'scene',
      entries: [{ binding: 0, visibility: FRAGMENT, texture: {} }],
    }),
  };
}

export type Pipelines = Awaited<ReturnType<typeof createPipelines>>;

export async function createPipelines(
  device: GPUDevice,
  modules: ShaderModules,
  layouts: BindLayouts,
  canvasFormat: GPUTextureFormat,
) {
  const compute = (label: string, module: GPUShaderModule, entryPoint: string, groups: GPUBindGroupLayout[]) =>
    device.createComputePipelineAsync({
      label,
      layout: device.createPipelineLayout({ bindGroupLayouts: groups }),
      compute: { module, entryPoint },
    });
  const additive: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };

  const [init, splat, fine, coarse, integrate, draw, tonemap] = await Promise.all([
    compute('init', modules.init, 'main', [layouts.params, layouts.particles]),
    compute('splat', modules.splat, 'main', [layouts.params, layouts.particles, layouts.splat]),
    compute('field-fine', modules.field, 'fine', [layouts.params, layouts.particles, layouts.field]),
    compute('field-coarse', modules.field, 'coarse', [layouts.params, layouts.particles, layouts.field]),
    compute('integrate', modules.integrate, 'main', [layouts.params, layouts.particles, layouts.fieldSampling]),
    device.createRenderPipelineAsync({
      label: 'draw',
      layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.params] }),
      vertex: {
        module: modules.draw,
        entryPoint: 'vertexMain',
        // 計算結果のバッファをそのまま頂点バッファとして読み、1粒子につき四角形を1枚描く
        buffers: [
          {
            arrayStride: PARTICLE_STRIDE,
            stepMode: 'instance',
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x4' },
              { shaderLocation: 1, offset: 16, format: 'float32x4' },
            ],
          },
        ],
      },
      fragment: {
        module: modules.draw,
        entryPoint: 'fragmentMain',
        targets: [{ format: SCENE_FORMAT, blend: { color: additive, alpha: additive } }],
      },
      primitive: { topology: 'triangle-strip' },
    }),
    device.createRenderPipelineAsync({
      label: 'tonemap',
      layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.params, layouts.scene] }),
      vertex: { module: modules.tonemap, entryPoint: 'vertexMain' },
      fragment: { module: modules.tonemap, entryPoint: 'fragmentMain', targets: [{ format: canvasFormat }] },
      primitive: { topology: 'triangle-list' },
    }),
  ]);
  return { init, splat, fine, coarse, integrate, draw, tonemap };
}
