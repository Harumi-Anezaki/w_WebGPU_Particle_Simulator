struct Particle {
  pos: vec4f, // xyz: 位置、w: 残りの寿命（1 → 0）
  vel: vec4f, // xyz: 速度、w: 粒子ごとに固定の乱数 [0, 1)
};

const TAU = 6.2831853;

// 銀河プリセットでは、5個に2個の粒子が核 B に属する
fn belongsToCoreB(id: u32) -> bool {
  return id % 5u >= 3u;
}

// PCG3D ハッシュ（Jarzynski & Olano, "Hash Functions for GPU Rendering", 2020）
fn hash3(seed: vec3u) -> vec3u {
  var v = seed * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}

// [0, 1) の乱数を3つ返す。上位24ビットだけを使い、f32 へ誤差なく変換する（WebGL2 版と同じ値になる）
fn random3(seed: vec3u) -> vec3f {
  return vec3f(hash3(seed) >> vec3u(8u)) / 16777216.0;
}
