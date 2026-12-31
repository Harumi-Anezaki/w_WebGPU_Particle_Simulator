// 周囲 3×3×3 マスの加重平均でならす
void main() {
  ivec3 cell = ivec3(ivec2(gl_FragCoord.xy), layer);
  vec4 sum = vec4(0.0);
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        float weight = float((2 - abs(x)) * (2 - abs(y)) * (2 - abs(z))) / 64.0;
        sum += weight * readCell(cell + ivec3(x, y, z));
      }
    }
  }
  outField = sum * normalization();
}
