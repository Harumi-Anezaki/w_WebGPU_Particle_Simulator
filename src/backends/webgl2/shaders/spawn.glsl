// 粒子の初期配置。最初の配置と、寿命が尽きた粒子の再配置の両方で使う。

// 核のまわりの円盤に、その場所で円軌道になる速度を付けて置く
Particle spawnGalaxy(uint id, uint salt) {
  vec3 r = random3(uvec3(id, salt, 1u));
  vec3 s = random3(uvec3(id, salt, 2u));
  bool isB = belongsToCoreB(id);
  vec4 core = isB ? params.coreB : params.coreA;
  vec4 coreVelocity = isB ? params.coreBVelocity : params.coreAVelocity;
  vec4 disc = isB ? params.discB : params.discA;

  vec3 axis = disc.xyz;
  vec3 e1 = normalize(cross(axis, vec3(0.0, 0.0, 1.0)));
  vec3 e2 = cross(axis, e1);

  // 中心ほど濃い分布（指数分布を円盤の半径で打ち切ったもの）
  float radius = disc.w * (0.01 - log(1.0 - 0.95 * r.y) / 3.0);
  // 外側ほど回転に遅れる2本の腕へ、粒子を寄せる
  float evenAngle = TAU * r.x;
  float armAngle = -2.4 * log(radius / disc.w);
  float angle = evenAngle - 0.42 * sin(2.0 * (evenAngle - armAngle));
  vec3 radial = cos(angle) * e1 + sin(angle) * e2;
  vec3 tangent = cross(axis, radial);
  float height = disc.w * 0.035 * (r.z + s.x - 1.0);
  float softened = radius * radius + CORE_SOFTENING * CORE_SOFTENING;
  float circularSpeed = radius * sqrt(core.w / (softened * sqrt(softened)));

  Particle p;
  p.pos = vec4(core.xyz + radius * radial + height * axis, 1.0);
  p.vel = vec4(coreVelocity.xyz + circularSpeed * tangent, s.y);
  return p;
}

// 波打つ3本の薄い帯の上に置く。流れに運ばれると、煙や布のようなひだになる
Particle spawnFlow(uint id, uint salt) {
  vec3 r = random3(uvec3(id, salt, 1u));
  vec3 s = random3(uvec3(id, salt, 2u));
  float band = float(id % 3u) - 1.0;
  float u = r.x * 2.0 - 1.0;
  float v = r.y * 2.0 - 1.0;
  float ripple = 0.2 * sin(2.6 * u + 2.1 * band + 0.31 * params.time) + 0.08 * sin(3.3 * v - 0.23 * params.time);
  float thickness = 0.008 * (r.z + s.x - 1.0);

  Particle p;
  p.pos = vec4(u * DOMAIN.x, 0.5 * band * DOMAIN.y + ripple + thickness, 0.35 * band + v * 0.42, 1.0);
  p.vel = vec4(0.0, 0.0, 0.0, s.y);
  return p;
}

// 範囲全体に散らばせ、ばらばらの向きに動かす。群衆には寿命がない
Particle spawnFlock(uint id, uint salt) {
  vec3 r = random3(uvec3(id, salt, 1u));
  vec3 s = random3(uvec3(id, salt, 2u));
  vec3 t = random3(uvec3(id, salt, 3u));

  Particle p;
  p.pos = vec4((r * 2.0 - 1.0) * DOMAIN * 0.9, 0.5);
  p.vel = vec4(normalize(s - 0.4999) * mix(FLOCK_SPEED.x, 0.5, t.y), t.x);
  return p;
}

Particle spawnParticle(uint id, uint salt) {
  switch (params.preset) {
    case PRESET_GALAXY: return spawnGalaxy(id, salt);
    case PRESET_FLOW: return spawnFlow(id, salt);
    default: return spawnFlock(id, salt);
  }
}
