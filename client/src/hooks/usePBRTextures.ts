import { useMemo } from "react";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";

export interface PBRMapSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

const WOOD_PATHS = [
  "/textures/wood_diff.jpg",
  "/textures/wood_nor.jpg",
  "/textures/wood_rough.jpg",
] as const;

const ROCK_PATHS = [
  "/textures/rock_diff.jpg",
  "/textures/rock_nor.jpg",
  "/textures/rock_rough.jpg",
] as const;

const GROUND_PATHS = [
  "/textures/ground_diff.jpg",
  "/textures/ground_nor.jpg",
  "/textures/ground_rough.jpg",
] as const;

const SAND_PATHS = [
  "/textures/sand_diff.jpg",
  "/textures/sand_nor.jpg",
  "/textures/sand_rough.jpg",
] as const;

const ASPHALT_PATHS = [
  "/textures/asphalt_diff.jpg",
  "/textures/asphalt_nor.jpg",
  "/textures/asphalt_rough.jpg",
] as const;

const GRAVEL_PATHS = [
  "/textures/gravel_diff.jpg",
  "/textures/gravel_nor.jpg",
  "/textures/gravel_rough.jpg",
] as const;

const PAVING_PATHS = [
  "/textures/paving_diff.jpg",
  "/textures/paving_nor.jpg",
  "/textures/paving_rough.jpg",
] as const;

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

function useTiledPBR(
  paths: readonly [string, string, string],
  rx: number,
  ry: number
): PBRMapSet {
  const [diff, nor, rough] = useTexture([...paths]);
  return useMemo(
    () => ({
      map: cloneMap(diff, true, rx, ry),
      normalMap: cloneMap(nor, false, rx, ry),
      roughnessMap: cloneMap(rough, false, rx, ry),
    }),
    [diff, nor, rough, rx, ry]
  );
}

/**
 * Shared cached local 1K PBR texture hooks (from /public/textures/).
 * Underlying image bitmaps are loaded once by drei's useTexture cache;
 * each call clones lightweight Texture wrappers so repeat tiling never clashes.
 */
export function useWoodPBR(rx = 1, ry = 1): PBRMapSet {
  return useTiledPBR(WOOD_PATHS, rx, ry);
}

export function useRockPBR(rx = 2, ry = 2): PBRMapSet {
  return useTiledPBR(ROCK_PATHS, rx, ry);
}

export function useGroundPBR(rx = 24, ry = 32): PBRMapSet {
  return useTiledPBR(GROUND_PATHS, rx, ry);
}

export function useSandPBR(rx = 32, ry = 32): PBRMapSet {
  return useTiledPBR(SAND_PATHS, rx, ry);
}

export function useAsphaltPBR(rx = 1, ry = 1): PBRMapSet {
  return useTiledPBR(ASPHALT_PATHS, rx, ry);
}

export function useGravelPBR(rx = 1, ry = 1): PBRMapSet {
  return useTiledPBR(GRAVEL_PATHS, rx, ry);
}

export function usePavingPBR(rx = 3, ry = 3): PBRMapSet {
  return useTiledPBR(PAVING_PATHS, rx, ry);
}

export function usePBRTextures() {
  const wood = useWoodPBR(1, 1);
  const rock = useRockPBR(2, 2);
  const ground = useGroundPBR(24, 32);
  return { wood, rock, ground };
}

/**
 * Gently lifts dark boat wood swatches before multiplying against the real wood photo
 * so planks keep rich grain readability under Sunset & Night lighting.
 */
export function brightenWoodTint(hex: string): string {
  const c = new THREE.Color(hex);
  const lift = new THREE.Color("#f5ece0");
  c.lerp(lift, 0.42);
  return `#${c.getHexString()}`;
}

export const WOOD_NORMAL_SCALE = new THREE.Vector2(0.7, 0.7);
export const ROCK_NORMAL_SCALE = new THREE.Vector2(1.0, 1.0);
export const GROUND_NORMAL_SCALE = new THREE.Vector2(0.85, 0.85);
export const SAND_NORMAL_SCALE = new THREE.Vector2(0.65, 0.65);
export const ASPHALT_NORMAL_SCALE = new THREE.Vector2(0.75, 0.75);
export const GRAVEL_NORMAL_SCALE = new THREE.Vector2(0.9, 0.9);
export const PAVING_NORMAL_SCALE = new THREE.Vector2(0.8, 0.8);
