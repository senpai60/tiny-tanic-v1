import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Float, Text } from "@react-three/drei";
import * as THREE from "three";
import {
  BOAT_YARD_T,
  BRIDGE_INFO,
  CULL_RADIUS,
  FOREST_WATER_Y,
  getNearestRoadInfo,
  HUB_LAMPS,
  INSTANCED_BOULDERS,
  LANDMARKS,
  ROAD_FENCES,
  ROAD_SAMPLES,
  ROAD_WIDTH,
  SIGNPOSTS,
  TREE_CELLS,
  VALLEY_HILLS,
} from "../../../config/forestConfig";
import type {
  FenceRun,
  SignpostSpec,
  TreeCell,
} from "../../../config/forestConfig";
import {
  GROUND_NORMAL_SCALE,
  ROCK_NORMAL_SCALE,
  useGroundPBR,
  useRockPBR,
  useWoodPBR,
  WOOD_NORMAL_SCALE,
} from "../../../hooks/usePBRTextures";
import { useBoatStore } from "../../../store/useBoatStore";
import { IS_MOBILE_GPU } from "../../../utils/device";
import InstancedGLBForest from "../InstancedGLBForest";
import BlueprintBoat from "../parts/BlueprintBoat";

/**
 * Generates a crisp glowing chevron arrow texture for the Forza Horizon 3D racing line.
 */
function createChevronTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Outer soft glow halo
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(22, 86);
    ctx.lineTo(64, 34);
    ctx.lineTo(106, 86);
    ctx.stroke();

    // Crisp bright inner chevron core
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(22, 86);
    ctx.lineTo(64, 34);
    ctx.lineTo(106, 86);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const GUIDE_CHEVRON_COUNT = 18;
const GUIDE_STEP_SAMPLES = 2; // Spacing along the road spline ahead of player

/**
 * Forza Horizon–style dynamic 3D floating pathfinding guide chevrons.
 * Always leads forward from the car/player's current road position toward the active landmark:
 *   - Amber/Gold (#fbbf24) -> Boat Yard (before boat is delivered)
 *   - Emerald (#4ade80)    -> River Launch Dock (after boat is delivered!)
 * Zero React re-renders: animated smoothly inside useFrame().
 */
function ForzaGuidePath() {
  const chevronTex = useMemo(() => createChevronTexture(), []);
  const meshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const matRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const { camera } = useThree();

  useEffect(() => () => chevronTex.dispose(), [chevronTex]);

  useFrame((state) => {
    const boatReady = useBoatStore.getState().boatReadyAtDock;
    const targetIdx = boatReady
      ? ROAD_SAMPLES.length - 1
      : Math.round(BOAT_YARD_T * (ROAD_SAMPLES.length - 1));
    const guideColor = boatReady ? "#4ade80" : "#fbbf24";

    const nearest = getNearestRoadInfo(camera.position.x, camera.position.z);
    const startIdx = nearest.sample.i;
    const dir = targetIdx >= startIdx ? 1 : -1;
    const t = state.clock.elapsedTime;

    for (let i = 0; i < GUIDE_CHEVRON_COUNT; i++) {
      const m = meshRefs.current[i];
      const mat = matRefs.current[i];
      if (!m || !mat) continue;

      const sIdx = startIdx + dir * (2 + i * GUIDE_STEP_SAMPLES);
      if (
        (dir > 0 && sIdx > targetIdx) ||
        (dir < 0 && sIdx < targetIdx) ||
        sIdx < 0 ||
        sIdx >= ROAD_SAMPLES.length
      ) {
        m.visible = false;
        continue;
      }

      const s = ROAD_SAMPLES[sIdx];
      m.visible = true;
      m.position.set(s.x, 0.24, s.z);
      // Point chevron cleanly along travel direction (flat on road surface)
      const heading = Math.atan2(s.tx * dir, s.tz * dir);
      m.rotation.set(-Math.PI / 2, 0, -heading + Math.PI);

      // Animated flowing chase wave toward the objective
      const wave = 0.5 + 0.5 * Math.sin(t * 5.2 - i * 0.55);
      const distFade = 1 - i / GUIDE_CHEVRON_COUNT;
      mat.color.set(guideColor);
      mat.opacity = (0.28 + wave * 0.58) * (0.45 + 0.55 * distFade);
    }
  });

  return (
    <group>
      {Array.from({ length: GUIDE_CHEVRON_COUNT }).map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            meshRefs.current[i] = el;
          }}
        >
          <planeGeometry args={[3.4, 3.4]} />
          <meshBasicMaterial
            ref={(el) => {
              matRefs.current[i] = el;
            }}
            map={chevronTex}
            color="#fbbf24"
            transparent
            opacity={0.7}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

function createRoadRibbonGeometry(width: number, y: number): THREE.BufferGeometry {
  const n = ROAD_SAMPLES.length;
  const positions = new Float32Array(n * 2 * 3);
  const indices: number[] = [];
  const half = width / 2;

  for (let i = 0; i < n; i++) {
    const s = ROAD_SAMPLES[i];
    const vIdx = i * 6;
    positions[vIdx] = s.x - s.nx * half;
    positions[vIdx + 1] = y;
    positions[vIdx + 2] = s.z - s.nz * half;
    positions[vIdx + 3] = s.x + s.nx * half;
    positions[vIdx + 4] = y;
    positions[vIdx + 5] = s.z + s.nz * half;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function WindingRoadMesh({
  roadMatRef,
}: {
  roadMatRef: { current: THREE.MeshStandardMaterial | null };
}) {
  const shoulderGeo = useMemo(
    () => createRoadRibbonGeometry(ROAD_WIDTH + 2.8, 0.018),
    []
  );
  const roadGeo = useMemo(() => createRoadRibbonGeometry(ROAD_WIDTH, 0.036), []);

  useEffect(() => {
    return () => {
      shoulderGeo.dispose();
      roadGeo.dispose();
    };
  }, [shoulderGeo, roadGeo]);

  return (
    <group>
      <mesh geometry={shoulderGeo} receiveShadow>
        <meshStandardMaterial color="#655941" roughness={0.99} />
      </mesh>
      <mesh geometry={roadGeo} receiveShadow>
        <meshStandardMaterial ref={roadMatRef} color="#9c805e" roughness={0.96} />
      </mesh>
    </group>
  );
}

/**
 * Spatial occlusion-culled GLB pine forest:
 * Splits 800+ pines into 140x140m cells and hides any cell beyond CULL_RADIUS (fog wall!)
 * so mobile GPUs stay silky smooth at 60 FPS across the giant ~2,500u island.
 */
function CulledForestCells() {
  const cellRefs = useRef<(THREE.Group | null)[]>([]);
  const lastCheckPos = useRef({ x: 9999, z: 9999 });
  const { camera } = useThree();

  const preparedCells = useMemo<
    Array<{ cell: TreeCell; instances: Array<{ x: number; y: number; z: number; scale: number; rotY: number; tint: number }> }>
  >(() => {
    return TREE_CELLS.map((cell) => {
      const limit = IS_MOBILE_GPU
        ? Math.max(1, Math.round(cell.items.length * 0.62))
        : cell.items.length;
      return {
        cell,
        instances: cell.items.slice(0, limit).map((t) => ({
          x: t.x,
          y: 0,
          z: t.z,
          scale: 0.8 + t.tint * 0.72,
          rotY: t.rotY,
          tint: t.tint,
        })),
      };
    });
  }, []);

  useFrame(() => {
    const cx = camera.position.x;
    const cz = camera.position.z;
    if (Math.hypot(cx - lastCheckPos.current.x, cz - lastCheckPos.current.z) < 12) {
      return;
    }
    lastCheckPos.current.x = cx;
    lastCheckPos.current.z = cz;

    for (let i = 0; i < preparedCells.length; i++) {
      const grp = cellRefs.current[i];
      if (!grp) continue;
      const cell = preparedCells[i].cell;
      const d = Math.hypot(cx - cell.cx, cz - cell.cz);
      grp.visible = d <= CULL_RADIUS;
    }
  });

  return (
    <group>
      {preparedCells.map(({ cell, instances }, i) => (
        <group
          key={cell.key}
          ref={(el) => {
            cellRefs.current[i] = el;
          }}
        >
          <InstancedGLBForest
            instances={instances}
            castShadow={false}
            receiveShadow
            baseScale={1}
          />
        </group>
      ))}
    </group>
  );
}

function InstancedBoulders() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const boulderRock = useRockPBR(1, 1);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < INSTANCED_BOULDERS.length; i++) {
      const b = INSTANCED_BOULDERS[i];
      dummy.position.set(b.x, b.scale * 0.3, b.z);
      dummy.rotation.set(b.tint * 0.3, b.rotY, (b.tint - 0.5) * 0.2);
      dummy.scale.set(b.scale * 1.1, b.scale * 0.72, b.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, INSTANCED_BOULDERS.length]}>
      <dodecahedronGeometry args={[0.72, 0]} />
      <meshStandardMaterial
        color="#c8c6c2"
        map={boulderRock.map}
        normalMap={boulderRock.normalMap}
        normalScale={ROCK_NORMAL_SCALE}
        roughnessMap={boulderRock.roughnessMap}
        roughness={0.95}
      />
    </instancedMesh>
  );
}

function ValleyHills() {
  const hillRock = useRockPBR(4, 3);
  return (
    <group>
      {VALLEY_HILLS.map((h) => (
        <group key={h.id} position={[h.x, 0, h.z]} rotation={[0, h.rotY, 0]}>
          <mesh
            position={[0, h.scale[1] * 0.3, 0]}
            scale={h.scale}
            receiveShadow
          >
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial
              color={h.color}
              map={hillRock.map}
              normalMap={hillRock.normalMap}
              normalScale={ROCK_NORMAL_SCALE}
              roughnessMap={hillRock.roughnessMap}
              roughness={0.96}
            />
          </mesh>
          {/* Crisp snow caps for the eastern Snowy Mountain massif (like The Forest map!) */}
          {h.snowy && (
            <mesh
              position={[0, h.scale[1] * 0.78, 0]}
              scale={[h.scale[0] * 0.58, h.scale[1] * 0.42, h.scale[2] * 0.58]}
            >
              <coneGeometry args={[1.15, 1.35, 6]} />
              <meshStandardMaterial color="#e8eef5" roughness={0.85} flatShading />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

function GeeseLakeAndSinkhole() {
  const { geeseLake, sinkhole } = LANDMARKS;
  const rockPBR = useRockPBR(4, 2);
  return (
    <group>
      {/* Geese Lake scenic shoreline */}
      <mesh
        position={[geeseLake.x, 0.05, geeseLake.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[geeseLake.radius, 32]} />
        <meshStandardMaterial
          color="#1e6f8c"
          roughness={0.18}
          metalness={0.5}
        />
      </mesh>
      <mesh
        position={[geeseLake.x, 0.02, geeseLake.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <ringGeometry args={[geeseLake.radius - 1.2, geeseLake.radius + 4.5, 32]} />
        <meshStandardMaterial color="#8f7d60" roughness={0.98} />
      </mesh>

      {/* Iconic Central Sinkhole deep abyss crater */}
      <group position={[sinkhole.x, 0, sinkhole.z]}>
        {/* Dark abyss bottom */}
        <mesh position={[0, -0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[sinkhole.radius - 1, 28]} />
          <meshStandardMaterial color="#0b1218" roughness={1} />
        </mesh>
        {/* Jagged rocky crater rim */}
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[sinkhole.radius, 5.5, 7, 24]} />
          <meshStandardMaterial
            color="#4b4744"
            map={rockPBR.map}
            normalMap={rockPBR.normalMap}
            normalScale={ROCK_NORMAL_SCALE}
            roughness={0.96}
          />
        </mesh>
      </group>
    </group>
  );
}

function RoadSign({ spec }: { spec: SignpostSpec }) {
  const isLeft = spec.arrowDir === "left";
  const isRight = spec.arrowDir === "right";
  const tipX = isLeft ? -1.45 : isRight ? 1.45 : 0;
  const tipRotZ = isLeft ? Math.PI / 2 : isRight ? -Math.PI / 2 : 0;

  return (
    <group position={[spec.x, 0, spec.z]} rotation={[0, spec.rotY, 0]}>
      <mesh position={[0, 1.05, 0]}>
        <cylinderGeometry args={[0.08, 0.1, 2.1, 6]} />
        <meshStandardMaterial color="#4a3222" roughness={0.92} />
      </mesh>
      <mesh position={[0, 1.85, 0.06]}>
        <boxGeometry args={[2.55, 0.56, 0.1]} />
        <meshStandardMaterial color="#6b4423" roughness={0.86} />
      </mesh>
      {spec.arrowDir === "forward" ? (
        <mesh position={[0, 2.34, 0.06]}>
          <coneGeometry args={[0.26, 0.42, 4]} />
          <meshStandardMaterial color="#a47148" roughness={0.82} flatShading />
        </mesh>
      ) : (
        <mesh position={[tipX, 1.85, 0.06]} rotation={[0, 0, tipRotZ]}>
          <coneGeometry args={[0.3, 0.44, 4]} />
          <meshStandardMaterial color="#a47148" roughness={0.82} flatShading />
        </mesh>
      )}
      <Text
        position={[0, 1.85, 0.125]}
        fontSize={0.21}
        color="#fef3c7"
        anchorX="center"
        anchorY="middle"
      >
        {spec.label}
      </Text>
    </group>
  );
}

function WoodenFence({ run }: { run: FenceRun }) {
  const dx = run.x2 - run.x1;
  const dz = run.z2 - run.z1;
  const length = Math.hypot(dx, dz);
  const midX = (run.x1 + run.x2) / 2;
  const midZ = (run.z1 + run.z2) / 2;
  const rotY = Math.atan2(dx, dz);
  const postPositions = Array.from({ length: run.posts }, (_, i) => {
    const f = run.posts > 1 ? i / (run.posts - 1) : 0;
    return [run.x1 + dx * f, run.z1 + dz * f] as const;
  });

  return (
    <group>
      {postPositions.map(([px, pz], i) => (
        <mesh key={i} position={[px, 0.48, pz]}>
          <boxGeometry args={[0.15, 0.96, 0.15]} />
          <meshStandardMaterial color="#5c3a21" roughness={0.92} flatShading />
        </mesh>
      ))}
      <mesh position={[midX, 0.72, midZ]} rotation={[0, rotY, 0]}>
        <boxGeometry args={[0.075, 0.11, length]} />
        <meshStandardMaterial color="#7c5233" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[midX, 0.38, midZ]} rotation={[0, rotY, 0]}>
        <boxGeometry args={[0.075, 0.11, length]} />
        <meshStandardMaterial color="#7c5233" roughness={0.9} flatShading />
      </mesh>
    </group>
  );
}

/**
 * Only enables actual Three.js pointLights on the closest nearby lampposts
 * so the GPU fragment shader stays super fast across the whole peninsula!
 */
function CulledLampposts() {
  const lightRefs = useRef<(THREE.PointLight | null)[]>([]);
  const { camera } = useThree();

  useFrame(() => {
    const cx = camera.position.x;
    const cz = camera.position.z;
    for (let i = 0; i < HUB_LAMPS.length; i++) {
      const l = lightRefs.current[i];
      if (!l) continue;
      const spec = HUB_LAMPS[i];
      l.visible = Math.hypot(cx - spec.x, cz - spec.z) <= 85;
    }
  });

  return (
    <group>
      {HUB_LAMPS.map((lamp, i) => (
        <group key={lamp.id} position={[lamp.x, 0, lamp.z]}>
          <mesh position={[0, 1.4, 0]}>
            <cylinderGeometry args={[0.075, 0.115, 2.8, 6]} />
            <meshStandardMaterial color="#3b2618" roughness={0.92} flatShading />
          </mesh>
          <mesh position={[0, 2.58, 0]}>
            <sphereGeometry args={[0.17, 8, 8]} />
            <meshStandardMaterial
              color="#fff4d6"
              emissive={lamp.tint}
              emissiveIntensity={2.3}
            />
          </mesh>
          <pointLight
            ref={(el) => {
              lightRefs.current[i] = el;
            }}
            position={[0, 2.45, 0]}
            color={lamp.tint}
            intensity={12}
            distance={18}
            decay={2}
            visible={false}
          />
        </group>
      ))}
    </group>
  );
}

function ForestBridgeAndStream() {
  const { x, z, rotY, width, length } = BRIDGE_INFO;
  const hw = width / 2;
  const plankCount = 14;
  const bridgeWood = useWoodPBR(2, 1);

  return (
    <group position={[x, 0, z]} rotation={[0, rotY, 0]}>
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[180, 11.5]} />
        <meshStandardMaterial color="#25748c" roughness={0.2} metalness={0.45} />
      </mesh>
      {Array.from({ length: plankCount }).map((_, i) => {
        const pz = -length / 2 + ((i + 0.5) * length) / plankCount;
        return (
          <mesh key={i} position={[0, 0.24, pz]} receiveShadow>
            <boxGeometry args={[width, 0.14, length / plankCount - 0.12]} />
            <meshStandardMaterial
              color={i % 2 === 0 ? "#c8a684" : "#b89572"}
              map={bridgeWood.map}
              normalMap={bridgeWood.normalMap}
              normalScale={WOOD_NORMAL_SCALE}
              roughnessMap={bridgeWood.roughnessMap}
              roughness={0.85}
            />
          </mesh>
        );
      })}
      {([-1, 1] as const).map((dir) => (
        <mesh
          key={dir}
          position={[0, 0.12, dir * (length / 2 + 1.1)]}
          rotation={[dir * 0.11, 0, 0]}
        >
          <boxGeometry args={[width, 0.12, 2.4]} />
          <meshStandardMaterial color="#7d5332" roughness={0.88} />
        </mesh>
      ))}
      {([-hw + 0.18, hw - 0.18] as const).map((rx) => (
        <mesh key={rx} position={[rx, 0.96, 0]}>
          <boxGeometry args={[0.14, 0.12, length]} />
          <meshStandardMaterial color="#5c3a21" roughness={0.88} />
        </mesh>
      ))}
    </group>
  );
}

function LaunchBeacon() {
  const beamRef = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!beamRef.current) return;
    const mat = beamRef.current.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.2 + Math.sin(state.clock.elapsedTime * 3.0) * 0.08;
  });

  return (
    <mesh
      ref={beamRef}
      position={[LANDMARKS.riverDock.pierX, 11, LANDMARKS.riverDock.pierZEnd + 3.0]}
    >
      <cylinderGeometry args={[0.5, 1.5, 22, 16, 1, true]} />
      <meshBasicMaterial
        color="#4ade80"
        transparent
        opacity={0.22}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

export default function ForestHub() {
  const boatReadyAtDock = useBoatStore((state) => state.boatReadyAtDock);
  const boatBlueprint = useBoatStore((state) => state.boatBlueprint);
  const { dropZone, boatYard, riverDock } = LANDMARKS;
  const pierLen = Math.abs(riverDock.pierZEnd - riverDock.pierZStart);
  const pierMidZ = (riverDock.pierZStart + riverDock.pierZEnd) / 2;

  const groundPBR = useGroundPBR(60, 60);
  const cabinWood = useWoodPBR(2, 1);
  const pierWood = useWoodPBR(2, 5);

  const groundMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const roadMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((_, delta) => {
    const raining = useBoatStore.getState().isRaining;
    const alpha = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    const targetRough = raining ? 0.2 : 0.95;
    const targetEnv = raining ? 1.5 : 1.0;
    if (groundMatRef.current) {
      groundMatRef.current.roughness += (targetRough - groundMatRef.current.roughness) * alpha;
      groundMatRef.current.envMapIntensity += (targetEnv - groundMatRef.current.envMapIntensity) * alpha;
    }
    if (roadMatRef.current) {
      roadMatRef.current.roughness += (targetRough - roadMatRef.current.roughness) * alpha;
      roadMatRef.current.envMapIntensity += (targetEnv - roadMatRef.current.envMapIntensity) * alpha;
    }
  });

  return (
    <group>
      {/* Vast surrounding coastal ocean around The Forest-style peninsula */}
      <mesh position={[0, FOREST_WATER_Y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1800, 1800]} />
        <meshStandardMaterial color="#185269" roughness={0.24} metalness={0.45} />
      </mesh>

      {/* Main island peninsula landmass with real 1K PBR forest ground */}
      <mesh position={[0, -0.5, 10]} receiveShadow>
        <cylinderGeometry args={[430, 445, 1.0, 42]} />
        <meshStandardMaterial
          ref={groundMatRef}
          color="#a4b89c"
          map={groundPBR.map}
          normalMap={groundPBR.normalMap}
          normalScale={GROUND_NORMAL_SCALE}
          roughnessMap={groundPBR.roughnessMap}
          roughness={0.95}
        />
      </mesh>

      {/* Grand winding road + Forza Horizon glowing floating chevron guide */}
      <WindingRoadMesh roadMatRef={roadMatRef} />
      <ForzaGuidePath />

      {/* Iconic Forest Island landmarks */}
      <GeeseLakeAndSinkhole />
      <ForestBridgeAndStream />

      {/* 0% SW Coastal Drop Zone clearing pad */}
      <mesh
        position={[dropZone.x, 0.04, dropZone.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[dropZone.radius, 28]} />
        <meshStandardMaterial color="#b09c7b" roughness={0.98} />
      </mesh>

      {/* ~64% Boat Yard clearing + cabin + glowing desk */}
      <mesh
        position={[boatYard.padX, 0.04, boatYard.padZ]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[boatYard.padRadius, 28]} />
        <meshStandardMaterial color="#9c8666" roughness={0.98} />
      </mesh>
      <group position={boatYard.cabinPos}>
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
          <meshStandardMaterial
            color="#fde68a"
            emissive="#f59e0b"
            emissiveIntensity={1.6}
          />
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
      <group position={[boatYard.deskPos.x, 0, boatYard.deskPos.z]}>
        <mesh position={[0, 0.55, 0]}>
          <boxGeometry args={[1.15, 1.1, 2.1]} />
          <meshStandardMaterial color="#8d5524" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.0, 2.32, 28]} />
          <meshBasicMaterial
            color="#fbbf24"
            transparent
            opacity={0.82}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* 100% River Launch Dock clearing + wooden pier + moored boat */}
      <mesh
        position={[riverDock.parkingPos.x, 0.04, riverDock.parkingPos.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[riverDock.padRadius, 28]} />
        <meshStandardMaterial color="#9c8666" roughness={0.98} />
      </mesh>
      <group>
        <mesh
          position={[riverDock.pierX, riverDock.pierY, pierMidZ]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[riverDock.pierWidth, 0.24, pierLen]} />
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
            <LaunchBeacon />
            <group position={riverDock.mooredBoatPos}>
              <Float speed={1.8} rotationIntensity={0.05} floatIntensity={0.14}>
                <BlueprintBoat blueprint={boatBlueprint} />
              </Float>
            </group>
            <mesh
              position={[
                riverDock.boardPos.x,
                riverDock.pierY + 0.14,
                riverDock.boardPos.z,
              ]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <ringGeometry args={[1.5, 1.82, 28]} />
              <meshBasicMaterial
                color="#4ade80"
                transparent
                opacity={0.8}
                depthWrite={false}
              />
            </mesh>
          </>
        )}
      </group>

      {/* Signposts, fences, culled lampposts, boulders, ridges & spatially culled GLB forest! */}
      {SIGNPOSTS.map((sp) => (
        <RoadSign key={sp.id} spec={sp} />
      ))}
      {ROAD_FENCES.map((run) => (
        <WoodenFence key={run.id} run={run} />
      ))}
      <CulledLampposts />
      <ValleyHills />
      <InstancedBoulders />
      <CulledForestCells />
    </group>
  );
}
