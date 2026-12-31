struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) corner: vec2f,
  @location(1) @interpolate(flat) color: vec3f,
};

// 配色のどこを使うかを 0〜1 で決める。銀河は核に近いほど、それ以外は速いほど明るい側になる
fn colorPosition(id: u32, pos: vec4f, vel: vec4f) -> f32 {
  let speed = length(vel.xyz);
  let variation = (vel.w - 0.5) * 0.14;
  switch params.preset {
    case PRESET_GALAXY: {
      let d = min(distance(pos.xyz, params.coreA.xyz), distance(pos.xyz, params.coreB.xyz));
      return exp(-d * 3.4) * 0.95 + select(0.02, 0.2, belongsToCoreB(id)) + variation;
    }
    case PRESET_FLOW: { return speed * 1.5 + f32(id % 3u) * 0.1 + variation; }
    default: { return (speed - FLOCK_SPEED.x) * 1.35 + variation; }
  }
}

fn themeColor(position: f32) -> vec3f {
  let scaled = clamp(position, 0.0, 1.0) * 3.0;
  let index = u32(min(scaled, 2.0));
  return mix(params.colors[index].rgb, params.colors[index + 1u].rgb, scaled - f32(index));
}

@vertex
fn vertexMain(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) id: u32,
  @location(0) pos: vec4f,
  @location(1) vel: vec4f,
) -> VertexOutput {
  var out: VertexOutput;
  out.corner = vec2f(f32(vertexIndex & 1u), f32(vertexIndex >> 1u)) * 2.0 - 1.0;

  let clip = params.viewProj * vec4f(pos.xyz, 1.0);
  if (clip.w < 0.2) {
    // カメラの直前と後ろの粒子は画面の外へ出す
    out.position = vec4f(2.0, 2.0, 0.0, 1.0);
    out.color = vec3f(0.0);
    return out;
  }

  // 1ピクセルより小さい粒子は1ピクセルで描き、面積の分だけ暗くしてちらつきを防ぐ
  let pixel = params.background.w;
  let size = mix(0.7, 2.2, pow(vel.w, 6.0));
  let projected = params.pointRadius * size / clip.w;
  let radius = clamp(projected, pixel, pixel * 14.0);
  let coverage = min(projected / radius, 1.0);
  let life = pos.w;
  let fade = smoothstep(0.0, 0.12, life) * smoothstep(0.0, 0.05, 1.0 - life);

  let offset = out.corner * radius * vec2f(1.0 / params.aspect, 1.0) * clip.w;
  out.position = vec4f(clip.xy + offset, clip.zw);
  out.color = themeColor(colorPosition(id, pos, vel)) * (params.exposure * coverage * coverage * fade);
  return out;
}

@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4f {
  let falloff = max(0.0, 1.0 - dot(in.corner, in.corner));
  return vec4f(in.color * falloff * falloff, 1.0);
}
