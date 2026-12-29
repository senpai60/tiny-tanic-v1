import { Component, Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { Float, Text, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import EditorSceneTools from "../../../editor/EditorSceneTools";
import { useWoodPBR } from "../../../hooks/usePBRTextures";
import { useBoatStore } from "../../../store/useBoatStore";
import { useForestMapStore } from "../../../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../../../utils/device";
import { AnimeWaterOcean } from "../../../world/AnimeWater";
import CoastalSlopeTown from "../../../world/CoastalSlopeTown";
import DynamicGhibliGrass from "../../../world/DynamicGhibliGrass";
import ForestTerrain from "../../../world/ForestTerrain";
import GhibliRailway from "../../../world/GhibliRailway";
import RoadSystem from "../../../world/RoadSystem";
import TownCorridor from "../../../world/TownCorridor";
import TownProps from "../../../world/TownProps";
import TrafficSystem from "../../../traffic/TrafficSystem";
import WindTurbines from "./WindTurbines";
import { getRoadEdgeClearance, getTerrainHeight, getTerrainNormal } from "../../../world/terrainUtils";
import GhibliLODForest from "../GhibliLODForest";
import InstancedGLBForest, {
  BUSH_MODEL_PATH,
  ROCK_MODEL_PATH,
} from "../InstancedGLBForest";
import BlueprintBoat from "../parts/BlueprintBoat";

const BOATHOUSE_MODEL_PATH = "/models/boathouse.glb";

class HubAssetBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function updateBoathouseGlow(mats: THREE.MeshStandardMaterial[], delta: number): void {
  if (mats.length === 0) return;
  const tod = useBoatStore.getState().timeOfDay;
  const isDay = tod === "day";
  const target = isDay ? 0.05 : 2.4;
  const a = 1 - Math.exp(-4.0 * Math.min(delta, 0.05));
  for (const m of mats) {
    m.emissiveIntensity += (target - m.emissiveIntensity) * a;
    m.color.set(isDay ? "#6f8a9c" : "#ffffff");
  }
}

function BoathouseModel({
  position,
  rotation,
}: {
  position: [number, number, number];
  rotation: [number, number, number];
}) {
  const gltf = useGLTF(BOATHOUSE_MODEL_PATH, true);
  const { scene: cloned, winMats } = useMemo(() => {
    const c = gltf.scene.clone(true);
    const wins: THREE.MeshStandardMaterial[] = [];
    c.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = !IS_MOBILE_GPU;
        obj.receiveShadow = true;
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedList = list.map((raw) => {
          const m = raw.clone() as THREE.MeshStandardMaterial;
          if (m.isMeshStandardMaterial && (m.name === "Mat_Window_Glow" || m.name === "Mat_Door_Glow")) {
            wins.push(m);
          }
          return m;
        });
        obj.material = Array.isArray(obj.material) ? clonedList : clonedList[0];
      }
    });
    return { scene: c, winMats: wins };
  }, [gltf.scene]);

  const winMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  useEffect(() => {
    winMatsRef.current = winMats;
    return () => {
      winMatsRef.current = [];
    };
  }, [winMats]);

  useFrame((_, delta) => {
    updateBoathouseGlow(winMatsRef.current, delta);
  });

  return <primitive object={cloned} position={position} rotation={rotation} scale={1.18} />;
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

  const {
    greenTrees,
    sakuraInstances,
    backdropForest,
    rockInstances,
    bushInstances,
  } = useMemo(() => {
    const pinesSrc = mapData.props.trees;
    const sakurasSrc = mapData.props.sakuraTrees ?? [];
    const saplingsSrc = mapData.props.saplings ?? [];
    const rocksSrc = mapData.props.rocks ?? [];
    const bushesSrc = mapData.props.bushes ?? [];

    const rockCap = IS_MOBILE_GPU ? 90 : rocksSrc.length;
    const bushCap = IS_MOBILE_GPU ? 200 : bushesSrc.length;

    const varScale = (i: number) => 0.85 + (((i * 73) % 36) / 100); // 0.85..1.20x
    const MIN_TREE_NY = Math.cos((38 * Math.PI) / 180); // Skip trees on steep cliffs (>38°)
    const MIN_ROAD_CLEARANCE = 2.2; // Keep carved road shoulder corridor clear
    const tmpN = new THREE.Vector3();

    const isInUmihamaCorridor = (x: number, z: number) => {
      // Main downhill coastal town road + tightly-packed house rows
      if (x >= 262 && x <= 458 && z >= -42 && z <= 6) return true;
      // Short ridge approach connecting SE turbine hill (245, 95) -> slope top (272, -14)
      if (x >= 235 && x <= 284 && z >= -22 && z <= 102) return true;
      return false;
    };

    const canPlaceTree = (x: number, z: number) => {
      if (isInUmihamaCorridor(x, z)) return false;
      if (getRoadEdgeClearance(x, z, mapData) < MIN_ROAD_CLEARANCE) return false;
      return getTerrainNormal(x, z, mapData, tmpN).y >= MIN_TREE_NY;
    };

    // Combine all pine & sapling positions into the 2-tier painted gouache green forest
    const pines = pinesSrc
      .filter((t) => canPlaceTree(t.x, t.z))
      .map((t, i) => ({
        x: t.x,
        y: getTerrainHeight(t.x, t.z, mapData) - 0.3,
        z: t.z,
        scale: t.scale * varScale(i),
        rotY: t.rotY,
      }));

    const saplings = saplingsSrc
      .filter((t) => canPlaceTree(t.x, t.z))
      .map((t, i) => ({
        x: t.x,
        y: getTerrainHeight(t.x, t.z, mapData) - 0.45,
        z: t.z,
        scale: t.scale * 0.82 * varScale(i + 13),
        rotY: t.rotY,
      }));

    const sakuras = sakurasSrc
      .filter((t) => canPlaceTree(t.x, t.z))
      .map((t, i) => ({
        x: t.x,
        y: getTerrainHeight(t.x, t.z, mapData) - 0.3,
        z: t.z,
        scale: t.scale * varScale(i + 7),
        rotY: t.rotY,
      }));

    // Filter boulders on steep cliffs (>28°) or inside road corridors, and sink -0.25m into ground!
    const MIN_ROCK_NY = Math.cos((28 * Math.PI) / 180); // ~0.883
    const rocks = rocksSrc
      .slice(0, rockCap)
      .filter((r) => {
        if (isInUmihamaCorridor(r.x, r.z)) return false;
        if (getRoadEdgeClearance(r.x, r.z, mapData) < MIN_ROAD_CLEARANCE) return false;
        return getTerrainNormal(r.x, r.z, mapData, tmpN).y >= MIN_ROCK_NY;
      })
      .map((r, i) => ({
        x: r.x,
        y: getTerrainHeight(r.x, r.z, mapData) - 0.25,
        z: r.z,
        scale: r.scale * 0.9 * varScale(i + 3),
        rotY: r.rotY,
      }));

    const bushes = bushesSrc
      .slice(0, bushCap)
      .filter((b) => !isInUmihamaCorridor(b.x, b.z))
      .map((b, i) => ({
      x: b.x,
      y: getTerrainHeight(b.x, b.z, mapData) - 0.1,
      z: b.z,
      scale: b.scale * 1.15 * varScale(i + 19),
      rotY: b.rotY,
    }));

    // Dense painted forest wall blanketing mountain slopes directly behind Pinehaven Town & veranda homes (1 draw call!)
    const backdropCap = IS_MOBILE_GPU ? 540 : 1150;
    const backdrop: Array<{ x: number; y: number; z: number; scale: number; rotY: number }> = [];
    const hashB = (n: number) => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const MIN_BACK_NY = Math.cos((48 * Math.PI) / 180);
    for (let i = 0; i < backdropCap * 2.5 && backdrop.length < backdropCap; i++) {
      const band = i % 4;
      let bx: number;
      let bz: number;
      if (band === 0) {
        // Thick North mountain ridge rising directly behind veranda houses & Roast & Pine Café
        bx = -740 + hashB(i * 7.3) * 660;
        bz = -180 + hashB(i * 11.7) * 345;
      } else if (band === 1) {
        // West hillside enclosing town valley
        bx = -780 + hashB(i * 5.9) * 335;
        bz = 80 + hashB(i * 13.1) * 380;
      } else if (band === 2) {
        // East-north ridge framing behind Valley Mart / town bridge
        bx = -220 + hashB(i * 17.3) * 320;
        bz = -140 + hashB(i * 3.7) * 285;
      } else {
        // South-west perimeter hills behind town
        bx = -620 + hashB(i * 29.1) * 480;
        bz = 360 + hashB(i * 41.3) * 130;
      }
      if (getRoadEdgeClearance(bx, bz, mapData) < 6.0) continue;
      const by = getTerrainHeight(bx, bz, mapData);
      if (by < 8.5) continue;
      if (getTerrainNormal(bx, bz, mapData, tmpN).y < MIN_BACK_NY) continue;
      backdrop.push({
        x: bx,
        y: by - 1.4,
        z: bz,
        scale: 1.15 + hashB(i * 19.3) * 0.85,
        rotY: hashB(i * 23.7) * Math.PI * 2,
      });
    }

    return {
      greenTrees: [...pines, ...saplings],
      sakuraInstances: sakuras,
      backdropForest: backdrop,
      rockInstances: rocks,
      bushInstances: bushes,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapData.props.trees, mapData.props.sakuraTrees, mapData.props.saplings, mapData.props.rocks, mapData.props.bushes, terrainVersion]);

  const pierWood = useWoodPBR(2, 5);

  // Mutable handler slots wired cleanly by EditorSceneTools when ?editor=1 is active
  const downRef = useRef<((e: ThreeEvent<PointerEvent>) => void) | null>(null);
  const moveRef = useRef<((e: ThreeEvent<PointerEvent>) => void) | null>(null);
  const upRef = useRef<(() => void) | null>(null);

  const bindDown = useCallback((fn: (e: ThreeEvent<PointerEvent>) => void) => { downRef.current = fn; }, []);
  const bindMove = useCallback((fn: (e: ThreeEvent<PointerEvent>) => void) => { moveRef.current = fn; }, []);
  const bindUp = useCallback((fn: () => void) => { upRef.current = fn; }, []);

  const { spawn, boatYard, riverDock, overlooks } = mapData.landmarks;
  const spawnY = getTerrainHeight(spawn.x, spawn.z, mapData);
  const yardY = getTerrainHeight(boatYard.x, boatYard.z, mapData);
  const dockY = getTerrainHeight(riverDock.x, riverDock.z, mapData);

  return (
    <group>
      {/* Stylized anime ocean surface with turquoise-to-cobalt gradient, ripples & foam */}
      <AnimeWaterOcean />

      {/* Auto-slope PBR heightmap terrain */}
      <ForestTerrain
        onPointerDown={editorActive ? (e) => downRef.current?.(e) : undefined}
        onPointerMove={editorActive ? (e) => moveRef.current?.(e) : undefined}
        onPointerUp={editorActive ? () => upRef.current?.() : undefined}
      />

      {/* Smooth spline roads + coastal guardrails, utility poles & power lines */}
      <RoadSystem roads={mapData.roads} />

      {/* Cozy Pinehaven Town GLB buildings, streetlamps, fairy lights & overlook campfire */}
      <TownProps />

      {/* Dense Ghibli town corridor: overarching giant trees, JP walls, hydrangea hedges & curbs */}
      <TownCorridor />

      {/* 2-Tier LOD Kazuo Oga / Studio Ghibli Painted Gouache Forest + dense town backdrop wall */}
      <GhibliLODForest
        greenTrees={greenTrees}
        sakuraTrees={sakuraInstances}
        backdropTrees={backdropForest}
      />
      {bushInstances.length > 0 && (
        <InstancedGLBForest
          instances={bushInstances}
          modelPath={BUSH_MODEL_PATH}
          castShadow={!IS_MOBILE_GPU}
          receiveShadow
        />
      )}
      {rockInstances.length > 0 && (
        <InstancedGLBForest
          instances={rockInstances}
          modelPath={ROCK_MODEL_PATH}
          castShadow={!IS_MOBILE_GPU}
          receiveShadow
        />
      )}
      {/* Dynamic Car-Following GPU Ghibli Grass Meadow + Painted Wildflower Garden */}
      <DynamicGhibliGrass />

      {/* Boat Yard Boathouse GLB + Glowing Planning Desk */}
      <group position={[boatYard.x + 8.5, yardY - 0.12, boatYard.z]} rotation={[0, boatYard.rotY - Math.PI / 2, 0]}>
        <HubAssetBoundary>
          <Suspense fallback={null}>
            <BoathouseModel position={[0, 0, 0]} rotation={[0, 0, 0]} />
          </Suspense>
        </HubAssetBoundary>
        <Text
          position={[0, 8.8, 4.8]}
          fontSize={0.52}
          fontWeight={800}
          color="#fcd34d"
          outlineWidth={0.06}
          outlineColor="#1f1712"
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

      {/* Towering anime wind turbines along the highest ridge lines */}
      <WindTurbines />

      {/* Kamakura/Ghibli coastal slope town descending from the SE turbine ridge toward the ocean */}
      <CoastalSlopeTown />

      {/* Scenic closed-loop railway & painted crimson-cream Ghibli locomotive engine */}
      <GhibliRailway />

      {/* Lightweight point-based, viewport-gated country traffic (mint kei + rust wagon) */}
      <TrafficSystem />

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

useGLTF.preload(BOATHOUSE_MODEL_PATH, true);
