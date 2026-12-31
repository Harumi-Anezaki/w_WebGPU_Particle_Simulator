@group(1) @binding(0) var<storage, read> source: array<Particle>;
@group(1) @binding(1) var<storage, read_write> destination: array<Particle>;
@group(2) @binding(0) var fineField: texture_3d<f32>;
@group(2) @binding(1) var coarseField: texture_3d<f32>;
@group(2) @binding(2) var fieldSampler: sampler;

// ドラッグ位置への引力（負なら斥力）。距離に反比例させ、離れた粒子にも届かせる
fn pointerAcceleration(x: vec3f) -> vec3f {
  let d = params.pointer.xyz - x;
  return d * (params.pointer.w / (dot(d, d) + 0.03));
}

// ---- (a) 銀河の衝突 ----

fn coreGravity(x: vec3f, corePosition: vec3f, strength: f32) -> vec3f {
  let d = corePosition - x;
  let r2 = dot(d, d) + CORE_SOFTENING * CORE_SOFTENING;
  return d * (strength / (r2 * sqrt(r2)));
}

// 粒子は2つの核の重力だけを受ける。シンプレクティックなオイラー法で、軌道の広がりを抑える
fn stepGalaxy(previous: Particle) -> Particle {
  var x = previous.pos.xyz;
  var v = previous.vel.xyz;
  let h = params.dt / f32(params.substeps);
  for (var i = 0u; i < params.substeps; i++) {
    let t = (f32(i) + 0.5) * h;
    let a = coreGravity(x, params.coreA.xyz + params.coreAVelocity.xyz * t, params.coreA.w)
      + coreGravity(x, params.coreB.xyz + params.coreBVelocity.xyz * t, params.coreB.w)
      + pointerAcceleration(x);
    v += a * h;
    x += v * h;
  }
  return Particle(vec4f(x, previous.pos.w), vec4f(v, previous.vel.w));
}

// ---- (b) カールノイズ ----

fn flowVelocity(x: vec3f) -> vec3f {
  let large = curlNoise(x * 0.85, params.time * 0.06);
  let small = curlNoise(x * 2.1 + vec3f(9.2, 3.1, 0.0), params.time * -0.11);
  return large * 0.62 + small * 0.2;
}

// 流れに引きずられるように、速度を少しずつ流れの速度へ近づける
fn stepFlow(previous: Particle) -> Particle {
  var x = previous.pos.xyz;
  var v = previous.vel.xyz;
  v = mix(v, flowVelocity(x), 1.0 - exp(-3.5 * params.dt)) + pointerAcceleration(x) * params.dt;
  x += v * params.dt;
  return Particle(vec4f(x, previous.pos.w), vec4f(v, previous.vel.w));
}

// ---- (c) 群衆 ----

fn densityGradient(field: texture_3d<f32>, uvw: vec3f, cell: vec3f) -> vec3f {
  let dx = vec3f(cell.x, 0.0, 0.0);
  let dy = vec3f(0.0, cell.y, 0.0);
  let dz = vec3f(0.0, 0.0, cell.z);
  return vec3f(
    textureSampleLevel(field, fieldSampler, uvw + dx, 0.0).w - textureSampleLevel(field, fieldSampler, uvw - dx, 0.0).w,
    textureSampleLevel(field, fieldSampler, uvw + dy, 0.0).w - textureSampleLevel(field, fieldSampler, uvw - dy, 0.0).w,
    textureSampleLevel(field, fieldSampler, uvw + dz, 0.0).w - textureSampleLevel(field, fieldSampler, uvw - dz, 0.0).w,
  );
}

// 近くの粒子を1つずつ調べる代わりに、マス目に集計した平均速度と密度から力を決める。
// 粒子がどれだけ密集しても、1粒子あたりの計算量は変わらない。
fn stepFlock(previous: Particle) -> Particle {
  var x = previous.pos.xyz;
  var v = previous.vel.xyz;
  let uvw = x / (2.0 * DOMAIN) + 0.5;
  let cell = 1.0 / vec3f(GRID);

  let near = textureSampleLevel(fineField, fieldSampler, uvw, 0.0);
  let farDensity = textureSampleLevel(coarseField, fieldSampler, uvw, 0.0).w;
  let meanVelocity = near.xyz / max(near.w, 1e-3);

  // 集まりと拡散をゆっくり交互に強める
  let gathering = 0.5 + 0.5 * sin(params.time * 0.4);

  let alignment = (meanVelocity - v) * 2.4;
  let cohesion = densityGradient(coarseField, uvw, cell * f32(COARSE_DIVISOR)) / (farDensity + 1.0)
    * mix(0.05, 0.9, gathering) * params.attraction;
  // 混みすぎた場所ほど強く押し返し、1点につぶれるのを防ぐ（同じマスへの集計と重ね描きが集中すると GPU が遅くなる）
  let pressure = 1.0 + min(near.w / 60.0, 24.0);
  let separation = -densityGradient(fineField, uvw, cell) / (near.w + 1.0)
    * mix(2.4, 0.9, gathering) * smoothstep(0.5, 8.0, near.w) * pressure;
  let wander = curlNoise(x * 0.9, params.time * 0.09) * 1.6;
  let edge = x / DOMAIN;
  let boundary = -edge * smoothstep(0.7, 1.1, length(edge)) * 3.0;

  v += (alignment + cohesion + separation + wander + boundary + pointerAcceleration(x)) * params.dt;
  let speed = length(v) + 1e-6;
  v *= clamp(speed, FLOCK_SPEED.x, FLOCK_SPEED.y) / speed;
  x += v * params.dt;
  return Particle(vec4f(x, previous.pos.w), vec4f(v, previous.vel.w));
}

// ---- 共通 ----

// 1秒あたりの寿命の減り方。群衆は減らない
fn agingRate(seed: f32) -> f32 {
  switch params.preset {
    case PRESET_GALAXY: { return 1.0 / mix(16.0, 40.0, seed); }
    case PRESET_FLOW: { return 1.0 / mix(2.5, 5.5, seed); }
    default: { return 0.0; }
  }
}

fn isInside(x: vec3f) -> bool {
  switch params.preset {
    case PRESET_GALAXY: { return dot(x, x) < 25.0; }
    case PRESET_FLOW: { return all(abs(x) < DOMAIN * 1.3); }
    default: { return all(abs(x) < DOMAIN * 2.0); }
  }
}

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let id = gid.x;
  if (id >= params.count) { return; }

  var p = source[id];
  switch params.preset {
    case PRESET_GALAXY: { p = stepGalaxy(p); }
    case PRESET_FLOW: { p = stepFlow(p); }
    default: { p = stepFlock(p); }
  }

  p.pos.w -= agingRate(p.vel.w) * params.dt;
  if (p.pos.w <= 0.0 || !isInside(p.pos.xyz)) {
    p = spawnParticle(id, params.frame);
  }
  destination[id] = p;
}
