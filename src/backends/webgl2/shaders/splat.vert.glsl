layout(location = 0) in vec4 inPos;
layout(location = 1) in vec4 inVel;
flat out vec4 vMomentum;

// 粒子を、いる場所のマスに当たる1ピクセルの点として描く。
// 加算ブレンドにより、マスごとの速度の合計と粒子数が求まる（WebGPU 版の atomicAdd の代わり）。
// 3Dのマス目は、z ごとの面を縦に並べた1枚の画像として扱う。
void main() {
  vec3 grid = vec3(GRID);
  vec3 cell = floor(clamp((inPos.xyz / (2.0 * DOMAIN) + 0.5) * grid, vec3(0.0), grid - 1.0));
  vec2 pixel = vec2(cell.x, cell.y + grid.y * cell.z) + 0.5;
  gl_Position = vec4(pixel / vec2(grid.x, grid.y * grid.z) * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  vMomentum = vec4(clamp(inVel.xyz, vec3(-4.0), vec3(4.0)), 1.0);
}
