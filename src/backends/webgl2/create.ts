import { PARTICLE_LIMITS } from '../../core/settings';
import type { DiagnosticLog, LostHandler, SimulationBackend } from '../types';
import { compilePrograms } from './programs';
import { WebGl2Backend } from './renderer';
import { WebGl2Resources } from './resources';

/** "ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x7D51) Direct3D11 ..., D3D11)" から GPU の名前だけを取り出す */
function shortenRenderer(renderer: string): string {
  const inner = /^ANGLE \([^,]*, (.+)\)$/.exec(renderer)?.[1] ?? renderer;
  return inner.replace(/ \(0x[0-9a-f]+\).*$| Direct3D\d.*$|, (?:D3D|OpenGL|Unspecified).*$/i, '').trim();
}

/** 対応状況を順に確かめながら準備する。使えない時は、理由を log に残して例外を投げる */
export async function createWebGl2Backend(log: DiagnosticLog, onLost: LostHandler): Promise<SimulationBackend> {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!gl) {
    log.fail(
      'ブラウザの WebGL2 対応',
      'WebGL2 を開始できません。',
      'ブラウザを最新版に更新し、設定で「ハードウェア アクセラレーション」を有効にしてください。',
    );
  }
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const deviceName = shortenRenderer(
    String(gl.getParameter(debugInfo ? debugInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
  );
  log.pass('ブラウザの WebGL2 対応', deviceName);

  if (!gl.getExtension('EXT_color_buffer_float')) {
    log.fail(
      '小数を扱うテクスチャへの描画',
      'この GPU は EXT_color_buffer_float に対応していません。',
      '別の PC かスマートフォンで開いてください。',
    );
  }
  const canBlendFloat32 = gl.getExtension('EXT_float_blend') !== null;
  log.pass('小数を扱うテクスチャへの描画');

  const { programs, reports } = await compilePrograms(gl);
  const failed = reports.filter((report) => report.errors.length > 0);
  if (failed.length > 0) {
    log.fail('シェーダーのコンパイル', failed.map((r) => `${r.name} ${r.errors.join(' / ')}`).join('\n'));
  }
  log.pass('シェーダーのコンパイル', `${reports.length}本`);

  let resources: WebGl2Resources;
  try {
    resources = new WebGl2Resources(gl, PARTICLE_LIMITS.max.webgl2, canBlendFloat32);
  } catch (error) {
    log.fail('GPU メモリの確保', error instanceof Error ? error.message : String(error));
  }
  const code = gl.getError();
  if (code !== gl.NO_ERROR) log.fail('GPU メモリの確保', `GL エラー 0x${code.toString(16)}`);
  log.pass('GPU メモリの確保', `最大 ${PARTICLE_LIMITS.max.webgl2.toLocaleString('ja-JP')} 粒子`);

  return new WebGl2Backend({ gl, canvas, deviceName, programs, resources, shaderReports: reports, onLost });
}
