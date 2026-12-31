// 粒子の初期配置。最初の配置と、寿命が尽きた粒子の再配置の両方で使う。

// 核のまわりの円盤に、その場所で円軌道になる速度を付けて置く
fn spawnGalaxy(id: u32, salt: u32) -> Particle {
  let r = random3(vec3u(id, salt, 1u));
  let s = random3(vec3u(id, salt, 2u));
  let isB = belongsToCoreB(id);
  let core = select(params.coreA, params.coreB, isB);
  let coreVelocity = select(params.coreAVelocity, params.coreBVelocity, isB);
  let disc = select(params.discA, params.discB, isB);

  let axis = disc.xyz;
  let e1 = normalize(cross(axis, vec3f(0.0, 0.0, 1.0)));
  let e2 = cross(axis, e1);

  // 中心ほど濃い分布（指数分布を円盤の半径で打ち切ったもの）
  let radius = disc.w * (0.01 - log(1.0 - 0.95 * r.y) / 3.0);
  // 外側ほど回転に遅れる2本の腕へ、粒子を寄せる
  let evenAngle = TAU * r.x;
  let armAngle = -2.4 * log(radius / disc.w);
  let angle = evenAngle - 0.42 * sin(2.0 * (evenAngle - armAngle));
  let radial = cos(angle) * e1 + sin(angle) * e2;
  let tangent = cross(axis, radial);
  let height = disc.w * 0.035 * (r.z + s.x - 1.0);
  let softened = radius * radius + CORE_SOFTENING * CORE_SOFTENING;
  let circularSpeed = radius * sqrt(core.w / (softened * sqrt(softened)));

  var p: Particle;
  p.pos = vec4f(core.xyz + radius * radial + height * axis, 1.0);
  p.vel = vec4f(coreVelocity.xyz + circularSpeed * tangent, s.y);
  return p;
}

// 波打つ3本の薄い帯の上に置く。流れに運ばれると、煙や布のようなひだになる
fn spawnFlow(id: u32, salt: u32) -> Particle {
  let r = random3(vec3u(id, salt, 1u));
  let s = random3(vec3u(id, salt, 2u));
  let band = f32(id % 3u) - 1.0;
  let u = r.x * 2.0 - 1.0;
  let v = r.y * 2.0 - 1.0;
  let ripple = 0.2 * sin(2.6 * u + 2.1 * band + 0.31 * params.time) + 0.08 * sin(3.3 * v - 0.23 * params.time);
  let thickness = 0.008 * (r.z + s.x - 1.0);

  var p: Particle;
  p.pos = vec4f(u * DOMAIN.x, 0.5 * band * DOMAIN.y + ripple + thickness, 0.35 * band + v * 0.42, 1.0);
  p.vel = vec4f(0.0, 0.0, 0.0, s.y);
  return p;
}

// 範囲全体に散らばせ、ばらばらの向きに動かす。群衆には寿命がない
fn spawnFlock(id: u32, salt: u32) -> Particle {
  let r = random3(vec3u(id, salt, 1u));
  let s = random3(vec3u(id, salt, 2u));
  let t = random3(vec3u(id, salt, 3u));

  var p: Particle;
  p.pos = vec4f((r * 2.0 - 1.0) * DOMAIN * 0.9, 0.5);
  p.vel = vec4f(normalize(s - 0.4999) * mix(FLOCK_SPEED.x, 0.5, t.y), t.x);
  return p;
}

fn spawnParticle(id: u32, salt: u32) -> Particle {
  switch params.preset {
    case PRESET_GALAXY: { return spawnGalaxy(id, salt); }
    case PRESET_FLOW: { return spawnFlow(id, salt); }
    default: { return spawnFlock(id, salt); }
  }
}
