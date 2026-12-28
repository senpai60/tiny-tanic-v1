import * as THREE from "three";

/**
 * Generates a seamless tileable wave normal-map DataTexture (256x256 RGBA)
 * using purely periodic sine/cosine harmonics (zero external URLs, zero seams).
 */
export function createSeamlessWaterNormalMap(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const TWO_PI = Math.PI * 2;
  const eps = 1 / size;

  const height = (u: number, v: number): number =>
    Math.sin(TWO_PI * (2 * u + 1 * v)) * 0.34 +
    Math.cos(TWO_PI * (3 * u - 2 * v)) * 0.28 +
    Math.sin(TWO_PI * (1 * u + 4 * v)) * 0.22 +
    Math.cos(TWO_PI * (5 * u + 3 * v)) * 0.14 +
    Math.sin(TWO_PI * (6 * u - 5 * v)) * 0.08 +
    Math.cos(TWO_PI * (8 * u + 2 * v)) * 0.05;

  const strength = 2.4;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const dx = (height(u + eps, v) - height(u - eps, v)) * strength;
      const dy = (height(u, v + eps) - height(u, v - eps)) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
