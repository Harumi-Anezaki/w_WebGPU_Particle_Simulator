import { COARSE_DIVISOR, FIELD_GRID, PARTICLE_STRIDE } from '../../core/constants';
import { PARAMS_BYTE_LENGTH } from '../../core/params';
import { PARAMS_BINDING } from './programs';

const [GRID_X, GRID_Y, GRID_Z] = FIELD_GRID;

type Pair<T> = readonly [T, T];

export interface RenderTarget {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
}

/** 3Dテクスチャ。WebGL2 は一度に1面ずつしか描けないので、面の数だけ描画先を持つ */
export interface FieldTarget {
  readonly texture: WebGLTexture;
  readonly layers: readonly WebGLFramebuffer[];
  readonly width: number;
  readonly height: number;
}

/** GPU 上のバッファ・テクスチャと、頂点の読み方 */
export class WebGl2Resources {
  /** 粒子の位置と速度。読む側と書く側を毎フレーム交換する（Ping-Pong） */
  readonly particles: Pair<WebGLBuffer>;
  /** 1粒子を1頂点として読む（計算用） */
  readonly pointArrays: Pair<WebGLVertexArrayObject>;
  /** 1粒子を1インスタンスとして読む（描画用） */
  readonly instanceArrays: Pair<WebGLVertexArrayObject>;
  readonly emptyArray: WebGLVertexArrayObject;
  readonly feedback: WebGLTransformFeedback;
  /** マス目への集計先。z ごとの面を縦に並べた1枚の画像 */
  readonly atlas: RenderTarget;
  readonly fine: FieldTarget;
  readonly coarse: FieldTarget;
  scene!: RenderTarget;

  readonly #gl: WebGL2RenderingContext;
  readonly #params: WebGLBuffer;

  constructor(gl: WebGL2RenderingContext, capacity: number, canBlendFloat32: boolean) {
    this.#gl = gl;
    this.#params = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.#params);
    gl.bufferData(gl.UNIFORM_BUFFER, PARAMS_BYTE_LENGTH, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, PARAMS_BINDING, this.#params);

    const particleBuffer = (): WebGLBuffer => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, capacity * PARTICLE_STRIDE, gl.DYNAMIC_COPY);
      return buffer;
    };
    this.particles = [particleBuffer(), particleBuffer()];
    const [a, b] = this.particles;
    this.pointArrays = [this.#createArray(a, 0), this.#createArray(b, 0)];
    this.instanceArrays = [this.#createArray(a, 1), this.#createArray(b, 1)];
    this.emptyArray = gl.createVertexArray();
    // 書き出し先のバッファが他の用途で結び付いていると、Transform Feedback はエラーになる
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.feedback = gl.createTransformFeedback();

    // 16ビットでは粒子が集中したマスの端数が落ちるので、可能なら32ビットで集計する
    this.atlas = this.#createTarget(canBlendFloat32 ? gl.RGBA32F : gl.RGBA16F, GRID_X, GRID_Y * GRID_Z);
    this.fine = this.#createField(1);
    this.coarse = this.#createField(COARSE_DIVISOR);
  }

  uploadParams(bytes: ArrayBuffer): void {
    const gl = this.#gl;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.#params);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, bytes);
  }

  /** 画面の大きさに合わせて、加算合成用の画像を作り直す */
  resizeScene(width: number, height: number): void {
    const gl = this.#gl;
    if (this.scene) {
      gl.deleteTexture(this.scene.texture);
      gl.deleteFramebuffer(this.scene.framebuffer);
    }
    this.scene = this.#createTarget(gl.RGBA16F, width, height);
  }

  #createArray(buffer: WebGLBuffer, divisor: number): WebGLVertexArrayObject {
    const gl = this.#gl;
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const location of [0, 1]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 4, gl.FLOAT, false, PARTICLE_STRIDE, location * 16);
      gl.vertexAttribDivisor(location, divisor);
    }
    gl.bindVertexArray(null);
    return array;
  }

  #createTarget(format: GLenum, width: number, height: number): RenderTarget {
    const gl = this.#gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const framebuffer = this.#createFramebuffer(() =>
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0),
    );
    return { texture, framebuffer, width, height };
  }

  #createField(divisor: number): FieldTarget {
    const gl = this.#gl;
    const [width, height, depth] = [GRID_X / divisor, GRID_Y / divisor, GRID_Z / divisor];
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, texture);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, width, height, depth);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
      gl.texParameteri(gl.TEXTURE_3D, wrap, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_3D, null);
    const layers = Array.from({ length: depth }, (_, layer) =>
      this.#createFramebuffer(() =>
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture, 0, layer),
      ),
    );
    return { texture, layers, width, height };
  }

  #createFramebuffer(attach: () => void): WebGLFramebuffer {
    const gl = this.#gl;
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    attach();
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(`描画先のテクスチャを使えません（0x${status.toString(16)}）`);
    }
    return framebuffer;
  }
}
