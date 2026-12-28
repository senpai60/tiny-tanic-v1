import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import {
  GROUND_NORMAL_SCALE,
  ROCK_NORMAL_SCALE,
  useGroundPBR,
  useRockPBR,
} from "../hooks/usePBRTextures";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";

/**
 * 128x128 heightmap terrain with automatic slope-based PBR blending:
 *   - Gentle forest slopes (normal.y >= 0.78) -> /textures/ground_*
 *   - Steep mountain cliffs (normal.y < 0.78) -> /textures/rock_*
 * Uses native geometry index groups (zero brittle shader patches, 100% shadows/fog/Bloom).
 * Wet-rain roughness floor strictly clamped to 0.42 to prevent sunset glare streaks!
 */
export default function ForestTerrain({
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  onPointerDown?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerMove?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerUp?: (e: ThreeEvent<PointerEvent>) => void;
}) {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  const groundPBR = useGroundPBR(36, 36);
  const rockPBR = useRockPBR(28, 28);

  const groundMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rockMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const geometry = useMemo(() => {
    const { size, segments, heights } = mapData.terrain;
    const geo = new THREE.PlaneGeometry(size, size, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, heights[i] ?? 0);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    // Split triangles cleanly into gentle ground (group 0) vs steep rock cliff (group 1)
    const idxAttr = geo.index;
    const norAttr = geo.attributes.normal as THREE.BufferAttribute;
    if (idxAttr) {
      const groundIdx: number[] = [];
      const rockIdx: number[] = [];
      for (let i = 0; i < idxAttr.count; i += 3) {
        const a = idxAttr.getX(i);
        const b = idxAttr.getX(i + 1);
        const c = idxAttr.getX(i + 2);
        const avgNy = (norAttr.getY(a) + norAttr.getY(b) + norAttr.getY(c)) / 3;
        if (avgNy < 0.78) {
          rockIdx.push(a, b, c);
        } else {
          groundIdx.push(a, b, c);
        }
      }
      const merged = new Uint32Array(groundIdx.length + rockIdx.length);
      merged.set(groundIdx, 0);
      merged.set(rockIdx, groundIdx.length);
      geo.setIndex(new THREE.BufferAttribute(merged, 1));
      geo.clearGroups();
      geo.addGroup(0, groundIdx.length, 0);
      geo.addGroup(groundIdx.length, rockIdx.length, 1);
    }

    geo.computeBoundingSphere();
    return geo;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainVersion, mapData.terrain.size, mapData.terrain.segments]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const materials = useMemo(() => {
    const gMat = new THREE.MeshStandardMaterial({
      color: "#a7bc9e",
      map: groundPBR.map,
      normalMap: groundPBR.normalMap,
      normalScale: GROUND_NORMAL_SCALE,
      roughnessMap: groundPBR.roughnessMap,
      roughness: 0.94,
    });
    const rMat = new THREE.MeshStandardMaterial({
      color: "#a39d96",
      map: rockPBR.map,
      normalMap: rockPBR.normalMap,
      normalScale: ROCK_NORMAL_SCALE,
      roughnessMap: rockPBR.roughnessMap,
      roughness: 0.96,
    });
    return [gMat, rMat];
  }, [groundPBR, rockPBR]);

  useEffect(() => {
    groundMatRef.current = materials[0];
    rockMatRef.current = materials[1];
    return () => {
      materials[0].dispose();
      materials[1].dispose();
    };
  }, [materials]);

  // Smooth wet-rain response with clamped roughness floor >= 0.42 (no blinding sunset glare!)
  useFrame((_, delta) => {
    const raining = useBoatStore.getState().isRaining;
    const alpha = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    const targetGroundR = raining ? 0.42 : 0.94;
    const targetRockR = raining ? 0.46 : 0.96;
    const targetEnv = raining ? 1.35 : 0.85;

    const gm = groundMatRef.current;
    const rm = rockMatRef.current;
    if (gm) {
      gm.roughness += (targetGroundR - gm.roughness) * alpha;
      gm.envMapIntensity += (targetEnv - gm.envMapIntensity) * alpha;
    }
    if (rm) {
      rm.roughness += (targetRockR - rm.roughness) * alpha;
      rm.envMapIntensity += (targetEnv - rm.envMapIntensity) * alpha;
    }
  });

  return (
    <mesh
      geometry={geometry}
      material={materials}
      receiveShadow
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    />
  );
}
