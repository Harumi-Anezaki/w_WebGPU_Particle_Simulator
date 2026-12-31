/**
 * シェーダーへ毎フレーム渡す uniform の並びの正本。
 * この表から WGSL の struct と GLSL の std140 ブロックの両方を作るため、並びが食い違うことはない。
 */

type FieldType = 'f32' | 'u32' | 'vec4f' | 'mat4x4f' | 'vec4f[4]';

/** スカラーは4個ずつまとめて vec4 の境界にそろえる */
export const PARAM_FIELDS = [
  ['viewProj', 'mat4x4f'],

  ['count', 'u32'],
  ['preset', 'u32'],
  ['frame', 'u32'],
  ['substeps', 'u32'],

  /** 初期配置する粒子の範囲 [rangeStart, rangeEnd) */
  ['rangeStart', 'u32'],
  ['rangeEnd', 'u32'],
  ['dt', 'f32'],
  ['time', 'f32'],

  ['attraction', 'f32'],
  ['aspect', 'f32'],
  ['pointRadius', 'f32'],
  ['exposure', 'f32'],

  /** xyz: カーソルの位置、w: 力の強さ（正は引力、負は斥力） */
  ['pointer', 'vec4f'],
  /** xyz: 銀河の核の位置、w: 重力の強さ */
  ['coreA', 'vec4f'],
  ['coreB', 'vec4f'],
  /** xyz: 核の速度 */
  ['coreAVelocity', 'vec4f'],
  ['coreBVelocity', 'vec4f'],
  /** xyz: 円盤の回転軸、w: 円盤の半径 */
  ['discA', 'vec4f'],
  ['discB', 'vec4f'],

  /** 遅い粒子から速い粒子への配色（線形色空間） */
  ['colors', 'vec4f[4]'],
  /** rgb: 背景色、w: 1ピクセルの大きさ（画面の高さを 2 とした値） */
  ['background', 'vec4f'],
] as const satisfies ReadonlyArray<readonly [string, FieldType]>;

type Field = (typeof PARAM_FIELDS)[number];
type NameOf<T extends FieldType> = Extract<Field, readonly [string, T]>[0];

/** WGSL の uniform と GLSL の std140 で共通する大きさと境界 */
export const FIELD_TYPES: Record<
  FieldType,
  { size: number; align: number; wgsl: string; glsl: string; glslSuffix?: string }
> = {
  f32: { size: 4, align: 4, wgsl: 'f32', glsl: 'float' },
  u32: { size: 4, align: 4, wgsl: 'u32', glsl: 'uint' },
  vec4f: { size: 16, align: 16, wgsl: 'vec4f', glsl: 'vec4' },
  mat4x4f: { size: 64, align: 16, wgsl: 'mat4x4f', glsl: 'mat4' },
  'vec4f[4]': { size: 64, align: 16, wgsl: 'array<vec4f, 4>', glsl: 'vec4', glslSuffix: '[4]' },
};

function computeLayout() {
  const offsets = {} as Record<Field[0], number>;
  let cursor = 0;
  for (const [name, type] of PARAM_FIELDS) {
    const { size, align } = FIELD_TYPES[type];
    cursor = Math.ceil(cursor / align) * align;
    offsets[name] = cursor;
    cursor += size;
  }
  return { offsets, byteLength: Math.ceil(cursor / 16) * 16 };
}

const LAYOUT = computeLayout();

export const PARAMS_BYTE_LENGTH = LAYOUT.byteLength;

/** uniform の中身を CPU 側で組み立てる入れ物。1つを使い回し、毎フレームの確保を避ける */
export class SimulationParams {
  readonly bytes = new ArrayBuffer(PARAMS_BYTE_LENGTH);
  readonly #floats = new Float32Array(this.bytes);
  readonly #uints = new Uint32Array(this.bytes);

  setUint(name: NameOf<'u32'>, value: number): void {
    this.#uints[LAYOUT.offsets[name] / 4] = value;
  }

  setFloat(name: NameOf<'f32'>, value: number): void {
    this.#floats[LAYOUT.offsets[name] / 4] = value;
  }

  setVector(name: NameOf<'vec4f'>, x: number, y: number, z: number, w: number): void {
    const index = LAYOUT.offsets[name] / 4;
    this.#floats[index] = x;
    this.#floats[index + 1] = y;
    this.#floats[index + 2] = z;
    this.#floats[index + 3] = w;
  }

  setArray(name: NameOf<'mat4x4f' | 'vec4f[4]'>, values: ArrayLike<number>): void {
    this.#floats.set(values, LAYOUT.offsets[name] / 4);
  }
}
