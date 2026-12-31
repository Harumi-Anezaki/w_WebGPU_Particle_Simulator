in vec2 vCorner;
flat in vec3 vColor;
out vec4 outColor;

void main() {
  float falloff = max(0.0, 1.0 - dot(vCorner, vCorner));
  outColor = vec4(vColor * falloff * falloff, 1.0);
}
