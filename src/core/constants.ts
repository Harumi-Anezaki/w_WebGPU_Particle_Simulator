/**
 * CPU とシェーダーの両方で使う定数の正本。
 * WGSL / GLSL へは shader-header.ts が書き出すので、シェーダー側に同じ値を直書きしない。
 */

/** 群衆プリセットで使うマス目の数。1マスが立方体になるよう DOMAIN_HALF と比率をそろえる */
export const FIELD_GRID = [64, 32, 32] as const;

/** 粗いマス目は、細かいマス目をこの数ずつまとめて作る */
export const COARSE_DIVISOR = 4;

/** 流体・群衆プリセットの粒子が動く範囲（原点からの距離） */
export const DOMAIN_HALF = [2.2, 1.1, 1.1] as const;

/** 銀河の核の近くで引力が発散しないようにする長さ */
export const CORE_SOFTENING = 0.06;

/** 群衆の粒子の、最も遅い速さと最も速い速さ */
export const FLOCK_SPEED = [0.16, 0.85] as const;

/** 1粒子のバイト数。位置 vec4 + 速度 vec4 */
export const PARTICLE_STRIDE = 32;

/** Compute Shader のワークグループの大きさ */
export const WORKGROUP_SIZE = 64;

/** マス目に速度を足し込む時の固定小数点の倍率（WebGPU の atomic は整数のみのため） */
export const FIXED_POINT_SCALE = 256;
