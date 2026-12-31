import { PARTICLE_STRIDE } from '../../core/constants';
import { PARTICLE_LIMITS } from '../../core/settings';
import type { DiagnosticLog, LostHandler, SimulationBackend } from '../types';
import { compileModules, createBindLayouts, createPipelines } from './pipelines';
import { WebGpuBackend } from './renderer';
import { WebGpuResources } from './resources';

/** 対応状況を順に確かめながら準備する。使えない時は、理由を log に残して例外を投げる */
export async function createWebGpuBackend(log: DiagnosticLog, onLost: LostHandler): Promise<SimulationBackend> {
  if (!window.isSecureContext) {
    log.fail(
      '安全な接続',
      'このページは http:// で開かれています。',
      'https:// または http://localhost で開いてください。WebGPU は安全な接続でしか使えません。',
    );
  }
  log.pass('安全な接続');

  if (!navigator.gpu) {
    log.fail(
      'ブラウザの WebGPU 対応',
      'このブラウザには WebGPU がありません。',
      'ブラウザと OS を最新版に更新するか、Chrome か Edge の最新版で開いてください。',
    );
  }
  log.pass('ブラウザの WebGPU 対応');

  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) {
    log.fail(
      'GPU の利用',
      'WebGPU で使える GPU が見つかりません。',
      'ブラウザの設定で「ハードウェア アクセラレーション」を有効にし、GPU ドライバーを更新してください。',
    );
  }
  // 古い Chrome には adapter.info がない。表示にしか使わないので、なくても続ける
  const { vendor, architecture, description, isFallbackAdapter }: Partial<GPUAdapterInfo> = adapter.info ?? {};
  const name = description || [vendor, architecture].filter(Boolean).join(' ') || '名称不明の GPU';
  const deviceName = isFallbackAdapter ? `${name}（ソフトウェア描画）` : name;
  log.pass('GPU の利用', deviceName);

  const device = await adapter.requestDevice().catch((error: unknown) => log.fail('デバイスの作成', String(error)));
  log.pass('デバイスの作成');

  try {
    const { modules, reports } = await compileModules(device);
    const failed = reports.filter((report) => report.errors.length > 0);
    if (failed.length > 0) {
      log.fail('シェーダーのコンパイル', failed.map((r) => `${r.name} ${r.errors.join(' / ')}`).join('\n'));
    }
    const layouts = createBindLayouts(device);
    const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
    const pipelines = await createPipelines(device, modules, layouts, canvasFormat).catch((error: unknown) =>
      log.fail('シェーダーのコンパイル', String(error)),
    );
    log.pass('シェーダーのコンパイル', `${reports.length}本`);

    const capacity = Math.min(
      PARTICLE_LIMITS.max.webgpu,
      Math.floor(Math.min(device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize) / PARTICLE_STRIDE),
    );
    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');
    const resources = new WebGpuResources(device, layouts, capacity);
    const error = (await device.popErrorScope()) ?? (await device.popErrorScope());
    if (error) log.fail('GPU メモリの確保', error.message);

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgpu');
    if (!context) log.fail('画面への出力', 'WebGPU の描画先を作れませんでした。');
    context.configure({ device, format: canvasFormat, alphaMode: 'opaque' });
    log.pass('GPU メモリの確保', `最大 ${capacity.toLocaleString('ja-JP')} 粒子`);

    return new WebGpuBackend({
      device,
      deviceName,
      canvas,
      context,
      pipelines,
      resources,
      maxParticles: capacity,
      shaderReports: reports,
      onLost,
    });
  } catch (error) {
    device.destroy();
    throw error;
  }
}
