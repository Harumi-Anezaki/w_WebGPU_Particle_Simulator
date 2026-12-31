// 格子点ごとに決まる乱数の勾配ベクトル
vec3 latticeGradient(ivec3 cell) {
  return random3(uvec3(cell)) * 2.0 - 1.0;
}

// 勾配ノイズ f の解析的な勾配。
//   f(x) = Σ w(x) * dot(g, x - corner)
//   ∇f   = Σ w(x) * g + ∇w(x) * dot(g, x - corner)
// w は5次の補間関数の積で、2階微分まで連続なので流れに継ぎ目が出ない。
vec3 noiseGradient(vec3 x) {
  vec3 base = floor(x);
  vec3 f = x - base;
  vec3 fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec3 slope = 30.0 * f * f * (f * (f - 2.0) + 1.0);

  vec3 gradient = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec3 corner = vec3(float(i & 1), float((i >> 1) & 1), float(i >> 2));
    vec3 g = latticeGradient(ivec3(base) + ivec3(corner));
    vec3 w = mix(1.0 - fade, fade, corner);
    vec3 dw = slope * (corner * 2.0 - 1.0);
    float value = dot(g, f - corner);
    gradient += g * (w.x * w.y * w.z)
      + value * vec3(dw.x * w.y * w.z, w.x * dw.y * w.z, w.x * w.y * dw.z);
  }
  return gradient;
}

// 2つのノイズの勾配の外積。∇a × ∇b = ∇ × (a∇b) なので発散がゼロになり、粒子が一か所に溜まらない
vec3 curlNoise(vec3 x, float drift) {
  vec3 a = noiseGradient(x + vec3(0.0, drift, 0.0));
  vec3 b = noiseGradient(x + vec3(31.4, -17.7, 5.3 + drift));
  return cross(a, b);
}
