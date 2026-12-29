/**
 * Shared 60 FPS animated Komorebi (dappled sunlit canopy shadow) GLSL snippet
 * used by Pinehaven Town asphalt roads and granite stone curbs.
 *
 * Crisp organic leaf-cluster pools of warm cream-gold sunlight (#f2e6c8) and
 * cool slate-blue shadows (#344d6b) swaying gently overhead in BOTH HIGH & LITE modes.
 */
export const KOMOREBI_TIME_UNIFORM = { value: 0 };

// Town center & fade radius (covers all town-* roads + town approach of main-highway)
export const TOWN_KOMOREBI_CENTER_X = -290;
export const TOWN_KOMOREBI_CENTER_Z = 245;

export const KOMOREBI_GLSL_HELPERS = /* glsl */ `
float komHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float komNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(komHash(i), komHash(i + vec2(1.0, 0.0)), u.x),
    mix(komHash(i + vec2(0.0, 1.0)), komHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float computeKomorebiLight(vec2 worldXZ, float t) {
  vec2 swayA = vec2(sin(t * 0.72) * 0.65 + t * 0.16, cos(t * 0.54) * 0.52);
  vec2 swayB = vec2(cos(t * 0.58) * 0.42 - t * 0.11, sin(t * 0.78) * 0.42);
  // Crisp multi-scale branch gap + fluttering leaf cluster silhouettes
  float nBranch = komNoise(worldXZ * 0.135 + swayA * 0.28);
  float nCluster = komNoise(worldXZ * 0.34 + swayA * 0.62 + vec2(5.2, -3.1));
  float nLeaves = komNoise(worldXZ * 0.82 + swayB * 0.92 + vec2(-2.7, 8.4));
  float dapple = nBranch * 0.44 + nCluster * 0.36 + nLeaves * 0.20;
  // Sharper sunlit pool threshold so cream-gold leaf pools pop cleanly on town asphalt!
  return smoothstep(0.47, 0.56, dapple);
}
`;
