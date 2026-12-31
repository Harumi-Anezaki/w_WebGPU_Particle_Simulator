// 4×4×4 マスをまとめ、離れた場所の混み具合を調べるための粗い値を作る
void main() {
  ivec3 block = ivec3(ivec2(gl_FragCoord.xy), layer) * COARSE_DIVISOR;
  vec4 sum = vec4(0.0);
  for (int z = 0; z < COARSE_DIVISOR; z++) {
    for (int y = 0; y < COARSE_DIVISOR; y++) {
      for (int x = 0; x < COARSE_DIVISOR; x++) {
        sum += readCell(block + ivec3(x, y, z));
      }
    }
  }
  float blockSize = float(COARSE_DIVISOR * COARSE_DIVISOR * COARSE_DIVISOR);
  outField = sum / blockSize * normalization();
}
