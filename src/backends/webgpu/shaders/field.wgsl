@group(2) @binding(0) var<storage, read> cells: array<i32>;
@group(2) @binding(1) var fineOutput: texture_storage_3d<rgba16float, write>;
@group(2) @binding(2) var coarseOutput: texture_storage_3d<rgba16float, write>;

// 平均的な混み具合が 1 になるよう割り、粒子数を変えても同じ動きになるようにする
fn normalization() -> f32 {
  return f32(GRID.x * GRID.y * GRID.z) / f32(params.count);
}

fn readCell(position: vec3i) -> vec4f {
  let c = clamp(position, vec3i(0), GRID - 1);
  let base = 4 * (c.x + GRID.x * (c.y + GRID.y * c.z));
  return vec4f(vec4i(cells[base], cells[base + 1], cells[base + 2], cells[base + 3])) / FIXED_POINT_SCALE;
}

// 周囲 3×3×3 マスの加重平均でならす
@compute @workgroup_size(4, 4, 4)
fn fine(@builtin(global_invocation_id) gid: vec3u) {
  var sum = vec4f(0.0);
  for (var z = -1; z <= 1; z++) {
    for (var y = -1; y <= 1; y++) {
      for (var x = -1; x <= 1; x++) {
        let weight = f32((2 - abs(x)) * (2 - abs(y)) * (2 - abs(z))) / 64.0;
        sum += weight * readCell(vec3i(gid) + vec3i(x, y, z));
      }
    }
  }
  textureStore(fineOutput, gid, sum * normalization());
}

// 4×4×4 マスをまとめ、離れた場所の混み具合を調べるための粗い値を作る
@compute @workgroup_size(4, 4, 4)
fn coarse(@builtin(global_invocation_id) gid: vec3u) {
  var sum = vec4f(0.0);
  for (var z = 0; z < COARSE_DIVISOR; z++) {
    for (var y = 0; y < COARSE_DIVISOR; y++) {
      for (var x = 0; x < COARSE_DIVISOR; x++) {
        sum += readCell(vec3i(gid) * COARSE_DIVISOR + vec3i(x, y, z));
      }
    }
  }
  let blockSize = f32(COARSE_DIVISOR * COARSE_DIVISOR * COARSE_DIVISOR);
  textureStore(coarseOutput, gid, sum / blockSize * normalization());
}
