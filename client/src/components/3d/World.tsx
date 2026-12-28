import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Sky, Stars } from "@react-three/drei";
import { CHUNKS_CONFIG } from "../../config/chunksConfig";
import type {
  ChunkDock,
  ChunkRock,
  ChunkTree,
  ChunkWaterfall,
  RiverChunkConfig,
} from "../../config/chunksConfig";
import { boatPhysics } from "../../store/boatInput";
import { useBoatStore } from "../../store/useBoatStore";
import type { TimeOfDay, WorldMap } from "../../store/useBoatStore";

interface TimePreset {
  bg: string;
  fog: string;
  ambient: number;
  lightPos: [number, number, number];
  lightIntensity: number;
  lightColor: string;
  sunPosition: [number, number, number];
}

const TIME_PRESETS: Record<TimeOfDay, TimePreset> = {
  day: {
    bg: "#87ceeb",
    fog: "#b8d9f0",
    ambient: 0.7,
    lightPos: [10, 12, 6],
    lightIntensity: 1.5,
    lightColor: "#fff8e7",
    sunPosition: [10, 5, 10],
  },
  sunset: {
    bg: "#2b303a",
    fog: "#9e8582",
    ambient: 0.45,
    lightPos: [14, 3, -10],
    lightIntensity: 1.8,
    lightColor: "#ff9f5a",
    sunPosition: [14, 1.2, -10],
  },
  night: {
    bg: "#070b14",
    fog: "#090e1a",
    ambient: 0.22,
    lightPos: [-8, 10, -6],
    lightIntensity: 0.45,
    lightColor: "#94a3b8",
    sunPosition: [0, -10, 0],
  },
};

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

      {/* Optional cozy camp on the adjacent island shelf */}
      {hasCamp && (
        <group position={[-5.2, 1.55, 0.5]}>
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

function RiverChunk({ chunk }: { chunk: RiverChunkConfig }) {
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
    </group>
  );
}

/**
 * Streams ONLY currentChunk and nextChunk from JSON-serializable CHUNKS_CONFIG.
 * Distant chunks behind are unmounted to keep mobile performance smooth.
 * World wrapper shifts by (-worldX, 0, -worldZ) so co-op players stay drift-free.
 */
function ChunkStreamer() {
  const currentChunkIndex = useBoatStore((state) => state.currentChunkIndex);
  const worldGroupRef = useRef<THREE.Group>(null);

  const activeChunks = useMemo(() => {
    const list: RiverChunkConfig[] = [];
    const current = CHUNKS_CONFIG[currentChunkIndex];
    const next = CHUNKS_CONFIG[currentChunkIndex + 1];
    if (current) list.push(current);
    if (next) list.push(next);
    return list;
  }, [currentChunkIndex]);

  useFrame(() => {
    if (!worldGroupRef.current) return;
    worldGroupRef.current.position.x = -boatPhysics.worldX;
    worldGroupRef.current.position.z = -boatPhysics.worldZ;
  });

  return (
    <group ref={worldGroupRef}>
      {activeChunks.map((chunk) => (
        <RiverChunk key={chunk.id} chunk={chunk} />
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

  return (
    <>
      <color attach="background" args={[preset.bg]} />
      <fog
        attach="fog"
        args={
          gamePhase === "HUB_FOREST"
            ? [preset.fog, 28, 95]
            : gamePhase === "BOAT_BUILDER"
              ? [preset.fog, 16, 62]
              : [preset.fog, 10, 45]
        }
      />

      <ambientLight intensity={preset.ambient} />
      <directionalLight
        position={preset.lightPos}
        intensity={preset.lightIntensity}
        color={preset.lightColor}
      />

      {isNight ? (
        <Stars radius={80} count={3000} factor={4} fade />
      ) : (
        <Sky sunPosition={preset.sunPosition} />
      )}

      {/* Hide river cliffs & global water plane inside HUB_FOREST (ForestHub renders its own valley & river!) */}
      {gamePhase === "RIVER_VOYAGE" && <MapScenery map={map} />}
      {gamePhase !== "HUB_FOREST" && <WaterSurface color={waterColor} />}
    </>
  );
}
