uniform sampler2D scene;
out vec4 outColor;

vec3 encodeSrgb(vec3 color) {
  vec3 low = color * 12.92;
  vec3 high = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, vec3(lessThanEqual(color, vec3(0.0031308))));
}

void main() {
  vec3 light = texelFetch(scene, ivec2(gl_FragCoord.xy), 0).rgb;
  vec2 centered = gl_FragCoord.xy / vec2(textureSize(scene, 0)) - 0.5;
  vec3 backdrop = params.background.rgb * (1.0 - 1.1 * dot(centered, centered));
  // 明るさを 0〜1 に圧縮し、粒子が密集した場所の白つぶれを防ぐ
  vec3 mapped = 1.0 - exp(-(light + backdrop));
  // 暗いグラデーションの縞模様を、1階調未満のノイズで目立たなくする
  float dither = (random3(uvec3(uvec2(gl_FragCoord.xy), params.frame)).x - 0.5) / 255.0;
  outColor = vec4(encodeSrgb(mapped) + dither, 1.0);
}
