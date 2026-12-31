@group(1) @binding(1) var<storage, read_write> destination: array<Particle>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let id = params.rangeStart + gid.x;
  if (id >= params.rangeEnd) { return; }

  var p = spawnParticle(id, params.frame);
  // 寿命をばらつかせ、全粒子が同時に再配置されるのを防ぐ
  if (params.preset != PRESET_FLOCK) {
    p.pos.w = random3(vec3u(id, params.frame, 4u)).x;
  }
  destination[id] = p;
}
