export const WFE_QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

export const WFE_COMMON_GLSL = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tBloom;
uniform sampler2D tAO;
uniform vec2 uPixel;
uniform vec2 uNearFar;
uniform mat4 uInvProj;
uniform float uTime;
uniform float uFxaa;
uniform float uBloomStrength;
uniform float uAOStrength;

float wfe_linearDepth(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  float n = uNearFar.x;
  float f = uNearFar.y;
  return (n * f) / max(1e-5, f - d * (f - n));
}

vec3 wfe_viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / max(1e-5, p.w);
}

float wfe_luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 wfe_fxaa(sampler2D tex, vec2 uv) {
  vec3 rgbM = texture2D(tex, uv).rgb;
  if (uFxaa < 0.5) return rgbM;
  vec3 rgbNW = texture2D(tex, uv + vec2(-1.0, -1.0) * uPixel).rgb;
  vec3 rgbNE = texture2D(tex, uv + vec2( 1.0, -1.0) * uPixel).rgb;
  vec3 rgbSW = texture2D(tex, uv + vec2(-1.0,  1.0) * uPixel).rgb;
  vec3 rgbSE = texture2D(tex, uv + vec2( 1.0,  1.0) * uPixel).rgb;

  float lumaM  = wfe_luma(rgbM);
  float lumaNW = wfe_luma(rgbNW);
  float lumaNE = wfe_luma(rgbNE);
  float lumaSW = wfe_luma(rgbSW);
  float lumaSE = wfe_luma(rgbSE);

  float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  if (lumaMax - lumaMin < max(0.0312, lumaMax * 0.125)) return rgbM;

  vec2 dir;
  dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
  dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));
  float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uPixel;

  vec3 rgbA = 0.5 * (
    texture2D(tex, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
    texture2D(tex, uv + dir * (2.0 / 3.0 - 0.5)).rgb
  );
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture2D(tex, uv + dir * -0.5).rgb +
    texture2D(tex, uv + dir *  0.5).rgb
  );
  float lumaB = wfe_luma(rgbB);
  return (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
}

float wfe_interleavedNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec3 wfe_dither(vec3 c) {
  float n = wfe_interleavedNoise(gl_FragCoord.xy + fract(uTime) * 37.0);
  float tri = (n < 0.5 ? sqrt(2.0 * n) - 1.0 : 1.0 - sqrt(2.0 - 2.0 * n));
  return c + tri * (1.0 / 255.0);
}
`

export function expandWfeChunks(fragmentShader: string): string {
  return fragmentShader.replace('#include <wfe_common>', WFE_COMMON_GLSL)
}
