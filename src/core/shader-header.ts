import {
  COARSE_DIVISOR,
  CORE_SOFTENING,
  DOMAIN_HALF,
  FIELD_GRID,
  FIXED_POINT_SCALE,
  FLOCK_SPEED,
  WORKGROUP_SIZE,
} from './constants';
import { FIELD_TYPES, PARAM_FIELDS } from './params';
import { PRESETS } from './presets';

/** 小数点のない数値も浮動小数のリテラルにする（GLSL は 1 と 1.0 を区別する） */
const float = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value));

const PRESET_CONSTANTS = PRESETS.map((preset) => [`PRESET_${preset.id.toUpperCase()}`, preset.index] as const);

/** 全 WGSL の先頭に付ける定数と uniform の宣言 */
export function wgslHeader(): string {
  const fields = PARAM_FIELDS.map(([name, type]) => `  ${name}: ${FIELD_TYPES[type].wgsl},`);
  return [
    `const GRID = vec3i(${FIELD_GRID.join(', ')});`,
    `const COARSE_DIVISOR = ${COARSE_DIVISOR}i;`,
    `const DOMAIN = vec3f(${DOMAIN_HALF.map(float).join(', ')});`,
    `const CORE_SOFTENING = ${float(CORE_SOFTENING)};`,
    `const FLOCK_SPEED = vec2f(${FLOCK_SPEED.map(float).join(', ')});`,
    `const FIXED_POINT_SCALE = ${float(FIXED_POINT_SCALE)};`,
    `const WORKGROUP_SIZE = ${WORKGROUP_SIZE};`,
    ...PRESET_CONSTANTS.map(([name, index]) => `const ${name} = ${index}u;`),
    'struct Params {',
    ...fields,
    '};',
    '@group(0) @binding(0) var<uniform> params: Params;',
    '',
  ].join('\n');
}

/** 全 GLSL の先頭に付ける宣言。#version は必ず1行目に置く */
export function glslHeader(): string {
  const fields = PARAM_FIELDS.map(([name, type]) => {
    const { glsl, glslSuffix = '' } = FIELD_TYPES[type];
    return `  ${glsl} ${name}${glslSuffix};`;
  });
  return [
    '#version 300 es',
    'precision highp float;',
    'precision highp int;',
    'precision highp sampler2D;',
    'precision highp sampler3D;',
    `const ivec3 GRID = ivec3(${FIELD_GRID.join(', ')});`,
    `const int COARSE_DIVISOR = ${COARSE_DIVISOR};`,
    `const vec3 DOMAIN = vec3(${DOMAIN_HALF.map(float).join(', ')});`,
    `const float CORE_SOFTENING = ${float(CORE_SOFTENING)};`,
    `const vec2 FLOCK_SPEED = vec2(${FLOCK_SPEED.map(float).join(', ')});`,
    ...PRESET_CONSTANTS.map(([name, index]) => `const uint ${name} = ${index}u;`),
    'layout(std140) uniform Params {',
    ...fields,
    '} params;',
    '',
  ].join('\n');
}
