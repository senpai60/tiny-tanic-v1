import * as THREE from "three";

export interface WoodTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

let cachedSet: WoodTextureSet | null = null;

// Deterministic pseudo-random helper so every session generates identical cozy grain
function seededRand(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Generates a lightweight seamless horizontal cedar plank CanvasTexture + roughnessMap.
 * Uses neutral warm white-tan brightness so Three.js material `color` swatches tint it cleanly.
 */
export function getCedarWoodTextures(): WoodTextureSet {
  if (cachedSet) return cachedSet;

  const size = 256;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext("2d");

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext("2d");

  const planks = 6;
  const plankH = size / planks;

  if (cCtx && rCtx) {
    // Base warm off-white wood so material.color applies cleanly
    cCtx.fillStyle = "#efe7dc";
    cCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = "#cccccc";
    rCtx.fillRect(0, 0, size, size);

    for (let p = 0; p < planks; p++) {
      const y0 = p * plankH;
      const shade = Math.round(226 + (seededRand(p + 1) - 0.5) * 28);
      const rShade = Math.round(182 + (seededRand(p + 11) - 0.5) * 42);

      // Subtle per-plank tonal variation
      cCtx.fillStyle = `rgb(${shade}, ${shade - 8}, ${shade - 18})`;
      cCtx.fillRect(0, y0, size, plankH);

      rCtx.fillStyle = `rgb(${rShade}, ${rShade}, ${rShade})`;
      rCtx.fillRect(0, y0, size, plankH);

      // Fine horizontal cedar grain lines
      for (let g = 0; g < 9; g++) {
        const gy = y0 + 4 + seededRand(p * 31 + g * 7) * (plankH - 8);
        const alpha = 0.04 + seededRand(p * 17 + g * 13) * 0.07;
        cCtx.strokeStyle =
          g % 2 === 0
            ? `rgba(92, 56, 32, ${alpha})`
            : `rgba(255, 248, 236, ${alpha * 0.7})`;
        cCtx.lineWidth = 1 + seededRand(p * 19 + g) * 1.4;
        cCtx.beginPath();
        cCtx.moveTo(0, gy);
        cCtx.bezierCurveTo(
          size * 0.33,
          gy + (seededRand(p + g * 3) - 0.5) * 4,
          size * 0.66,
          gy + (seededRand(p + g * 5) - 0.5) * 4,
          size,
          gy
        );
        cCtx.stroke();
      }

      // Crisp horizontal seam between planks
      cCtx.fillStyle = "rgba(62, 36, 18, 0.32)";
      cCtx.fillRect(0, y0, size, 2);
      cCtx.fillStyle = "rgba(255, 248, 236, 0.16)";
      cCtx.fillRect(0, y0 + 2, size, 1);

      rCtx.fillStyle = "rgb(245, 245, 245)";
      rCtx.fillRect(0, y0, size, 2.5);

      // Occasional staggered vertical butt joint
      const jointX = Math.round(((p * 0.37 + 0.18) % 1) * size);
      cCtx.fillStyle = "rgba(62, 36, 18, 0.2)";
      cCtx.fillRect(jointX, y0, 1.5, plankH);
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(1, 1);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 1);

  cachedSet = { map, roughnessMap };
  return cachedSet;
}
