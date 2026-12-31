layout(location = 0) in vec4 inPos;
layout(location = 1) in vec4 inVel;
out vec4 outPos;
out vec4 outVel;

uniform sampler3D fineField;
uniform sampler3D coarseField;

// ドラッグ位置への引力（負なら斥力）。距離に反比例させ、離れた粒子にも届かせる
vec3 pointerAcceleration(vec3 x) {
  vec3 d = params.pointer.xyz - x;
  return d * (params.pointer.w / (dot(d, d) + 0.03));
}

// ---- (a) 銀河の衝突 ----

vec3 coreGravity(vec3 x, vec3 corePosition, float strength) {
  vec3 d = corePosition - x;
  float r2 = dot(d, d) + CORE_SOFTENING * CORE_SOFTENING;
  return d * (strength / (r2 * sqrt(r2)));
}

// 粒子は2つの核の重力だけを受ける。シンプレクティックなオイラー法で、軌道の広がりを抑える
Particle stepGalaxy(Particle previous) {
  vec3 x = previous.pos.xyz;
  vec3 v = previous.vel.xyz;
  float h = params.dt / float(params.substeps);
  for (uint i = 0u; i < params.substeps; i++) {
    float t = (float(i) + 0.5) * h;
    vec3 a = coreGravity(x, params.coreA.xyz + params.coreAVelocity.xyz * t, params.coreA.w)
      + coreGravity(x, params.coreB.xyz + params.coreBVelocity.xyz * t, params.coreB.w)
      + pointerAcceleration(x);
    v += a * h;
    x += v * h;
  }
  return Particle(vec4(x, previous.pos.w), vec4(v, previous.vel.w));
}

// ---- (b) カールノイズ ----

vec3 flowVelocity(vec3 x) {
  vec3 large = curlNoise(x * 0.85, params.time * 0.06);
  vec3 small = curlNoise(x * 2.1 + vec3(9.2, 3.1, 0.0), params.time * -0.11);
  return large * 0.62 + small * 0.2;
}

// 流れに引きずられるように、速度を少しずつ流れの速度へ近づける
Particle stepFlow(Particle previous) {
  vec3 x = previous.pos.xyz;
  vec3 v = previous.vel.xyz;
  v = mix(v, flowVelocity(x), 1.0 - exp(-3.5 * params.dt)) + pointerAcceleration(x) * params.dt;
  x += v * params.dt;
  return Particle(vec4(x, previous.pos.w), vec4(v, previous.vel.w));
}

// ---- (c) 群衆 ----

vec3 densityGradient(sampler3D field, vec3 uvw, vec3 cell) {
  vec3 dx = vec3(cell.x, 0.0, 0.0);
  vec3 dy = vec3(0.0, cell.y, 0.0);
  vec3 dz = vec3(0.0, 0.0, cell.z);
  return vec3(
    textureLod(field, uvw + dx, 0.0).w - textureLod(field, uvw - dx, 0.0).w,
    textureLod(field, uvw + dy, 0.0).w - textureLod(field, uvw - dy, 0.0).w,
    textureLod(field, uvw + dz, 0.0).w - textureLod(field, uvw - dz, 0.0).w
  );
}

// 近くの粒子を1つずつ調べる代わりに、マス目に集計した平均速度と密度から力を決める。
// 粒子がどれだけ密集しても、1粒子あたりの計算量は変わらない。
Particle stepFlock(Particle previous) {
  vec3 x = previous.pos.xyz;
  vec3 v = previous.vel.xyz;
  vec3 uvw = x / (2.0 * DOMAIN) + 0.5;
  vec3 cell = 1.0 / vec3(GRID);

  vec4 near = textureLod(fineField, uvw, 0.0);
  float farDensity = textureLod(coarseField, uvw, 0.0).w;
  vec3 meanVelocity = near.xyz / max(near.w, 1e-3);

  // 集まりと拡散をゆっくり交互に強める
  float gathering = 0.5 + 0.5 * sin(params.time * 0.4);

  vec3 alignment = (meanVelocity - v) * 2.4;
  vec3 cohesion = densityGradient(coarseField, uvw, cell * float(COARSE_DIVISOR)) / (farDensity + 1.0)
    * mix(0.05, 0.9, gathering) * params.attraction;
  // 混みすぎた場所ほど強く押し返し、1点につぶれるのを防ぐ（同じマスへの集計と重ね描きが集中すると GPU が遅くなる）
  float pressure = 1.0 + min(near.w / 60.0, 24.0);
  vec3 separation = -densityGradient(fineField, uvw, cell) / (near.w + 1.0)
    * mix(2.4, 0.9, gathering) * smoothstep(0.5, 8.0, near.w) * pressure;
  vec3 wander = curlNoise(x * 0.9, params.time * 0.09) * 1.6;
  vec3 edge = x / DOMAIN;
  vec3 boundary = -edge * smoothstep(0.7, 1.1, length(edge)) * 3.0;

  v += (alignment + cohesion + separation + wander + boundary + pointerAcceleration(x)) * params.dt;
  float speed = length(v) + 1e-6;
  v *= clamp(speed, FLOCK_SPEED.x, FLOCK_SPEED.y) / speed;
  x += v * params.dt;
  return Particle(vec4(x, previous.pos.w), vec4(v, previous.vel.w));
}

// ---- 共通 ----

// 1秒あたりの寿命の減り方。群衆は減らない
float agingRate(float seed) {
  switch (params.preset) {
    case PRESET_GALAXY: return 1.0 / mix(16.0, 40.0, seed);
    case PRESET_FLOW: return 1.0 / mix(2.5, 5.5, seed);
    default: return 0.0;
  }
}

bool isInside(vec3 x) {
  switch (params.preset) {
    case PRESET_GALAXY: return dot(x, x) < 25.0;
    case PRESET_FLOW: return all(lessThan(abs(x), DOMAIN * 1.3));
    default: return all(lessThan(abs(x), DOMAIN * 2.0));
  }
}

// 結果は Transform Feedback で、もう一方のバッファへ書き出される
void main() {
  uint id = uint(gl_VertexID);
  Particle p = Particle(inPos, inVel);
  switch (params.preset) {
    case PRESET_GALAXY: p = stepGalaxy(p); break;
    case PRESET_FLOW: p = stepFlow(p); break;
    default: p = stepFlock(p); break;
  }

  p.pos.w -= agingRate(p.vel.w) * params.dt;
  if (p.pos.w <= 0.0 || !isInside(p.pos.xyz)) {
    p = spawnParticle(id, params.frame);
  }
  outPos = p.pos;
  outVel = p.vel;
  gl_Position = vec4(0.0);
}
