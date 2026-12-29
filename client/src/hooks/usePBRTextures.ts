import { useMemo } from "react";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";

export interface AnimeSurfaceSet {
  map: THREE.Texture;
  normalMap?: undefined;
  roughnessMap?: THREE.Texture;
}

const GRASS_DIFF_PATH = "/textures/grass_painted_diff.webp";
const GRASS_ROUGH_PATH = "/textures/grass_painted_rough.webp";
const ASPHALT_DIFF_PATH = "/textures/asphalt_anime_diff.webp";
const SAND_DIFF_PATH = "/textures/sand_anime_diff.webp";
const ROCK_DIFF_PATH = "/textures/rock_anime_diff.webp";
const PLASTER_DIFF_PATH = "/textures/plaster_wall_diff.webp";

function cloneMap(
  src: THREE.Texture,
  isColor: boolean,
  rx: number,
  ry: number
): THREE.Texture {
  const tex = src.clone();
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function useSingleMap(path: string, rx: number, ry: number): AnimeSurfaceSet {
  const diff = useTexture(path);
  return useMemo(
    () => ({
      map: cloneMap(diff, true, rx, ry),
    }),
    [diff, rx, ry]
  );
}

/**
 * Shared cached Ghibli painted .webp surface hooks (from /public/textures/).
 * Zero missing .jpg or _nor requests!
 */
export function useGroundPBR(rx = 24, ry = 32): AnimeSurfaceSet {
  const [diff, rough] = useTexture([GRASS_DIFF_PATH, GRASS_ROUGH_PATH]);
  return useMemo(
    () => ({
      map: cloneMap(diff, true, rx, ry),
      roughnessMap: cloneMap(rough, false, rx, ry),
    }),
    [diff, rough, rx, ry]
  );
}

export function useAsphaltPBR(rx = 1, ry = 1): AnimeSurfaceSet {
  return useSingleMap(ASPHALT_DIFF_PATH, rx, ry);
}

export function useSandPBR(rx = 32, ry = 32): AnimeSurfaceSet {
  return useSingleMap(SAND_DIFF_PATH, rx, ry);
}

export function useRockPBR(rx = 2, ry = 2): AnimeSurfaceSet {
  return useSingleMap(ROCK_DIFF_PATH, rx, ry);
}

export function useGravelPBR(rx = 1, ry = 1): AnimeSurfaceSet {
  return useSingleMap(SAND_DIFF_PATH, rx, ry);
}

export function usePlasterPBR(rx = 1, ry = 1): AnimeSurfaceSet {
  return useSingleMap(PLASTER_DIFF_PATH, rx, ry);
}

export function useWoodPBR(rx = 1, ry = 1): AnimeSurfaceSet {
  return useSingleMap(PLASTER_DIFF_PATH, rx, ry);
}

export function usePavingPBR(rx = 3, ry = 3): AnimeSurfaceSet {
  return useSingleMap(PLASTER_DIFF_PATH, rx, ry);
}

export function usePBRTextures() {
  const wood = useWoodPBR(1, 1);
  const rock = useRockPBR(2, 2);
  const ground = useGroundPBR(24, 32);
  return { wood, rock, ground };
}

export function brightenWoodTint(hex: string): string {
  const c = new THREE.Color(hex);
  const lift = new THREE.Color("#f5ece0");
  c.lerp(lift, 0.42);
  return `#${c.getHexString()}`;
}

// Preserved as undefined so no consumer binds missing normal maps
export const WOOD_NORMAL_SCALE = undefined;
export const ROCK_NORMAL_SCALE = undefined;
export const GROUND_NORMAL_SCALE = undefined;
export const SAND_NORMAL_SCALE = undefined;
export const ASPHALT_NORMAL_SCALE = undefined;
export const GRAVEL_NORMAL_SCALE = undefined;
export const PAVING_NORMAL_SCALE = undefined;
