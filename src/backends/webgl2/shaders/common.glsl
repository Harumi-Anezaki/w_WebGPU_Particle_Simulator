struct Particle {
  vec4 pos; // xyz: 位置、w: 残りの寿命（1 → 0）
  vec4 vel; // xyz: 速度、w: 粒子ごとに固定の乱数 [0, 1)
};

const float TAU = 6.2831853;

// 銀河プリセットでは、5個に2個の粒子が核 B に属する
bool belongsToCoreB(uint id) {
  return id % 5u >= 3u;
}

// PCG3D ハッシュ（Jarzynski & Olano, "Hash Functions for GPU Rendering", 2020）
uvec3 hash3(uvec3 seed) {
  uvec3 v = seed * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}

// [0, 1) の乱数を3つ返す。上位24ビットだけを使い、float へ誤差なく変換する（WebGPU 版と同じ値になる）
vec3 random3(uvec3 seed) {
  return vec3(hash3(seed) >> 8u) / 16777216.0;
}
