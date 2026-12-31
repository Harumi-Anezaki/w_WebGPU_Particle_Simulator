@group(1) @binding(0) var sceneTexture: texture_2d<f32>;

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  // 画面全体を覆う1枚の三角形
  return vec4f(f32((index << 1u) & 2u) * 2.0 - 1.0, f32(index & 2u) * 2.0 - 1.0, 0.0, 1.0);
}

fn encodeSrgb(color: vec3f) -> vec3f {
  let low = color * 12.92;
  let high = 1.055 * pow(max(color, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055;
  return select(high, low, color <= vec3f(0.0031308));
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let scene = textureLoad(sceneTexture, vec2i(position.xy), 0).rgb;
  let centered = position.xy / vec2f(textureDimensions(sceneTexture)) - 0.5;
  let backdrop = params.background.rgb * (1.0 - 1.1 * dot(centered, centered));
  // 明るさを 0〜1 に圧縮し、粒子が密集した場所の白つぶれを防ぐ
  let mapped = 1.0 - exp(-(scene + backdrop));
  // 暗いグラデーションの縞模様を、1階調未満のノイズで目立たなくする
  let dither = (random3(vec3u(vec2u(position.xy), params.frame)).x - 0.5) / 255.0;
  return vec4f(encodeSrgb(mapped) + dither, 1.0);
}
