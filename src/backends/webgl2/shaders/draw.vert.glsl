layout(location = 0) in vec4 inPos;
layout(location = 1) in vec4 inVel;
out vec2 vCorner;
flat out vec3 vColor;

// 配色のどこを使うかを 0〜1 で決める。銀河は核に近いほど、それ以外は速いほど明るい側になる
float colorPosition(uint id, vec4 pos, vec4 vel) {
  float speed = length(vel.xyz);
  float variation = (vel.w - 0.5) * 0.14;
  switch (params.preset) {
    case PRESET_GALAXY: {
      float d = min(distance(pos.xyz, params.coreA.xyz), distance(pos.xyz, params.coreB.xyz));
      return exp(-d * 3.4) * 0.95 + (belongsToCoreB(id) ? 0.2 : 0.02) + variation;
    }
    case PRESET_FLOW: return speed * 1.5 + float(id % 3u) * 0.1 + variation;
    default: return (speed - FLOCK_SPEED.x) * 1.35 + variation;
  }
}

vec3 themeColor(float position) {
  float scaled = clamp(position, 0.0, 1.0) * 3.0;
  int index = int(min(scaled, 2.0));
  return mix(params.colors[index].rgb, params.colors[index + 1].rgb, scaled - float(index));
}

void main() {
  vCorner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;

  vec4 clip = params.viewProj * vec4(inPos.xyz, 1.0);
  if (clip.w < 0.2) {
    // カメラの直前と後ろの粒子は画面の外へ出す
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    vColor = vec3(0.0);
    return;
  }

  // 1ピクセルより小さい粒子は1ピクセルで描き、面積の分だけ暗くしてちらつきを防ぐ
  float pixel = params.background.w;
  float size = mix(0.7, 2.2, pow(inVel.w, 6.0));
  float projected = params.pointRadius * size / clip.w;
  float radius = clamp(projected, pixel, pixel * 14.0);
  float coverage = min(projected / radius, 1.0);
  float life = inPos.w;
  float fade = smoothstep(0.0, 0.12, life) * smoothstep(0.0, 0.05, 1.0 - life);

  vec2 offset = vCorner * radius * vec2(1.0 / params.aspect, 1.0) * clip.w;
  gl_Position = vec4(clip.xy + offset, clip.zw);
  vColor = themeColor(colorPosition(uint(gl_InstanceID), inPos, inVel)) * (params.exposure * coverage * coverage * fade);
}
