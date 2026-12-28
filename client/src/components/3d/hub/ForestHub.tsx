import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Float, Text } from "@react-three/drei";
import * as THREE from "three";
import {
  BRIDGE_INFO,
  FOREST_WATER_Y,
  HUB_LAMPS,
  INSTANCED_BOULDERS,
  INSTANCED_BUSHES,
  INSTANCED_TREES,
  LANDMARKS,
  RIVER_SHORE_Z,
  ROAD_FENCES,
  ROAD_SAMPLES,
  ROAD_WIDTH,
  SIGNPOSTS,
  VALLEY_HILLS,
} from "../../../config/forestConfig";
import type {
  FenceRun,
  InstancedProp,
  SignpostSpec,
} from "../../../config/forestConfig";
import {
  GROUND_NORMAL_SCALE,
  ROCK_NORMAL_SCALE,
  useGroundPBR,
  useRockPBR,
  useWoodPBR,
  WOOD_NORMAL_SCALE,
} from "../../../hooks/usePBRTextures";
import type { PBRMapSet } from "../../../hooks/usePBRTextures";
import { useBoatStore } from "../../../store/useBoatStore";
import BlueprintBoat from "../parts/BlueprintBoat";

/**
 * Generates a continuous smooth flat ribbon BufferGeometry directly from ROAD_SAMPLES.
 */
function createRoadRibbonGeometry(width: number, y: number): THREE.BufferGeometry {
  const n = ROAD_SAMPLES.length;
  const positions = new Float32Array(n * 2 * 3);
  const indices: number[] = [];
  const half = width / 2;

  for (let i = 0; i < n; i++) {
    const s = ROAD_SAMPLES[i];
    const vIdx = i * 6;
    // Left vertex
    positions[vIdx] = s.x - s.nx * half;
    positions[vIdx + 1] = y;
    positions[vIdx + 2] = s.z - s.nz * half;
    // Right vertex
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

function WindingRoadMesh() {
  const shoulderGeo = useMemo(
    () => createRoadRibbonGeometry(ROAD_WIDTH + 2.4, 0.015),
    []
  );
  const roadGeo = useMemo(() => createRoadRibbonGeometry(ROAD_WIDTH, 0.032), []);

  useEffect(() => {
    return () => {
      shoulderGeo.dispose();
      roadGeo.dispose();
    };
  }, [shoulderGeo, roadGeo]);

  return (
    <group>
      <mesh geometry={shoulderGeo}>
        <meshStandardMaterial color="#6b5e42" roughness={0.99} />
      </mesh>
      <mesh geometry={roadGeo}>
        <meshStandardMaterial color="#967c5c" roughness={0.96} />
      </mesh>
    </group>
  );
}

/**
 * 280+ pine trees rendered in just 4 GPU draw calls via THREE.InstancedMesh!
 */
function InstancedPineForest() {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const lowRef = useRef<THREE.InstancedMesh>(null);
  const midRef = useRef<THREE.InstancedMesh>(null);
  const topRef = useRef<THREE.InstancedMesh>(null);

  const count = INSTANCED_TREES.length;

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const applyLayer = (
      mesh: THREE.InstancedMesh | null,
      yOffset: number,
      baseHex: string,
      tintShift: number
    ) => {
      if (!mesh) return;
      for (let i = 0; i < count; i++) {
        const t = INSTANCED_TREES[i];
        dummy.position.set(t.x, yOffset * t.scale, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        if (tintShift !== 0) {
          color.set(baseHex);
          color.offsetHSL(0, (t.tint - 0.5) * 0.08, (t.tint - 0.5) * tintShift);
          mesh.setColorAt(i, color);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    applyLayer(trunkRef.current, 0.78, "#4a3222", 0);
    applyLayer(lowRef.current, 2.25, "#1f4d2e", 0.09);
    applyLayer(midRef.current, 3.45, "#28613a", 0.1);
    applyLayer(topRef.current, 4.55, "#337346", 0.11);
  }, [count]);

  return (
    <group>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, count]}>
        <cylinderGeometry args={[0.19, 0.3, 1.56, 6]} />
        <meshStandardMaterial color="#4a3222" roughness={0.95} flatShading />
      </instancedMesh>
      <instancedMesh ref={lowRef} args={[undefined, undefined, count]}>
        <coneGeometry args={[1.45, 2.5, 6]} />
        <meshStandardMaterial color="#ffffff" roughness={0.92} flatShading />
      </instancedMesh>
      <instancedMesh ref={midRef} args={[undefined, undefined, count]}>
        <coneGeometry args={[1.08, 2.1, 6]} />
        <meshStandardMaterial color="#ffffff" roughness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh ref={topRef} args={[undefined, undefined, count]}>
        <coneGeometry args={[0.72, 1.7, 6]} />
        <meshStandardMaterial color="#ffffff" roughness={0.88} flatShading />
      </instancedMesh>
    </group>
  );
}

function InstancedPropsLayer({
  items,
  geometry,
  color,
  yFactor,
  pbr,
}: {
  items: InstancedProp[];
  geometry: THREE.BufferGeometry;
  color: string;
  yFactor: number;
  pbr?: PBRMapSet;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, yFactor * it.scale, it.z);
      dummy.rotation.set(it.tint * 0.2, it.rotY, (it.tint - 0.5) * 0.15);
      dummy.scale.set(
        it.scale * (0.9 + it.tint * 0.3),
        it.scale * (0.7 + it.tint * 0.35),
        it.scale
      );
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      c.set(color).offsetHSL(0, (it.tint - 0.5) * 0.06, (it.tint - 0.5) * 0.1);
      mesh.setColorAt(i, c);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [items, color, yFactor]);

  return (
    <instancedMesh ref={ref} args={[geometry, undefined, items.length]}>
      <meshStandardMaterial
        color="#ffffff"
        map={pbr?.map}
        normalMap={pbr?.normalMap}
        normalScale={pbr ? ROCK_NORMAL_SCALE : undefined}
        roughnessMap={pbr?.roughnessMap}
        roughness={0.94}
        flatShading={!pbr}
      />
    </instancedMesh>
  );
}

function ValleyHills() {
  const hillRock = useRockPBR(3, 2);
  return (
    <group>
      {VALLEY_HILLS.map((h) => (
        <mesh
          key={h.id}
          position={[h.x, h.scale[1] * 0.32, h.z]}
          scale={h.scale}
          rotation={[0, h.rotY, 0]}
          castShadow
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
      ))}
    </group>
  );
}

/**
 * Wooden signpost with crisp 3D triangular wooden pointer tip + plain ASCII text
 * (eliminates missing Unicode glyph boxes!).
 */
function RoadSign({ spec }: { spec: SignpostSpec }) {
  const isLeft = spec.arrowDir === "left";
  const isRight = spec.arrowDir === "right";
  const tipX = isLeft ? -1.35 : isRight ? 1.35 : 0;
  const tipRotZ = isLeft ? Math.PI / 2 : isRight ? -Math.PI / 2 : 0;

  return (
    <group position={[spec.x, 0, spec.z]} rotation={[0, spec.rotY, 0]}>
      <mesh position={[0, 1.05, 0]}>
        <cylinderGeometry args={[0.08, 0.1, 2.1, 6]} />
        <meshStandardMaterial color="#4a3222" roughness={0.92} />
      </mesh>
      <mesh position={[0, 1.85, 0.06]}>
        <boxGeometry args={[2.35, 0.56, 0.1]} />
        <meshStandardMaterial color="#6b4423" roughness={0.86} />
      </mesh>
      {/* Clean 3D wooden arrow pointer instead of Unicode arrow glyph */}
      {spec.arrowDir === "forward" ? (
        <mesh position={[0, 2.34, 0.06]} rotation={[0, 0, 0]}>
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
        fontSize={0.22}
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

function RusticLamppost({ x, z, tint }: { x: number; z: number; tint: string }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 1.4, 0]}>
        <cylinderGeometry args={[0.075, 0.115, 2.8, 6]} />
        <meshStandardMaterial color="#3b2618" roughness={0.92} flatShading />
      </mesh>
      <mesh position={[0, 2.75, 0.24]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.055, 0.54, 6]} />
        <meshStandardMaterial color="#3b2618" roughness={0.92} />
      </mesh>
      <mesh position={[0, 2.54, 0.48]}>
        <sphereGeometry args={[0.16, 10, 10]} />
        <meshStandardMaterial
          color="#fff4d6"
          emissive={tint}
          emissiveIntensity={2.1}
        />
      </mesh>
      <pointLight
        position={[0, 2.4, 0.48]}
        color={tint}
        intensity={10}
        distance={14}
        decay={2}
      />
    </group>
  );
}

function ForestBridgeAndStream() {
  const { x, z, rotY, width, length } = BRIDGE_INFO;
  const hw = width / 2;
  const plankCount = 12;
  const bridgeWood = useWoodPBR(2, 1);

  return (
    <group position={[x, 0, z]} rotation={[0, rotY, 0]}>
      {/* Forest stream passing perpendicularly underneath the bridge */}
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[120, 9.2]} />
        <meshStandardMaterial
          color="#25748c"
          roughness={0.2}
          metalness={0.42}
        />
      </mesh>
      {/* Sandy stream bank shoulders */}
      <mesh position={[0, 0.02, -5.2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[120, 2.0]} />
        <meshStandardMaterial color="#7d6e52" roughness={0.98} />
      </mesh>
      <mesh position={[0, 0.02, 5.2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[120, 2.0]} />
        <meshStandardMaterial color="#7d6e52" roughness={0.98} />
      </mesh>

      {/* Raised wooden bridge deck planks */}
      {Array.from({ length: plankCount }).map((_, i) => {
        const pz = -length / 2 + ((i + 0.5) * length) / plankCount;
        return (
          <mesh key={i} position={[0, 0.22, pz]} castShadow receiveShadow>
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
      {/* Gently sloped entry/exit ramps so driving across is buttery smooth */}
      {([-1, 1] as const).map((dir) => (
        <mesh
          key={dir}
          position={[0, 0.11, dir * (length / 2 + 1.0)]}
          rotation={[dir * 0.11, 0, 0]}
        >
          <boxGeometry args={[width, 0.12, 2.2]} />
          <meshStandardMaterial color="#7d5332" roughness={0.88} />
        </mesh>
      ))}
      {/* Side guardrails & bridge corner lantern posts */}
      {([-hw + 0.18, hw - 0.18] as const).map((rx) => (
        <group key={rx}>
          <mesh position={[rx, 0.96, 0]}>
            <boxGeometry args={[0.14, 0.12, length]} />
            <meshStandardMaterial color="#5c3a21" roughness={0.88} />
          </mesh>
          <mesh position={[rx, 0.62, 0]}>
            <boxGeometry args={[0.1, 0.09, length]} />
            <meshStandardMaterial color="#6b4423" roughness={0.9} />
          </mesh>
          {([-length / 2 + 0.3, -length / 6, length / 6, length / 2 - 0.3] as const).map(
            (pz) => (
              <mesh key={pz} position={[rx, 0.62, pz]}>
                <boxGeometry args={[0.2, 0.98, 0.2]} />
                <meshStandardMaterial color="#4a2e1b" roughness={0.92} />
              </mesh>
            )
          )}
        </group>
      ))}
    </group>
  );
}

function LookoutCamp() {
  const flameRef = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!flameRef.current) return;
    const f = 0.88 + Math.sin(state.clock.elapsedTime * 11.5) * 0.18;
    flameRef.current.scale.set(f, 0.95 + (f - 0.88) * 1.4, f);
  });

  const { lookout } = LANDMARKS;
  return (
    <group>
      {/* Gravel lookout pull-off pad */}
      <mesh
        position={[lookout.x, 0.03, lookout.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[lookout.radius, 24]} />
        <meshStandardMaterial color="#917b5e" roughness={0.98} />
      </mesh>
      {/* Cozy glowing campfire */}
      <group position={lookout.campfirePos}>
        <mesh position={[0, 0.09, 0]}>
          <torusGeometry args={[0.62, 0.14, 6, 10]} />
          <meshStandardMaterial color="#57534e" roughness={0.96} flatShading />
        </mesh>
        <mesh position={[0, 0.18, 0]} rotation={[0, 0.4, Math.PI / 2]}>
          <cylinderGeometry args={[0.09, 0.1, 0.95, 6]} />
          <meshStandardMaterial color="#4a2e1b" roughness={0.95} />
        </mesh>
        <mesh position={[0, 0.18, 0]} rotation={[0, -0.7, Math.PI / 2]}>
          <cylinderGeometry args={[0.09, 0.1, 0.95, 6]} />
          <meshStandardMaterial color="#3b2416" roughness={0.95} />
        </mesh>
        <mesh ref={flameRef} position={[0, 0.56, 0]}>
          <coneGeometry args={[0.32, 0.84, 6]} />
          <meshStandardMaterial
            color="#fdba74"
            emissive="#f97316"
            emissiveIntensity={2.8}
            flatShading
          />
        </mesh>
        <pointLight
          position={[0, 0.95, 0]}
          color="#ff9f43"
          intensity={16}
          distance={16}
          decay={2}
        />
      </group>
      {/* Rustic wooden lookout bench */}
      <group position={lookout.benchPos} rotation={[0, lookout.benchRotY, 0]}>
        <mesh position={[0, 0.46, 0]}>
          <boxGeometry args={[2.2, 0.1, 0.58]} />
          <meshStandardMaterial color="#7c5233" roughness={0.86} />
        </mesh>
        <mesh position={[0, 0.86, 0.24]} rotation={[-0.14, 0, 0]}>
          <boxGeometry args={[2.2, 0.42, 0.08]} />
          <meshStandardMaterial color="#6b4423" roughness={0.88} />
        </mesh>
        {([-0.85, 0.85] as const).map((lx) => (
          <mesh key={lx} position={[lx, 0.23, 0]}>
            <boxGeometry args={[0.14, 0.46, 0.48]} />
            <meshStandardMaterial color="#4a2e1b" roughness={0.92} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function LaunchBeacon() {
  const beamRef = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!beamRef.current) return;
    const pulse = 0.18 + Math.sin(state.clock.elapsedTime * 3.0) * 0.07;
    const mat = beamRef.current.material as THREE.MeshBasicMaterial;
    mat.opacity = pulse;
  });

  return (
    <mesh
      ref={beamRef}
      position={[LANDMARKS.riverDock.pierX, 9.5, LANDMARKS.riverDock.pierZEnd + 3.0]}
    >
      <cylinderGeometry args={[0.45, 1.35, 19, 16, 1, true]} />
      <meshBasicMaterial
        color="#4ade80"
        transparent
        opacity={0.2}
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

  const bushGeo = useMemo(() => new THREE.IcosahedronGeometry(0.62, 0), []);
  const boulderGeo = useMemo(() => new THREE.DodecahedronGeometry(0.68, 0), []);
  const groundPBR = useGroundPBR(24, 34);
  const cabinWood = useWoodPBR(2, 1);
  const pierWood = useWoodPBR(2, 5);
  const boulderRock = useRockPBR(1, 1);

  useEffect(() => {
    return () => {
      bushGeo.dispose();
      boulderGeo.dispose();
    };
  }, [bushGeo, boulderGeo]);

  return (
    <group>
      {/* Expansive forest valley ground with real 1K PBR mossy earth & twigs */}
      <mesh position={[0, -0.5, -10]} receiveShadow>
        <boxGeometry args={[280, 1.0, Math.abs(RIVER_SHORE_Z) + 190]} />
        <meshStandardMaterial
          color="#a4b89c"
          map={groundPBR.map}
          normalMap={groundPBR.normalMap}
          normalScale={GROUND_NORMAL_SCALE}
          roughnessMap={groundPBR.roughnessMap}
          roughness={0.95}
        />
      </mesh>

      {/* Wide river vista along the north edge of the valley */}
      <mesh
        position={[0, FOREST_WATER_Y, RIVER_SHORE_Z - 65]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[280, 130]} />
        <meshStandardMaterial color="#1f5e75" roughness={0.22} metalness={0.4} />
      </mesh>

      {/* Continuous winding CatmullRomCurve3 gravel road */}
      <WindingRoadMesh />

      {/* 1. Forest Drop Zone clearing pad */}
      <mesh
        position={[dropZone.x, 0.035, dropZone.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[dropZone.radius, 28]} />
        <meshStandardMaterial color="#9c8669" roughness={0.98} />
      </mesh>

      {/* 2. Boat Yard clearing + rustic cabin + glowing planning desk */}
      <mesh
        position={[boatYard.padX, 0.035, boatYard.padZ]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[boatYard.padRadius, 28]} />
        <meshStandardMaterial color="#947e62" roughness={0.98} />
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
            emissiveIntensity={0.75}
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
        <mesh position={[0, 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.85, 2.12, 28]} />
          <meshBasicMaterial
            color="#fbbf24"
            transparent
            opacity={0.75}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* 3. Scenic Wooden Bridge over forest stream + Campfire Lookout pull-off */}
      <ForestBridgeAndStream />
      <LookoutCamp />

      {/* 4. River Launch Dock parking clearing + wooden pier */}
      <mesh
        position={[riverDock.parkingPos.x, 0.035, riverDock.parkingPos.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[riverDock.padRadius, 28]} />
        <meshStandardMaterial color="#947e62" roughness={0.98} />
      </mesh>
      <group>
        <mesh position={[riverDock.pierX, riverDock.pierY, pierMidZ]} castShadow receiveShadow>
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
        {([RIVER_SHORE_Z - 3, RIVER_SHORE_Z - 9, RIVER_SHORE_Z - 14.5] as const).map(
          (pz) =>
            ([-2.0, 2.0] as const).map((dx) => (
              <mesh
                key={`${pz}-${dx}`}
                position={[riverDock.pierX + dx, -0.35, pz]}
              >
                <cylinderGeometry args={[0.18, 0.2, 1.85, 8]} />
                <meshStandardMaterial color="#4a2e1b" roughness={0.95} />
              </mesh>
            ))
        )}
        {([-2.0, 2.0] as const).map((dx) => (
          <group
            key={dx}
            position={[
              riverDock.pierX + dx,
              riverDock.pierY,
              riverDock.pierZEnd + 0.7,
            ]}
          >
            <mesh position={[0, 0.75, 0]}>
              <cylinderGeometry args={[0.07, 0.08, 1.5, 8]} />
              <meshStandardMaterial color="#3b2618" roughness={0.9} />
            </mesh>
            <mesh position={[0, 1.58, 0]}>
              <sphereGeometry args={[0.16, 10, 10]} />
              <meshStandardMaterial
                color="#ffe0a3"
                emissive={boatReadyAtDock ? "#4ade80" : "#ffb347"}
                emissiveIntensity={2.2}
              />
            </mesh>
          </group>
        ))}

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
              <ringGeometry args={[1.45, 1.72, 28]} />
              <meshBasicMaterial
                color="#4ade80"
                transparent
                opacity={0.75}
                depthWrite={false}
              />
            </mesh>
          </>
        )}
      </group>

      {/* Directional wooden signposts (3D pointer arrows, zero missing glyphs) */}
      {SIGNPOSTS.map((sp) => (
        <RoadSign key={sp.id} spec={sp} />
      ))}

      {/* Spline-aligned wooden road fences & cozy glowing lampposts */}
      {ROAD_FENCES.map((run) => (
        <WoodenFence key={run.id} run={run} />
      ))}
      {HUB_LAMPS.map((lamp) => (
        <RusticLamppost key={lamp.id} x={lamp.x} z={lamp.z} tint={lamp.tint} />
      ))}

      {/* Sightline-blocking rocky hills + 300+ instanced pines, bushes & boulders */}
      <ValleyHills />
      <InstancedPineForest />
      <InstancedPropsLayer
        items={INSTANCED_BUSHES}
        geometry={bushGeo}
        color="#2d6338"
        yFactor={0.4}
      />
      <InstancedPropsLayer
        items={INSTANCED_BOULDERS}
        geometry={boulderGeo}
        color="#c8c6c2"
        yFactor={0.34}
        pbr={boulderRock}
      />
    </group>
  );
}
