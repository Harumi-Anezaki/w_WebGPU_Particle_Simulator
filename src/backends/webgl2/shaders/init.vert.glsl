out vec4 outPos;
out vec4 outVel;

void main() {
  uint id = params.rangeStart + uint(gl_VertexID);
  Particle p = spawnParticle(id, params.frame);
  // 寿命をばらつかせ、全粒子が同時に再配置されるのを防ぐ
  if (params.preset != PRESET_FLOCK) {
    p.pos.w = random3(uvec3(id, params.frame, 4u)).x;
  }
  outPos = p.pos;
  outVel = p.vel;
  gl_Position = vec4(0.0);
}
