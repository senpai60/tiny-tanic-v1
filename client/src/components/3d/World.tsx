import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Stars } from "@react-three/drei";
import { getChunksForRoute } from "../../config/chunksConfig";
import type {
  BuoyConfig,
  ChunkDock,
  ChunkRock,
  ChunkTree,
  ChunkWaterfall,
  RiverChunkConfig,
  SupplyDropConfig,
} from "../../config/chunksConfig";
import { boatPhysics } from "../../store/boatInput";
import { useBoatStore } from "../../store/useBoatStore";
import type { TimeOfDay, WorldMap } from "../../store/useBoatStore";

interface TimePreset {
  bg: string;
  skyTop: string;
  fog: string;
  ambient: number;
  lightPos: [number, number, number];
  lightIntensity: number;
  lightColor: string;
  fogRange: { hub: [number, number]; builder: [number, number]; river: [number, number] };
}

const TIME_PRESETS: Record<TimeOfDay, TimePreset> = {
  day: {
    bg: "#c7e2f5",
    skyTop: "#4f9fd6",
    fog: "#c7e2f5",
    ambient: 0.72,
    lightPos: [10, 12, 6],
    lightIntensity: 1.5,
    lightColor: "#fff8e7",
    fogRange: { hub: [44, 148], builder: [18, 68], river: [14, 52] },
  },
  sunset: {
    bg: "#a87e75",
    skyTop: "#283044",
    fog: "#a87e75",
    ambient: 0.46,
    lightPos: [14, 3, -10],
    lightIntensity: 1.85,
    lightColor: "#ff9f5a",
    fogRange: { hub: [42, 142], builder: [18, 66], river: [12, 48] },
  },
  night: {
    bg: "#091121",
    skyTop: "#03060e",
    fog: "#091121",
    ambient: 0.25,
    lightPos: [-8, 10, -6],
    lightIntensity: 0.5,
    lightColor: "#94a3b8",
    fogRange: { hub: [38, 132], builder: [16, 62], river: [10, 44] },
  },
};

function SkyDome({ topColor, horizonColor }: { topColor: string; horizonColor: string }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: new THREE.Color(topColor) },
          uHorizon: { value: new THREE.Color(horizonColor) },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uTop;
          uniform vec3 uHorizon;
          varying vec3 vWorldPos;
          void main() {
            float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
            vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [topColor, horizonColor]
  );

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  return (
    <mesh material={material} scale={[160, 160, 160]}>
      <sphereGeometry args={[1, 24, 16]} />
    </mesh>
  );
}

const WATER_COLORS: Record<WorldMap, Record<TimeOfDay, string>> = {
  canyon: {
    day: "#1e6f8c",
    sunset: "#244e63",
    night: "#091826",
  },
  waterfall: {
    day: "#1a8fa3",
    sunset: "#1d5b6e",
    night: "#081c24",
  },
  night_lake: {
    day: "#184e77",
    sunset: "#1a3552",
    night: "#071426",
  },
};

interface RockSpec {
  position: [number, number, number];
  scale: [number, number, number];
  rotation?: [number, number, number];
  color: string;
  seed: number;
  detail?: number;
}

interface TreeSpec {
  position: [number, number, number];
  scale?: number;
  rotationY?: number;
}

// Deterministic hash so every vertex sharing a corner gets the exact same offset (no cracks)
function hash3(x: number, y: number, z: number, seed: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return (h - Math.floor(h)) * 2 - 1;
}

function createJaggedRockGeometry(
  scale: [number, number, number],
  seed: number,
  detail: number
): THREE.BufferGeometry {
  const base = new THREE.DodecahedronGeometry(1, detail);
  const nonIndexed = base.index ? base.toNonIndexed() : base;
  if (nonIndexed !== base) base.dispose();

  const pos = nonIndexed.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    // Quantize key so co-located vertices from adjacent triangles displace identically
    const qx = Math.round(x * 1000) / 1000;
    const qy = Math.round(y * 1000) / 1000;
    const qz = Math.round(z * 1000) / 1000;

    const jitter = 0.78 + (hash3(qx, qy, qz, seed) * 0.5 + 0.5) * 0.44;
    // Slight horizontal shelf flattening near the top for natural cliff ledges
    const ny = y > 0.55 ? 0.55 + (y - 0.55) * 0.5 : y;

    pos.setXYZ(i, x * jitter * scale[0], ny * jitter * scale[1], z * jitter * scale[2]);
  }

  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function JaggedRock({
  position,
  scale,
  rotation = [0, 0, 0],
  color,
  seed,
  detail = 1,
}: RockSpec) {
  const geometry = useMemo(
    () => createJaggedRockGeometry(scale, seed, detail),
    [scale, seed, detail]
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <mesh position={position} rotation={rotation} geometry={geometry}>
      <meshStandardMaterial color={color} roughness={0.95} flatShading />
    </mesh>
  );
}

function PineTree({ position, scale = 1, rotationY = 0 }: TreeSpec) {
  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      {/* Trunk */}
      <mesh position={[0, 0.45, 0]}>
        <cylinderGeometry args={[0.14, 0.2, 0.9, 6]} />
        <meshStandardMaterial color="#4a3222" roughness={0.95} flatShading />
      </mesh>
      {/* Stacked low-poly pine cones */}
      <mesh position={[0, 1.45, 0]}>
        <coneGeometry args={[1.05, 1.8, 6]} />
        <meshStandardMaterial color="#1f4d2e" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[0, 2.35, 0]}>
        <coneGeometry args={[0.82, 1.55, 6]} />
        <meshStandardMaterial color="#28613a" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[0, 3.1, 0]}>
        <coneGeometry args={[0.56, 1.3, 6]} />
        <meshStandardMaterial color="#337346" roughness={0.9} flatShading />
      </mesh>
    </group>
  );
}

function WoodenDock({ dock }: { dock: ChunkDock }) {
  const [x, y, z] = dock.position;
  const { width, length, hasCamp } = dock;
  const pileOffsetX = width / 2 - 0.35;
  const pileOffsetZ = length / 2 - 0.3;
  const flameRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!flameRef.current) return;
    const flicker = 0.85 + Math.sin(state.clock.elapsedTime * 12) * 0.2;
    flameRef.current.scale.set(flicker, 0.9 + (flicker - 0.85) * 1.4, flicker);
  });

  return (
    <group position={[x, 0, z]}>
      {/* Wooden dock deck */}
      <mesh position={[0, y, 0]}>
        <boxGeometry args={[width, 0.14, length]} />
        <meshStandardMaterial color="#7c5233" roughness={0.85} />
      </mesh>
      {/* Side edge trim beams */}
      <mesh position={[0, y + 0.04, length / 2 - 0.08]}>
        <boxGeometry args={[width, 0.12, 0.16]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.88} />
      </mesh>
      <mesh position={[0, y + 0.04, -length / 2 + 0.08]}>
        <boxGeometry args={[width, 0.12, 0.16]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.88} />
      </mesh>
      {/* Support pilings firmly anchored underwater */}
      {(
        [
          [-pileOffsetX, -pileOffsetZ],
          [0, -pileOffsetZ],
          [pileOffsetX, -pileOffsetZ],
          [-pileOffsetX, pileOffsetZ],
          [0, pileOffsetZ],
          [pileOffsetX, pileOffsetZ],
        ] as const
      ).map(([px, pz], i) => (
        <mesh key={i} position={[px, 0.1, pz]}>
          <cylinderGeometry args={[0.14, 0.16, 1.5, 8]} />
          <meshStandardMaterial color="#4a2e1b" roughness={0.95} flatShading />
        </mesh>
      ))}
      {/* Dock lantern post */}
      <mesh position={[width / 2 - 0.25, y + 0.65, length / 2 - 0.25]}>
        <cylinderGeometry args={[0.05, 0.06, 1.3, 6]} />
        <meshStandardMaterial color="#3b2618" roughness={0.9} />
      </mesh>
      <mesh position={[width / 2 - 0.25, y + 1.32, length / 2 - 0.25]}>
        <sphereGeometry args={[0.13, 10, 10]} />
        <meshStandardMaterial
          color="#ffe0a3"
          emissive="#ffb347"
          emissiveIntensity={2.2}
        />
      </mesh>
      <pointLight
        position={[width / 2 - 0.25, y + 1.32, length / 2 - 0.25]}
        color="#ffb347"
        intensity={10}
        distance={10}
        decay={2}
      />
      {/* Warm flickering lantern reflection pool on the river surface */}
      <mesh position={[width / 2 + 0.35, 0.03, length / 2 + 0.65]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.6, 20]} />
        <meshBasicMaterial
          color="#fbbf24"
          transparent
          opacity={0.14}
          depthWrite={false}
        />
      </mesh>

      {/* Optional cozy camp on the adjacent island shelf */}
      {hasCamp && (
        <group position={[-5.2, 1.55, 0.5]}>
          {/* Campfire water shimmer toward the river channel */}
          <mesh position={[7.4, -1.52, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[2.8, 22]} />
            <meshBasicMaterial
              color="#fb923c"
              transparent
              opacity={0.12}
              depthWrite={false}
            />
          </mesh>
          {/* Campfire stone ring */}
          <mesh position={[0, 0.08, 0]}>
            <torusGeometry args={[0.55, 0.12, 6, 10]} />
            <meshStandardMaterial color="#57534e" roughness={0.95} flatShading />
          </mesh>
          {/* Crossed logs */}
          <mesh position={[0, 0.16, 0]} rotation={[0, 0.4, Math.PI / 2]}>
            <cylinderGeometry args={[0.08, 0.09, 0.85, 6]} />
            <meshStandardMaterial color="#4a2e1b" roughness={0.95} />
          </mesh>
          <mesh position={[0, 0.16, 0]} rotation={[0, -0.7, Math.PI / 2]}>
            <cylinderGeometry args={[0.08, 0.09, 0.85, 6]} />
            <meshStandardMaterial color="#3b2416" roughness={0.95} />
          </mesh>
          {/* Flickering campfire flame */}
          <mesh ref={flameRef} position={[0, 0.48, 0]}>
            <coneGeometry args={[0.28, 0.72, 6]} />
            <meshStandardMaterial
              color="#fdba74"
              emissive="#f97316"
              emissiveIntensity={2.8}
              flatShading
            />
          </mesh>
          <pointLight
            position={[0, 0.8, 0]}
            color="#ff9f43"
            intensity={16}
            distance={14}
            decay={2}
          />

          {/* Cozy low-poly A-frame tent */}
          <mesh position={[-1.8, 0.75, -2.6]} rotation={[0, 0.4, 0]}>
            <coneGeometry args={[1.45, 1.65, 4]} />
            <meshStandardMaterial color="#d97706" roughness={0.92} flatShading />
          </mesh>
        </group>
      )}
    </group>
  );
}

function CoveWaterfall({ waterfall }: { waterfall: ChunkWaterfall }) {
  const mistRef = useRef<THREE.Mesh>(null);
  const ribbonMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (mistRef.current) {
      const pulse = 0.96 + Math.sin(t * 2.1) * 0.08;
      mistRef.current.scale.set(pulse, 1, pulse);
    }
    if (ribbonMatRef.current) {
      ribbonMatRef.current.emissiveIntensity = 0.25 + Math.sin(t * 5.2) * 0.08;
    }
  });

  const [x, y, z] = waterfall.position;
  return (
    <group position={[x, 0, z]}>
      {/* Shimmering cascading water ribbon */}
      <mesh position={[0, y, 0]}>
        <planeGeometry args={[waterfall.width, waterfall.height]} />
        <meshStandardMaterial
          ref={ribbonMatRef}
          color="#bae6fd"
          emissive="#7dd3fc"
          emissiveIntensity={0.28}
          roughness={0.2}
          metalness={0.1}
          transparent
          opacity={0.78}
        />
      </mesh>
      {/* White foam strip along the bottom splash line */}
      <mesh ref={mistRef} position={[0, 0.12, 1.4]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[waterfall.width * 0.72, 18]} />
        <meshStandardMaterial
          color="#f0f9ff"
          roughness={1}
          transparent
          opacity={0.45}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

const FIREFLY_SEEDS = Array.from({ length: 18 }, (_, i) => ({
  x: Math.sin(i * 4.13) * 10.5,
  y: 1.1 + ((i * 0.73) % 3.2),
  z: -((i * 3.17) % 50),
  phase: i * 1.1,
  speed: 0.7 + (i % 4) * 0.25,
}));

function SupplyDropCrate({ drop }: { drop: SupplyDropConfig }) {
  const crateRef = useRef<THREE.Group>(null);
  const beamRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (crateRef.current) {
      crateRef.current.position.y = drop.position[1] + Math.sin(t * 2.2) * 0.1;
      crateRef.current.rotation.y = t * 0.65;
    }
    if (beamRef.current) {
      const mat = beamRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.22 + Math.sin(t * 3.1) * 0.08;
    }
  });

  return (
    <group position={[drop.position[0], 0, drop.position[2]]}>
      <group ref={crateRef} position={[0, drop.position[1], 0]}>
        <mesh>
          <boxGeometry args={[1.05, 0.72, 1.05]} />
          <meshStandardMaterial color="#8d5b34" roughness={0.8} flatShading />
        </mesh>
        <mesh>
          <boxGeometry args={[1.09, 0.14, 1.09]} />
          <meshStandardMaterial
            color={drop.beaconColor}
            emissive={drop.beaconColor}
            emissiveIntensity={0.85}
          />
        </mesh>
      </group>
      {/* Floating water ring around crate */}
      <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.75, 1.08, 24]} />
        <meshBasicMaterial
          color={drop.beaconColor}
          transparent
          opacity={0.55}
          depthWrite={false}
        />
      </mesh>
      {/* Tall soft glowing vertical beacon beam */}
      <mesh ref={beamRef} position={[0, 9, 0]}>
        <cylinderGeometry args={[0.16, 0.62, 18, 12, 1, true]} />
        <meshBasicMaterial
          color={drop.beaconColor}
          transparent
          opacity={0.24}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <pointLight
        position={[0, 1.6, 0]}
        color={drop.beaconColor}
        intensity={10}
        distance={14}
        decay={2}
      />
    </group>
  );
}

function ChannelBuoy({ buoy }: { buoy: BuoyConfig }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (!ref.current) return;
    ref.current.position.y =
      Math.sin(state.clock.elapsedTime * 2.1 + buoy.position[1] * 0.2) * 0.08;
  });
  return (
    <group ref={ref} position={[buoy.position[0], 0, buoy.position[1]]}>
      <mesh position={[0, 0.16, 0]}>
        <cylinderGeometry args={[0.24, 0.36, 0.42, 8]} />
        <meshStandardMaterial color="#334155" roughness={0.65} flatShading />
      </mesh>
      <mesh position={[0, 0.56, 0]}>
        <cylinderGeometry args={[0.04, 0.06, 0.5, 6]} />
        <meshStandardMaterial color="#1e293b" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.88, 0]}>
        <sphereGeometry args={[0.17, 10, 10]} />
        <meshStandardMaterial
          color={buoy.color}
          emissive={buoy.color}
          emissiveIntensity={2.6}
        />
      </mesh>
      <pointLight
        position={[0, 0.9, 0]}
        color={buoy.color}
        intensity={6}
        distance={9}
        decay={2}
      />
    </group>
  );
}

function Fireflies({ zStart }: { zStart: number }) {
  const meshRefs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (let i = 0; i < FIREFLY_SEEDS.length; i++) {
      const m = meshRefs.current[i];
      const f = FIREFLY_SEEDS[i];
      if (!m) continue;
      m.position.set(
        f.x + Math.sin(t * f.speed + f.phase) * 0.9,
        f.y + Math.cos(t * f.speed * 0.8 + f.phase) * 0.45,
        zStart + f.z + Math.sin(t * 0.4 + f.phase) * 1.1
      );
      const pulse = 0.7 + Math.sin(t * 3.2 + f.phase) * 0.4;
      m.scale.setScalar(pulse);
    }
  });
  return (
    <group>
      {FIREFLY_SEEDS.map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            meshRefs.current[i] = el;
          }}
        >
          <sphereGeometry args={[0.08, 6, 6]} />
          <meshBasicMaterial color="#fef08a" />
        </mesh>
      ))}
    </group>
  );
}

function RiverChunk({
  chunk,
  collectedDropIds,
  isNight,
}: {
  chunk: RiverChunkConfig;
  collectedDropIds: string[];
  isNight: boolean;
}) {
  const showDrop =
    chunk.supplyDrop && !collectedDropIds.includes(chunk.supplyDrop.id);
  return (
    <group>
      {chunk.rocks.map((rock: ChunkRock) => (
        <JaggedRock
          key={rock.id}
          position={rock.position}
          scale={rock.scale}
          rotation={rock.rotation}
          color={rock.color}
          seed={rock.seed}
          detail={rock.detail}
        />
      ))}
      {chunk.trees.map((tree: ChunkTree) => (
        <PineTree
          key={tree.id}
          position={tree.position}
          scale={tree.scale}
          rotationY={tree.rotationY}
        />
      ))}
      {chunk.dock && <WoodenDock dock={chunk.dock} />}
      {chunk.waterfall && <CoveWaterfall waterfall={chunk.waterfall} />}
      {chunk.twinWaterfalls?.map((wf, idx) => (
        <CoveWaterfall key={`${chunk.id}-twf-${idx}`} waterfall={wf} />
      ))}
      {chunk.buoys?.map((buoy) => (
        <ChannelBuoy key={buoy.id} buoy={buoy} />
      ))}
      {(chunk.hasFireflies || isNight) && <Fireflies zStart={chunk.zStart} />}
      {showDrop && chunk.supplyDrop && (
        <SupplyDropCrate drop={chunk.supplyDrop} />
      )}
    </group>
  );
}

/**
 * Streams ONLY currentChunk and nextChunk from the active route config.
 * Distant chunks behind are unmounted to keep mobile performance smooth.
 * World wrapper shifts by (-worldX, 0, -worldZ) so co-op players stay drift-free.
 */
function ChunkStreamer() {
  const selectedRoute = useBoatStore((state) => state.selectedRoute);
  const currentChunkIndex = useBoatStore((state) => state.currentChunkIndex);
  const collectedDropIds = useBoatStore((state) => state.collectedDropIds);
  const isNight = useBoatStore((state) => state.timeOfDay === "night");
  const worldGroupRef = useRef<THREE.Group>(null);

  const activeChunks = useMemo(() => {
    const chunks = getChunksForRoute(selectedRoute);
    const list: RiverChunkConfig[] = [];
    const current = chunks[currentChunkIndex];
    const next = chunks[currentChunkIndex + 1];
    if (current) list.push(current);
    if (next) list.push(next);
    return list;
  }, [selectedRoute, currentChunkIndex]);

  useFrame(() => {
    if (!worldGroupRef.current) return;
    worldGroupRef.current.position.x = -boatPhysics.worldX;
    worldGroupRef.current.position.z = -boatPhysics.worldZ;
  });

  return (
    <group ref={worldGroupRef}>
      {activeChunks.map((chunk) => (
        <RiverChunk
          key={chunk.id}
          chunk={chunk}
          collectedDropIds={collectedDropIds}
          isNight={isNight}
        />
      ))}
    </group>
  );
}

function MapScenery({ map }: { map: WorldMap }) {
  if (map === "canyon") {
    return <ChunkStreamer />;
  }

  if (map === "waterfall") {
    return (
      <group>
        {/* Distant cliff */}
        <mesh position={[0, 7, -26]}>
          <boxGeometry args={[28, 15, 8]} />
          <meshStandardMaterial color="#4b5563" roughness={0.95} />
        </mesh>
        {/* Waterfall ribbon */}
        <mesh position={[0, 6.5, -21.9]}>
          <planeGeometry args={[5.5, 13]} />
          <meshStandardMaterial
            color="#bae6fd"
            roughness={0.2}
            metalness={0.1}
            transparent
            opacity={0.8}
          />
        </mesh>
      </group>
    );
  }

  return (
    <group>
      {/* Calm distant silhouettes around the night lake */}
      <mesh position={[-16, 1.2, -18]}>
        <coneGeometry args={[7, 3.5, 6]} />
        <meshStandardMaterial color="#1f2937" roughness={0.95} />
      </mesh>
      <mesh position={[14, 1.5, -20]}>
        <coneGeometry args={[8, 4, 6]} />
        <meshStandardMaterial color="#1f2937" roughness={0.95} />
      </mesh>
    </group>
  );
}

// Procedural seamless water ripple normal map (periodic sine waves -> zero tiling seams)
function createWaterNormalTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const TWO_PI = Math.PI * 2;
    const eps = 1 / size;

    const sampleHeight = (u: number, v: number) =>
      Math.sin(TWO_PI * (2 * u + v)) * 0.45 +
      Math.cos(TWO_PI * (u - 3 * v)) * 0.35 +
      Math.sin(TWO_PI * (4 * u + 3 * v)) * 0.2;

    const strength = 0.9;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const dx = (sampleHeight(u + eps, v) - sampleHeight(u - eps, v)) * strength;
        const dy = (sampleHeight(u, v + eps) - sampleHeight(u, v - eps)) * strength;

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
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(40, 40);
  texture.needsUpdate = true;
  return texture;
}

function WaterSurface({ color }: { color: string }) {
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const normalMap = useMemo(() => createWaterNormalTexture(128), []);
  const normalScale = useMemo(() => new THREE.Vector2(0.28, 0.28), []);

  useEffect(() => {
    return () => {
      normalMap.dispose();
    };
  }, [normalMap]);

  useFrame((_, delta) => {
    const tex = matRef.current?.normalMap;
    if (!tex) return;
    const dt = Math.min(delta, 0.05);
    // Scroll water opposite true 2D heading velocity (200m plane, repeat=22 => 0.11 UV/m)
    const flowX = 0.015 + boatPhysics.vx * 0.11;
    const flowY = 0.045 - boatPhysics.vz * 0.11;
    tex.offset.x = (tex.offset.x + dt * flowX) % 1;
    tex.offset.y = (tex.offset.y + dt * flowY) % 1;
  });

  return (
    // Water surface strictly at y = 0, oversized so corners never show in Builder orbit view
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
      <planeGeometry args={[360, 360]} />
      <meshStandardMaterial
        ref={matRef}
        color={color}
        roughness={0.22}
        metalness={0.45}
        normalMap={normalMap}
        normalScale={normalScale}
      />
    </mesh>
  );
}

export default function World() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const map = useBoatStore((state) => state.map);
  const timeOfDay = useBoatStore((state) => state.timeOfDay);

  const preset = TIME_PRESETS[timeOfDay];
  const waterColor = WATER_COLORS[map][timeOfDay];
  const isNight = timeOfDay === "night";
  const [fogNear, fogFar] =
    gamePhase === "HUB_FOREST"
      ? preset.fogRange.hub
      : gamePhase === "BOAT_BUILDER"
        ? preset.fogRange.builder
        : preset.fogRange.river;

  return (
    <>
      <color attach="background" args={[preset.bg]} />
      <fog attach="fog" args={[preset.fog, fogNear, fogFar]} />

      <SkyDome topColor={preset.skyTop} horizonColor={preset.fog} />

      <ambientLight intensity={preset.ambient} />
      <directionalLight
        position={preset.lightPos}
        intensity={preset.lightIntensity}
        color={preset.lightColor}
      />

      {isNight && <Stars radius={110} depth={40} count={3200} factor={4} fade />}

      {/* Hide river cliffs & global water plane inside HUB_FOREST (ForestHub renders its own valley & river!) */}
      {gamePhase === "RIVER_VOYAGE" && <MapScenery map={map} />}
      {gamePhase !== "HUB_FOREST" && <WaterSurface color={waterColor} />}
    </>
  );
}
