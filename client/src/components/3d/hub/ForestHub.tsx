import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Float, Text } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import EditorSceneTools from "../../../editor/EditorSceneTools";
import {
  ROCK_NORMAL_SCALE,
  useRockPBR,
  useWoodPBR,
  WOOD_NORMAL_SCALE,
} from "../../../hooks/usePBRTextures";
import { useBoatStore } from "../../../store/useBoatStore";
import { useForestMapStore } from "../../../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../../../utils/device";
import ForestTerrain from "../../../world/ForestTerrain";
import RoadSystem from "../../../world/RoadSystem";
import { getTerrainHeight } from "../../../world/terrainUtils";
import type { PropEntry } from "../../../world/terrainUtils";
import InstancedGLBForest from "../InstancedGLBForest";
import BlueprintBoat from "../parts/BlueprintBoat";

function InstancedGroundProps({
  items,
  geometry,
  color,
  yFactor,
  useRock,
}: {
  items: PropEntry[];
  geometry: THREE.BufferGeometry;
  color: string;
  yFactor: number;
  useRock?: boolean;
}) {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const rockPBR = useRockPBR(1, 1);
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const y = getTerrainHeight(it.x, it.z, mapData);
      dummy.position.set(it.x, y + yFactor * it.scale, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.set(it.scale * 1.1, it.scale * 0.78, it.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, yFactor, terrainVersion]);

  if (items.length === 0) return null;

  return (
    <instancedMesh ref={ref} args={[geometry, undefined, items.length]} castShadow={!IS_MOBILE_GPU} receiveShadow>
      <meshStandardMaterial
        color={color}
        map={useRock ? rockPBR.map : undefined}
        normalMap={useRock ? rockPBR.normalMap : undefined}
        normalScale={useRock ? ROCK_NORMAL_SCALE : undefined}
        roughnessMap={useRock ? rockPBR.roughnessMap : undefined}
        roughness={0.94}
        flatShading={!useRock}
      />
    </instancedMesh>
  );
}

/**
 * 100% Data-Driven HUB_FOREST powered by src/data/forestMapData.json
 * (and live-editable via ?editor=1). Zero arcade ground chevrons!
 */
export default function ForestHub() {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const editorActive = useForestMapStore((s) => s.editorActive);
  const boatReadyAtDock = useBoatStore((s) => s.boatReadyAtDock);
  const boatBlueprint = useBoatStore((s) => s.boatBlueprint);

  const cabinWood = useWoodPBR(2, 1);
  const pierWood = useWoodPBR(2, 5);

  const bushGeo = useMemo(() => new THREE.IcosahedronGeometry(0.65, 0), []);
  const rockGeo = useMemo(() => new THREE.DodecahedronGeometry(0.75, 0), []);
  useEffect(() => () => { bushGeo.dispose(); rockGeo.dispose(); }, [bushGeo, rockGeo]);

  // Mutable handler slots wired cleanly by EditorSceneTools when ?editor=1 is active
  const downRef = useRef<((e: ThreeEvent<PointerEvent>) => void) | null>(null);
  const moveRef = useRef<((e: ThreeEvent<PointerEvent>) => void) | null>(null);
  const upRef = useRef<(() => void) | null>(null);

  const bindDown = useCallback((fn: (e: ThreeEvent<PointerEvent>) => void) => { downRef.current = fn; }, []);
  const bindMove = useCallback((fn: (e: ThreeEvent<PointerEvent>) => void) => { moveRef.current = fn; }, []);
  const bindUp = useCallback((fn: () => void) => { upRef.current = fn; }, []);

  const treeInstances = useMemo(() => {
    const src = mapData.props.trees;
    const limit = IS_MOBILE_GPU ? Math.round(src.length * 0.65) : src.length;
    return src.slice(0, limit).map((t, i) => ({
      x: t.x,
      y: getTerrainHeight(t.x, t.z, mapData),
      z: t.z,
      scale: t.scale,
      rotY: t.rotY,
      tint: (Math.sin(i * 19.3) * 0.5 + 0.5),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapData.props.trees, terrainVersion]);

  const { spawn, boatYard, riverDock, overlooks } = mapData.landmarks;
  const spawnY = getTerrainHeight(spawn.x, spawn.z, mapData);
  const yardY = getTerrainHeight(boatYard.x, boatYard.z, mapData);
  const dockY = getTerrainHeight(riverDock.x, riverDock.z, mapData);

  return (
    <group>
      {/* Surrounding coastal ocean / river water plane */}
      <mesh position={[0, -0.45, -180]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1800, 1400]} />
        <meshStandardMaterial color="#185269" roughness={0.22} metalness={0.45} />
      </mesh>

      {/* Auto-slope PBR heightmap terrain */}
      <ForestTerrain
        onPointerDown={editorActive ? (e) => downRef.current?.(e) : undefined}
        onPointerMove={editorActive ? (e) => moveRef.current?.(e) : undefined}
        onPointerUp={editorActive ? () => upRef.current?.() : undefined}
      />

      {/* Smooth spline roads + auto guardrails, stone walls & roadside curve chevrons */}
      <RoadSystem roads={mapData.roads} />

      {/* Instanced GLB Pine Forest (/models/pine_tree.glb) */}
      <InstancedGLBForest
        instances={treeInstances}
        castShadow={!IS_MOBILE_GPU}
        receiveShadow
        baseScale={1}
      />

      {/* Instanced boulders & bushes snapped to terrain height */}
      <InstancedGroundProps items={mapData.props.rocks} geometry={rockGeo} color="#c8c6c2" yFactor={0.34} useRock />
      <InstancedGroundProps items={mapData.props.bushes} geometry={bushGeo} color="#2d6338" yFactor={0.4} />

      {/* Boat Yard Cabin + Glowing Planning Desk */}
      <group position={[boatYard.x + 8.5, yardY, boatYard.z]} rotation={[0, boatYard.rotY, 0]}>
        <mesh position={[0, 1.65, 0]} castShadow receiveShadow>
          <boxGeometry args={[5.6, 3.3, 5.4]} />
          <meshStandardMaterial
            color="#bd9674"
            map={cabinWood.map}
            normalMap={cabinWood.normalMap}
            normalScale={WOOD_NORMAL_SCALE}
            roughnessMap={cabinWood.roughnessMap}
            roughness={0.85}
          />
        </mesh>
        <mesh position={[0, 3.8, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[4.5, 1.7, 4]} />
          <meshStandardMaterial color="#3b2618" roughness={0.85} flatShading />
        </mesh>
        <mesh position={[-2.83, 1.5, 0]}>
          <boxGeometry args={[0.08, 1.25, 2.05]} />
          <meshStandardMaterial color="#fde68a" emissive="#f59e0b" emissiveIntensity={1.8} toneMapped={false} />
        </mesh>
        <mesh position={[-2.88, 2.85, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <boxGeometry args={[3.6, 0.68, 0.12]} />
          <meshStandardMaterial color="#2b1b12" roughness={0.6} />
        </mesh>
        <Text
          position={[-2.97, 2.85, 0]}
          rotation={[0, -Math.PI / 2, 0]}
          fontSize={0.34}
          fontWeight={700}
          color="#fcd34d"
          anchorX="center"
          anchorY="middle"
        >
          BOAT YARD
        </Text>
      </group>
      <group position={[boatYard.x + 3.5, yardY, boatYard.z]}>
        <mesh position={[0, 0.55, 0]}>
          <boxGeometry args={[1.15, 1.1, 2.1]} />
          <meshStandardMaterial color="#8d5524" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.0, 2.35, 28]} />
          <meshBasicMaterial color="#fbbf24" transparent opacity={0.85} depthWrite={false} />
        </mesh>
      </group>

      {/* River Launch Dock + Pier + Moored Custom Boat */}
      <group position={[riverDock.x, Math.max(0.2, dockY), riverDock.z]} rotation={[0, riverDock.rotY, 0]}>
        <mesh position={[0, 0.15, -9]} castShadow receiveShadow>
          <boxGeometry args={[5.4, 0.24, 18]} />
          <meshStandardMaterial
            color="#c8a684"
            map={pierWood.map}
            normalMap={pierWood.normalMap}
            normalScale={WOOD_NORMAL_SCALE}
            roughnessMap={pierWood.roughnessMap}
            roughness={0.85}
          />
        </mesh>
        {boatReadyAtDock && (
          <>
            <group position={[6.8, -0.5, -13]}>
              <Float speed={1.8} rotationIntensity={0.05} floatIntensity={0.14}>
                <BlueprintBoat blueprint={boatBlueprint} />
              </Float>
            </group>
            <mesh position={[0, 0.35, -12]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[1.6, 1.95, 28]} />
              <meshBasicMaterial color="#4ade80" transparent opacity={0.82} depthWrite={false} />
            </mesh>
          </>
        )}
      </group>

      {/* Spawn marker indicator in Editor mode */}
      {editorActive && (
        <mesh position={[spawn.x, spawnY + 1.2, spawn.z]}>
          <coneGeometry args={[1.1, 2.4, 6]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.75} />
        </mesh>
      )}

      {/* Scenic Overlook signposts */}
      {overlooks.map((ov, i) => {
        const oy = getTerrainHeight(ov.x, ov.z, mapData);
        return (
          <group key={i} position={[ov.x, oy, ov.z]} rotation={[0, ov.rotY, 0]}>
            <mesh position={[0, 1.0, 0]}>
              <cylinderGeometry args={[0.08, 0.1, 2.0, 6]} />
              <meshStandardMaterial color="#4a3222" roughness={0.92} />
            </mesh>
            <mesh position={[0, 1.85, 0]}>
              <boxGeometry args={[2.8, 0.52, 0.1]} />
              <meshStandardMaterial color="#5c3a21" roughness={0.86} />
            </mesh>
            <Text position={[0, 1.85, 0.08]} fontSize={0.2} color="#fef3c7" anchorX="center" anchorY="middle">
              {ov.name}
            </Text>
          </group>
        );
      })}

      {/* Developer-Only 3D World Editor camera + gizmos */}
      {editorActive && (
        <EditorSceneTools
          onBrushDown={bindDown}
          onBrushMove={bindMove}
          onBrushUp={bindUp}
        />
      )}
    </group>
  );
}
