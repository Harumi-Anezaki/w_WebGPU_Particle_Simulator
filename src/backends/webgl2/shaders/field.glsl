uniform sampler2D atlas;
// 書き込み先の3Dテクスチャの、何枚目の面か
uniform int layer;
out vec4 outField;

// 平均的な混み具合が 1 になるよう割り、粒子数を変えても同じ動きになるようにする
float normalization() {
  return float(GRID.x * GRID.y * GRID.z) / float(params.count);
}

vec4 readCell(ivec3 position) {
  ivec3 c = clamp(position, ivec3(0), GRID - 1);
  return texelFetch(atlas, ivec2(c.x, c.y + GRID.y * c.z), 0);
}
