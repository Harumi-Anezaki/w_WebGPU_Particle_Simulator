import { PARTICLE_STRIDE } from '../../core/constants';
import type { SimulationParams } from '../../core/params';
import { PARTICLE_LIMITS } from '../../core/settings';
import type { LostHandler, ShaderReport, SimulationBackend } from '../types';
import type { Programs } from './programs';
import type { FieldTarget, WebGl2Resources } from './resources';

interface WebGl2BackendInit {
  readonly gl: WebGL2RenderingContext;
  readonly deviceName: string;
  readonly canvas: HTMLCanvasElement;
  readonly programs: Programs;
  readonly resources: WebGl2Resources;
  readonly shaderReports: readonly ShaderReport[];
  readonly onLost: LostHandler;
}

interface PendingFrame {
  readonly sync: WebGLSync;
  readonly submittedAt: number;
}

/** GPU の完了を確かめる間隔 */
const POLL_MS = 2;

/**
 * Compute Shader のない環境向けの実装。
 * 粒子の更新は頂点シェーダー + Transform Feedback、マス目への集計は加算ブレンドで行う。
 * 準備は create.ts が行う。
 */
export class WebGl2Backend implements SimulationBackend {
  readonly kind = 'webgl2';
  readonly deviceName: string;
  readonly canvas: HTMLCanvasElement;
  readonly maxParticles = PARTICLE_LIMITS.max.webgl2;
  readonly maxTextureSize: number;
  readonly shaderReports: readonly ShaderReport[];
  readonly runtimeErrors: string[] = [];
  gpuLatencyMs = 0;

  readonly #gl: WebGL2RenderingContext;
  readonly #programs: Programs;
  readonly #resources: WebGl2Resources;
  readonly #layerLocations: { fine: WebGLUniformLocation | null; coarse: WebGLUniformLocation | null };
  readonly #pending: PendingFrame[] = [];
  /** 最新の粒子が入っている側（0 か 1） */
  #current: 0 | 1 = 0;
  #polling = false;
  readonly #onContextLost: (event: Event) => void;

  constructor(init: WebGl2BackendInit) {
    const { gl, canvas, programs } = init;
    this.#gl = gl;
    this.canvas = canvas;
    this.deviceName = init.deviceName;
    this.#programs = programs;
    this.#resources = init.resources;
    this.shaderReports = init.shaderReports;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.#onContextLost = (event) => {
      event.preventDefault();
      init.onLost();
    };
    canvas.addEventListener('webglcontextlost', this.#onContextLost);

    gl.useProgram(programs.integrate);
    gl.uniform1i(gl.getUniformLocation(programs.integrate, 'fineField'), 0);
    gl.uniform1i(gl.getUniformLocation(programs.integrate, 'coarseField'), 1);
    this.#layerLocations = {
      fine: gl.getUniformLocation(programs.fine, 'layer'),
      coarse: gl.getUniformLocation(programs.coarse, 'layer'),
    };
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  get pendingFrames(): number {
    return this.#pending.length;
  }

  resize(width: number, height: number): void {
    this.canvas.width = width;
    this.canvas.height = height;
    this.#resources.resizeScene(width, height);
  }

  spawn(params: SimulationParams, start: number, end: number): void {
    params.setUint('rangeStart', start);
    params.setUint('rangeEnd', end);
    this.#resources.uploadParams(params.bytes);
    this.#runFeedback(this.#programs.init, this.#resources.emptyArray, this.#current, start, end - start);
  }

  renderFrame(params: SimulationParams, count: number, usesField: boolean): void {
    this.#resources.uploadParams(params.bytes);
    if (usesField) this.#accumulateField(count);
    this.#integrate(count);
    this.#draw(count);
    this.#trackCompletion();
  }

  async readParticles(count: number): Promise<Float32Array> {
    const gl = this.#gl;
    const values = new Float32Array((count * PARTICLE_STRIDE) / Float32Array.BYTES_PER_ELEMENT);
    gl.bindBuffer(gl.COPY_READ_BUFFER, this.#resources.particles[this.#current]);
    gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, values);
    gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    const code = gl.getError();
    if (code !== gl.NO_ERROR) this.runtimeErrors.push(`GL エラー 0x${code.toString(16)}`);
    return values;
  }

  destroy(): void {
    this.canvas.removeEventListener('webglcontextlost', this.#onContextLost);
    this.#gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }

  /** 頂点シェーダーの出力を、particles[output] の offset 番目以降へ書き出す */
  #runFeedback(
    program: WebGLProgram,
    input: WebGLVertexArrayObject,
    output: 0 | 1,
    offset: number,
    count: number,
  ): void {
    const gl = this.#gl;
    const { particles, feedback } = this.#resources;
    gl.useProgram(program);
    gl.bindVertexArray(input);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
    gl.bindBufferRange(
      gl.TRANSFORM_FEEDBACK_BUFFER,
      0,
      particles[output],
      offset * PARTICLE_STRIDE,
      count * PARTICLE_STRIDE,
    );
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    // 次のパスで頂点として読めるよう、書き出し先の結び付きを必ず外す
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.bindVertexArray(null);
  }

  /** 粒子をマス目へ足し込み、ならした3Dテクスチャを作る */
  #accumulateField(count: number): void {
    const gl = this.#gl;
    const { atlas, pointArrays, emptyArray, fine, coarse } = this.#resources;
    gl.bindFramebuffer(gl.FRAMEBUFFER, atlas.framebuffer);
    gl.viewport(0, 0, atlas.width, atlas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.useProgram(this.#programs.splat);
    gl.bindVertexArray(pointArrays[this.#current]);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.disable(gl.BLEND);

    gl.bindVertexArray(emptyArray);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    this.#resolveField(this.#programs.fine, this.#layerLocations.fine, fine);
    this.#resolveField(this.#programs.coarse, this.#layerLocations.coarse, coarse);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  #resolveField(program: WebGLProgram, layerLocation: WebGLUniformLocation | null, target: FieldTarget): void {
    const gl = this.#gl;
    gl.useProgram(program);
    gl.viewport(0, 0, target.width, target.height);
    target.layers.forEach((framebuffer, layer) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.uniform1i(layerLocation, layer);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
  }

  /** 全粒子の位置と速度を更新し、読む側と書く側を交換する */
  #integrate(count: number): void {
    const gl = this.#gl;
    const { fine, coarse, pointArrays } = this.#resources;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, fine.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, coarse.texture);

    const output = this.#current === 0 ? 1 : 0;
    this.#runFeedback(this.#programs.integrate, pointArrays[this.#current], output, 0, count);
    this.#current = output;

    gl.bindTexture(gl.TEXTURE_3D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, null);
  }

  /** 粒子を加算合成し、画面用の明るさに変換する */
  #draw(count: number): void {
    const gl = this.#gl;
    const { scene, instanceArrays, emptyArray } = this.#resources;
    gl.viewport(0, 0, scene.width, scene.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.useProgram(this.#programs.draw);
    gl.bindVertexArray(instanceArrays[this.#current]);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.#programs.tonemap);
    gl.bindVertexArray(emptyArray);
    gl.bindTexture(gl.TEXTURE_2D, scene.texture);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
  }

  #trackCompletion(): void {
    const gl = this.#gl;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) return;
    this.#pending.push({ sync, submittedAt: performance.now() });
    if (!this.#polling) this.#poll();
  }

  /** 送った順に完了を確かめる。待ち合わせで画面を止めないよう、短い間隔で見に行く */
  readonly #poll = (): void => {
    const gl = this.#gl;
    let next = this.#pending[0];
    while (next && (gl.isContextLost() || gl.getSyncParameter(next.sync, gl.SYNC_STATUS) === gl.SIGNALED)) {
      this.gpuLatencyMs = performance.now() - next.submittedAt;
      gl.deleteSync(next.sync);
      this.#pending.shift();
      next = this.#pending[0];
    }
    this.#polling = next !== undefined;
    if (this.#polling) setTimeout(this.#poll, POLL_MS);
  };
}
