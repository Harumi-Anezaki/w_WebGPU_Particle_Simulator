// 格子点ごとに決まる乱数の勾配ベクトル
fn latticeGradient(cell: vec3i) -> vec3f {
  return random3(vec3u(cell)) * 2.0 - 1.0;
}

// 勾配ノイズ f の解析的な勾配。
//   f(x) = Σ w(x) * dot(g, x - corner)
//   ∇f   = Σ w(x) * g + ∇w(x) * dot(g, x - corner)
// w は5次の補間関数の積で、2階微分まで連続なので流れに継ぎ目が出ない。
fn noiseGradient(x: vec3f) -> vec3f {
  let base = floor(x);
  let f = x - base;
  let fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let slope = 30.0 * f * f * (f * (f - 2.0) + 1.0);

  var gradient = vec3f(0.0);
  for (var i = 0u; i < 8u; i++) {
    let corner = vec3f(f32(i & 1u), f32((i >> 1u) & 1u), f32(i >> 2u));
    let g = latticeGradient(vec3i(base) + vec3i(corner));
    let w = mix(1.0 - fade, fade, corner);
    let dw = slope * (corner * 2.0 - 1.0);
    let value = dot(g, f - corner);
    gradient += g * (w.x * w.y * w.z)
      + value * vec3f(dw.x * w.y * w.z, w.x * dw.y * w.z, w.x * w.y * dw.z);
  }
  return gradient;
}

// 2つのノイズの勾配の外積。∇a × ∇b = ∇ × (a∇b) なので発散がゼロになり、粒子が一か所に溜まらない
fn curlNoise(x: vec3f, drift: f32) -> vec3f {
  let a = noiseGradient(x + vec3f(0.0, drift, 0.0));
  let b = noiseGradient(x + vec3f(31.4, -17.7, 5.3 + drift));
  return cross(a, b);
}
