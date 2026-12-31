@group(1) @binding(0) var<storage, read> source: array<Particle>;
@group(2) @binding(0) var<storage, read_write> cells: array<atomic<i32>>;

// 粒子の速度と個数を、いる場所のマスへ足し込む。
// 50万粒子が1マスに集まっても i32 を超えないよう、速度は ±4 に制限する。
@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let id = gid.x;
  if (id >= params.count) { return; }

  let p = source[id];
  let grid = vec3f(GRID);
  let cell = vec3u(clamp((p.pos.xyz / (2.0 * DOMAIN) + 0.5) * grid, vec3f(0.0), grid - 1.0));
  let base = 4u * (cell.x + u32(GRID.x) * (cell.y + u32(GRID.y) * cell.z));
  let velocity = vec3i(round(clamp(p.vel.xyz, vec3f(-4.0), vec3f(4.0)) * FIXED_POINT_SCALE));
  atomicAdd(&cells[base], velocity.x);
  atomicAdd(&cells[base + 1u], velocity.y);
  atomicAdd(&cells[base + 2u], velocity.z);
  atomicAdd(&cells[base + 3u], i32(FIXED_POINT_SCALE));
}
