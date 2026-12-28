import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import {
  GROUND_NORMAL_SCALE,
  ROCK_NORMAL_SCALE,
  SAND_NORMAL_SCALE,
  useGroundPBR,
  useRockPBR,
  useSandPBR,
} from "../hooks/usePBRTextures";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { getTerrainDims } from "./terrainUtils";

/**
 * 3-Material 1K PBR rectangular heightmap terrain:
 *   - Group 0: ground_* (lush mossy emerald hills & meadows)
 *   - Group 1: rock_*   (steep coastal & Cloudpeak alpine cliffs, normal.y < 0.78)
 *   - Group 2: sand_*   (coastal sandy beaches, Harbor Cove shoreline & riverbeds, y < 2.2)
 * Wet-rain roughness floor clamped >= 0.48 (zero harsh glare streaks).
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

  const groundPBR = useGroundPBR(56, 36);
  const rockPBR = useRockPBR(42, 28);
  const sandPBR = useSandPBR(48, 32);

  const groundMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rockMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const sandMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const geometry = useMemo(() => {
    const { heights } = mapData.terrain;
    const { sizeX, sizeZ, segmentsX, segmentsZ } = getTerrainDims(mapData);
    const geo = new THREE.PlaneGeometry(sizeX, sizeZ, segmentsX, segmentsZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, heights[i] ?? 0);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    const idxAttr = geo.index;
    const norAttr = geo.attributes.normal as THREE.BufferAttribute;
    if (idxAttr) {
      const groundIdx: number[] = [];
      const rockIdx: number[] = [];
      const sandIdx: number[] = [];
      for (let i = 0; i < idxAttr.count; i += 3) {
        const a = idxAttr.getX(i);
        const b = idxAttr.getX(i + 1);
        const c = idxAttr.getX(i + 2);
        const avgNy = (norAttr.getY(a) + norAttr.getY(b) + norAttr.getY(c)) / 3;
        const avgY = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
        if (avgNy < 0.78) {
          rockIdx.push(a, b, c);
        } else if (avgY < 2.2) {
          sandIdx.push(a, b, c);
        } else {
          groundIdx.push(a, b, c);
        }
      }
      const merged = new Uint32Array(
        groundIdx.length + rockIdx.length + sandIdx.length
      );
      merged.set(groundIdx, 0);
      merged.set(rockIdx, groundIdx.length);
      merged.set(sandIdx, groundIdx.length + rockIdx.length);
      geo.setIndex(new THREE.BufferAttribute(merged, 1));
      geo.clearGroups();
      geo.addGroup(0, groundIdx.length, 0);
      geo.addGroup(groundIdx.length, rockIdx.length, 1);
      geo.addGroup(groundIdx.length + rockIdx.length, sandIdx.length, 2);
    }

    geo.computeBoundingSphere();
    return geo;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainVersion, mapData.terrain.size, mapData.terrain.sizeX, mapData.terrain.sizeZ]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const materials = useMemo(() => {
    const gMat = new THREE.MeshStandardMaterial({
      color: "#8eb584",
      map: groundPBR.map,
      normalMap: groundPBR.normalMap,
      normalScale: GROUND_NORMAL_SCALE,
      roughnessMap: groundPBR.roughnessMap,
      roughness: 0.94,
    });
    const rMat = new THREE.MeshStandardMaterial({
      color: "#b8aba0",
      map: rockPBR.map,
      normalMap: rockPBR.normalMap,
      normalScale: ROCK_NORMAL_SCALE,
      roughnessMap: rockPBR.roughnessMap,
      roughness: 0.95,
    });
    const sMat = new THREE.MeshStandardMaterial({
      color: "#f2e2c4",
      map: sandPBR.map,
      normalMap: sandPBR.normalMap,
      normalScale: SAND_NORMAL_SCALE,
      roughnessMap: sandPBR.roughnessMap,
      roughness: 0.92,
    });
    return [gMat, rMat, sMat];
  }, [groundPBR, rockPBR, sandPBR]);

  useEffect(() => {
    groundMatRef.current = materials[0];
    rockMatRef.current = materials[1];
    sandMatRef.current = materials[2];
    return () => {
      materials[0].dispose();
      materials[1].dispose();
      materials[2].dispose();
    };
  }, [materials]);

  useFrame((_, delta) => {
    const raining = useBoatStore.getState().isRaining;
    const alpha = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    const targetGroundR = raining ? 0.48 : 0.94;
    const targetRockR = raining ? 0.52 : 0.95;
    const targetSandR = raining ? 0.44 : 0.92;
    const targetEnv = raining ? 0.95 : 0.65;

    const gm = groundMatRef.current;
    const rm = rockMatRef.current;
    const sm = sandMatRef.current;
    if (gm) {
      gm.roughness += (targetGroundR - gm.roughness) * alpha;
      gm.envMapIntensity += (targetEnv - gm.envMapIntensity) * alpha;
    }
    if (rm) {
      rm.roughness += (targetRockR - rm.roughness) * alpha;
      rm.envMapIntensity += (targetEnv - rm.envMapIntensity) * alpha;
    }
    if (sm) {
      sm.roughness += (targetSandR - sm.roughness) * alpha;
      sm.envMapIntensity += (targetEnv - sm.envMapIntensity) * alpha;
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
