import { glslHeader } from '../../core/shader-header';
import type { ShaderReport } from '../types';
import common from './shaders/common.glsl?raw';
import discardFrag from './shaders/discard.frag.glsl?raw';
import drawFrag from './shaders/draw.frag.glsl?raw';
import drawVert from './shaders/draw.vert.glsl?raw';
import coarseFrag from './shaders/field-coarse.frag.glsl?raw';
import fineFrag from './shaders/field-fine.frag.glsl?raw';
import field from './shaders/field.glsl?raw';
import fullscreenVert from './shaders/fullscreen.vert.glsl?raw';
import initVert from './shaders/init.vert.glsl?raw';
import integrateVert from './shaders/integrate.vert.glsl?raw';
import noise from './shaders/noise.glsl?raw';
import spawn from './shaders/spawn.glsl?raw';
import splatFrag from './shaders/splat.frag.glsl?raw';
import splatVert from './shaders/splat.vert.glsl?raw';
import tonemapFrag from './shaders/tonemap.frag.glsl?raw';

interface ProgramSource {
  readonly vertex: readonly string[];
  readonly fragment: readonly string[];
  /** 指定すると、頂点シェーダーの出力をバッファへ書き出す（Transform Feedback） */
  readonly feedback?: readonly string[];
}

const FEEDBACK = ['outPos', 'outVel'] as const;

const PROGRAM_SOURCES = {
  init: { vertex: [common, spawn, initVert], fragment: [discardFrag], feedback: FEEDBACK },
  splat: { vertex: [splatVert], fragment: [splatFrag] },
  fine: { vertex: [fullscreenVert], fragment: [field, fineFrag] },
  coarse: { vertex: [fullscreenVert], fragment: [field, coarseFrag] },
  integrate: { vertex: [common, spawn, noise, integrateVert], fragment: [discardFrag], feedback: FEEDBACK },
  draw: { vertex: [common, drawVert], fragment: [drawFrag] },
  tonemap: { vertex: [fullscreenVert], fragment: [common, tonemapFrag] },
} as const satisfies Record<string, ProgramSource>;

type ProgramName = keyof typeof PROGRAM_SOURCES;
export type Programs = Record<ProgramName, WebGLProgram>;

/** uniform ブロック Params を割り当てる番号 */
export const PARAMS_BINDING = 0;

const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 4));

/** 全 GLSL をコンパイル・リンクし、結果を報告として返す。エラーがあっても例外は投げない */
export async function compilePrograms(
  gl: WebGL2RenderingContext,
): Promise<{ programs: Programs; reports: ShaderReport[] }> {
  const header = glslHeader();
  const names = Object.keys(PROGRAM_SOURCES) as ProgramName[];

  // 先に全部のコンパイルを依頼し、後でまとめて結果を見る。1本ずつ待つより速い
  const pending = names.map((name) => {
    const source: ProgramSource = PROGRAM_SOURCES[name];
    const program = gl.createProgram();
    const attach = (type: GLenum, parts: readonly string[]): WebGLShader => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, [header, ...parts].join('\n'));
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      return shader;
    };
    const vertex = attach(gl.VERTEX_SHADER, source.vertex);
    const fragment = attach(gl.FRAGMENT_SHADER, source.fragment);
    if (source.feedback) gl.transformFeedbackVaryings(program, source.feedback, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(program);
    return { name, program, vertex, fragment };
  });

  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  if (parallel) {
    const isDone = ({ program }: { program: WebGLProgram }): boolean =>
      gl.isContextLost() || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) === true;
    while (!pending.every(isDone)) await nextTask();
  }

  const reports = pending.map(({ name, program, vertex, fragment }): ShaderReport => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const collect = (stage: string, succeeded: boolean, log: string | null): void => {
      const message = log?.trim() ?? '';
      if (!succeeded) errors.push(`${stage}: ${message || '原因不明のエラー'}`);
      else if (message) warnings.push(`${stage}: ${message}`);
    };
    collect('頂点', gl.getShaderParameter(vertex, gl.COMPILE_STATUS) === true, gl.getShaderInfoLog(vertex));
    collect('フラグメント', gl.getShaderParameter(fragment, gl.COMPILE_STATUS) === true, gl.getShaderInfoLog(fragment));
    const linked = gl.getProgramParameter(program, gl.LINK_STATUS) === true;
    collect('リンク', linked, gl.getProgramInfoLog(program));
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    if (linked) {
      const block = gl.getUniformBlockIndex(program, 'Params');
      if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, block, PARAMS_BINDING);
    }
    return { name: `${name}.glsl`, errors, warnings };
  });

  const programs = Object.fromEntries(pending.map(({ name, program }) => [name, program])) as Programs;
  return { programs, reports };
}
