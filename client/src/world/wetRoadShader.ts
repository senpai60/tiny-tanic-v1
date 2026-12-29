import * as THREE from "three";

/**
 * Shared 60 FPS Wet Asphalt & Puddle Reflection Uniforms + GLSL Helpers.
 * Smoothly lerped by RoadSystem when toggling DRY <-> WET (isRaining).
 */
export const WETNESS_UNIFORM = { value: 0 };
export const WET_TIME_UNIFORM = { value: 0 };
export const WET_CAR_POS_UNIFORM = { value: new THREE.Vector3(-416, 5, 100) };
export const WET_CAR_FWD_UNIFORM = { value: new THREE.Vector3(0, 0, -1) };
export const WET_CAR_BRAKE_UNIFORM = { value: 0 };
export const WET_SUN_DIR_UNIFORM = { value: new THREE.Vector3(-68, 48, 34).normalize() };

export const WET_ROAD_GLSL_HELPERS = /* glsl */ `
float wetHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float wetNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wetHash(i), wetHash(i + vec2(1.0, 0.0)), u.x),
    mix(wetHash(i + vec2(0.0, 1.0)), wetHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float wetFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * wetNoise(p);
    p *= 2.07;
    a *= 0.5;
  }
  return v;
}

// Animated concentric rain-ripple normal perturbation inside puddles
vec2 computeRainRippleOffset(vec2 xz, float t) {
  vec2 cell = floor(xz * 1.15);
  vec2 f = fract(xz * 1.15) - 0.5;
  float rnd = wetHash(cell);
  float phase = fract(t * 0.92 + rnd * 6.31);
  vec2 center = vec2(wetHash(cell + 1.7) - 0.5, wetHash(cell + 4.3) - 0.5) * 0.42;
  vec2 d = f - center;
  float dist = length(d) + 0.0001;
  float ring = sin((dist - phase * 0.48) * 38.0) * exp(-dist * 7.5) * (1.0 - phase);
  float env = smoothstep(0.0, 0.04, dist) * (1.0 - smoothstep(phase * 0.48 - 0.05, phase * 0.48 + 0.08, dist));
  return (d / dist) * ring * env * 0.24;
}

// Stylized anime sky + cumulus cloud + warm streetlamp + red taillight puddle reflection
vec3 computeAnimeWetReflection(
  vec3 worldPos,
  vec3 viewDir,
  vec3 sunDir,
  vec3 carPos,
  vec3 carFwd,
  float carBrake,
  float isNight,
  float t,
  float puddleMask
) {
  vec2 rip = computeRainRippleOffset(worldPos.xz, t) * puddleMask;
  vec3 pNorm = normalize(vec3(rip.x, 1.0, rip.y));
  vec3 reflDir = reflect(-viewDir, pNorm);
  float rh = clamp(reflDir.y, 0.0, 1.0);

  // Sky gradient matching AnimeSkyDome
  vec3 daySky = mix(vec3(0.42, 0.72, 0.98), vec3(0.09, 0.43, 0.88), smoothstep(0.0, 0.58, rh));
  vec3 nightSky = mix(vec3(0.08, 0.16, 0.34), vec3(0.02, 0.05, 0.14), smoothstep(0.0, 0.5, rh));
  vec3 skyRefl = mix(daySky, nightSky, isNight);

  // Drifting white cumulus cloud silhouettes reflected in puddles
  vec2 cloudUv = reflDir.xz / (rh + 0.22) * 0.85 + vec2(t * 0.012, t * 0.004);
  float cl = smoothstep(0.46, 0.58, wetFbm(cloudUv));
  vec3 cloudCol = mix(vec3(0.95, 0.97, 1.0), vec3(0.24, 0.34, 0.52), isNight);
  skyRefl = mix(skyRefl, cloudCol, cl * (1.0 - isNight * 0.45) * 0.88);

  // Subtle pastel roadside tree reflection dabs along horizon of puddles
  float treeBand = smoothstep(0.02, 0.16, rh) * (1.0 - smoothstep(0.16, 0.34, rh));
  float treeNoise = wetFbm(worldPos.xz * 0.28 + reflDir.xz * 1.4);
  vec3 treeRefl = mix(vec3(0.18, 0.48, 0.26), vec3(0.92, 0.62, 0.74), smoothstep(0.62, 0.78, treeNoise));
  skyRefl = mix(skyRefl, treeRefl * (1.0 - isNight * 0.68), treeBand * smoothstep(0.42, 0.65, treeNoise) * 0.48);

  // Warm-amber porch/lantern/streetlamp emissive streaks reflected across wet puddles (subtle & balanced!)
  float lampGridA = sin(worldPos.x * 0.27 + 0.4) * sin(worldPos.z * 0.27 - 0.3);
  float lampGridB = sin((worldPos.x + worldPos.z) * 0.19) * sin((worldPos.x - worldPos.z) * 0.19);
  float amberPool = max(smoothstep(0.66, 0.92, lampGridA), smoothstep(0.70, 0.94, lampGridB) * 0.8);
  float isEvening = max(isNight, smoothstep(0.48, 0.08, sunDir.y));
  float warmEnv = 0.34 + isEvening * 0.82;
  skyRefl += vec3(1.0, 0.72, 0.32) * amberPool * warmEnv * 0.56;

  // Live ruby-red SUV brake/taillight glow (#ff2e24) stretched cleanly behind the car
  vec2 toP = worldPos.xz - carPos.xz;
  float alongRear = dot(toP, -carFwd.xz);
  float across = abs(dot(toP, vec2(-carFwd.z, carFwd.x)));
  float rearFade = exp(-pow((alongRear - 4.2) / 5.6, 2.0)) * step(0.35, alongRear);
  float widthFade = exp(-pow(across / 1.55, 2.0));
  float tailStrength = (0.42 + carBrake * 1.15 + isEvening * 0.65) * rearFade * widthFade;
  skyRefl += vec3(1.0, 0.20, 0.15) * tailStrength * 1.38;

  // Soft warm headlamp bounce immediately ahead of SUV without over-brightening asphalt patches
  float alongFront = dot(toP, carFwd.xz);
  float frontFade = exp(-pow((alongFront - 5.2) / 6.2, 2.0)) * step(0.5, alongFront);
  float frontWidth = exp(-pow(across / 2.1, 2.0));
  skyRefl += vec3(1.0, 0.92, 0.70) * frontFade * frontWidth * (0.28 + isEvening * 0.68) * 0.72;

  // Crisp sun specular sparkle on wet puddle ripples
  float sunSpec = pow(max(dot(reflDir, normalize(sunDir)), 0.0), 56.0) * (1.0 - isNight * 0.85);
  skyRefl += vec3(1.0, 0.96, 0.86) * sunSpec * 0.78;

  return skyRefl;
}
`;
