import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Sky, Stars } from "@react-three/drei";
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

interface CanyonChunk {
  id: string;
  baseX: number;
  baseZ: number;
  rocks: RockSpec[];
  trees: TreeSpec[];
}

// Seamless 2D torus wrap box (110m x 110m -> wraps at ±55m, beyond fog far=45m in every direction)
const WRAP_HALF = 55;
const WRAP_SIZE = WRAP_HALF * 2;

// Free-roam canyon islands & cliffs scrolling in BOTH X and Z opposite boatPhysics.(vx, vz).
// Initial layout preserves the iconic framing cliffs on left & right of spawn.
const CANYON_CHUNKS: CanyonChunk[] = [
  // Left side of spawn (slightly wider for scaled 3.6m x 6.4m boat)
  {
    id: "L1",
    baseX: -19.2,
    baseZ: -5.5,
    rocks: [
      { position: [0, 0.6, 0], scale: [5.0, 5.2, 6.2], rotation: [0, -0.25, -0.05], color: "#5e4c41", seed: 2, detail: 1 },
      { position: [4.2, -0.2, 1.3], scale: [2.1, 1.5, 2.4], rotation: [0, 0.7, 0], color: "#534843", seed: 5, detail: 0 },
    ],
    trees: [
      { position: [0.6, 4.1, 0.7], scale: 0.95, rotationY: 2.3 },
      { position: [-1.0, 4.0, -1.7], scale: 0.85, rotationY: 0.9 },
    ],
  },
  {
    id: "L2",
    baseX: -20.8,
    baseZ: -17.5,
    rocks: [
      { position: [0, 2.0, 0], scale: [6.2, 7.6, 8.2], rotation: [0, 0.18, 0.04], color: "#4e433e", seed: 1, detail: 1 },
      { position: [4.3, 0.0, 4.2], scale: [3.2, 2.5, 3.8], rotation: [0.05, 0.4, 0], color: "#3d3735", seed: 4, detail: 0 },
    ],
    trees: [
      { position: [0.3, 7.2, 1.0], scale: 1.15, rotationY: 0.4 },
      { position: [1.9, 6.9, -1.6], scale: 0.95, rotationY: 1.7 },
    ],
  },
  {
    id: "L3",
    baseX: -19.5,
    baseZ: -31.5,
    rocks: [
      { position: [0, 3.3, 0], scale: [7.4, 9.6, 7.2], rotation: [0, 0.35, 0], color: "#413b39", seed: 3, detail: 1 },
      { position: [4.3, 0.2, 3.3], scale: [3.8, 3.2, 4.0], rotation: [0, -0.5, 0], color: "#5c4d44", seed: 6, detail: 0 },
    ],
    trees: [
      { position: [0.1, 9.7, 0.7], scale: 1.25, rotationY: 1.2 },
      { position: [2.1, 9.2, -1.1], scale: 1.0, rotationY: 2.8 },
    ],
  },

  // Right side of spawn (slightly wider for scaled 3.6m x 6.4m boat)
  {
    id: "R1",
    baseX: 19.4,
    baseZ: -6.8,
    rocks: [
      { position: [0, -0.7, 0], scale: [5.1, 5.6, 6.0], rotation: [0, 0.3, 0.05], color: "#5b4a3f", seed: 12, detail: 1 },
      { position: [-3.8, -0.2, 1.8], scale: [2.2, 1.6, 2.5], rotation: [0, 0.5, 0], color: "#5d4f46", seed: 15, detail: 0 },
    ],
    trees: [
      { position: [-0.4, 3.1, 0.6], scale: 0.95, rotationY: 1.4 },
      { position: [1.2, 2.9, -1.6], scale: 0.82, rotationY: 3.0 },
    ],
  },
  {
    id: "R2",
    baseX: 21.6,
    baseZ: -20.0,
    rocks: [
      { position: [0, 1.1, 0], scale: [6.8, 8.8, 9.0], rotation: [0, -0.22, -0.04], color: "#473f3b", seed: 11, detail: 1 },
      { position: [-4.6, 0.1, 4.3], scale: [3.4, 2.7, 3.6], rotation: [0, -0.6, 0.05], color: "#4f4642", seed: 14, detail: 0 },
    ],
    trees: [
      { position: [-0.8, 6.9, 1.3], scale: 1.2, rotationY: 0.7 },
      { position: [1.4, 6.6, -1.5], scale: 0.95, rotationY: 2.1 },
    ],
  },
  {
    id: "R3",
    baseX: 20.5,
    baseZ: -33.5,
    rocks: [
      { position: [0, 2.3, 0], scale: [7.5, 10.4, 7.5], rotation: [0, -0.4, 0], color: "#3c3735", seed: 13, detail: 1 },
      { position: [-4.3, -0.2, 3.5], scale: [3.6, 3.4, 4.2], rotation: [0, 0.28, 0], color: "#443d3a", seed: 16, detail: 0 },
    ],
    trees: [
      { position: [-0.7, 9.2, 0.7], scale: 1.3, rotationY: 0.2 },
      { position: [1.3, 8.6, -1.3], scale: 1.05, rotationY: 1.9 },
    ],
  },

  // Distant open-water islands around all quadrants for rich 360° free-roam exploration
  {
    id: "I1",
    baseX: -42,
    baseZ: -40,
    rocks: [
      { position: [0, 1.2, 0], scale: [6.0, 6.8, 6.6], rotation: [0, 0.4, 0], color: "#4b413d", seed: 21, detail: 1 },
    ],
    trees: [
      { position: [-0.8, 5.8, 0.5], scale: 1.1, rotationY: 0.8 },
      { position: [1.2, 5.5, -0.9], scale: 0.9, rotationY: 2.4 },
    ],
  },
  {
    id: "I2",
    baseX: 40,
    baseZ: -44,
    rocks: [
      { position: [0, 1.5, 0], scale: [6.5, 7.4, 6.0], rotation: [0, -0.5, 0], color: "#453d39", seed: 22, detail: 1 },
    ],
    trees: [
      { position: [0.5, 6.4, -0.4], scale: 1.2, rotationY: 1.5 },
      { position: [-1.4, 6.1, 0.8], scale: 0.92, rotationY: 2.9 },
    ],
  },
  {
    id: "I3",
    baseX: -38,
    baseZ: 22,
    rocks: [
      { position: [0, 0.8, 0], scale: [5.4, 5.8, 5.6], rotation: [0, 0.9, 0], color: "#544740", seed: 23, detail: 1 },
      { position: [3.2, -0.1, -1.8], scale: [2.4, 2.0, 2.6], rotation: [0, 0.2, 0], color: "#413b38", seed: 24, detail: 0 },
    ],
    trees: [
      { position: [0.0, 4.7, 0.2], scale: 1.0, rotationY: 0.3 },
    ],
  },
  {
    id: "I4",
    baseX: 36,
    baseZ: 26,
    rocks: [
      { position: [0, 1.0, 0], scale: [5.8, 6.2, 5.2], rotation: [0, -0.8, 0], color: "#4d433e", seed: 25, detail: 1 },
    ],
    trees: [
      { position: [-0.6, 5.1, -0.3], scale: 1.05, rotationY: 1.8 },
      { position: [1.0, 4.9, 0.7], scale: 0.85, rotationY: 0.5 },
    ],
  },
];

function CanyonTreadmill() {
  const chunkRefs = useRef<(THREE.Group | null)[]>([]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const dx = -boatPhysics.vx * dt;
    const dz = -boatPhysics.vz * dt;
    if (dx === 0 && dz === 0) return;

    for (let i = 0; i < CANYON_CHUNKS.length; i++) {
      const grp = chunkRefs.current[i];
      if (!grp) continue;
      grp.position.x += dx;
      grp.position.z += dz;

      if (grp.position.x > WRAP_HALF) grp.position.x -= WRAP_SIZE;
      else if (grp.position.x < -WRAP_HALF) grp.position.x += WRAP_SIZE;

      if (grp.position.z > WRAP_HALF) grp.position.z -= WRAP_SIZE;
      else if (grp.position.z < -WRAP_HALF) grp.position.z += WRAP_SIZE;
    }
  });

  return (
    <group>
      {CANYON_CHUNKS.map((chunk, i) => (
        <group
          key={chunk.id}
          position={[chunk.baseX, 0, chunk.baseZ]}
          ref={(el) => {
            chunkRefs.current[i] = el;
          }}
        >
          {chunk.rocks.map((rock) => (
            <JaggedRock key={rock.seed} {...rock} />
          ))}
          {chunk.trees.map((tree, idx) => (
            <PineTree key={idx} {...tree} />
          ))}
        </group>
      ))}
    </group>
  );
}

function MapScenery({ map }: { map: WorldMap }) {
  if (map === "canyon") {
    return <CanyonTreadmill />;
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
  texture.repeat.set(22, 22);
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
    // Water surface strictly at y = 0 (per boat.md), extended past fog far plane
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
      <planeGeometry args={[200, 200]} />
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
  const map = useBoatStore((state) => state.map);
  const timeOfDay = useBoatStore((state) => state.timeOfDay);

  const preset = TIME_PRESETS[timeOfDay];
  const waterColor = WATER_COLORS[map][timeOfDay];
  const isNight = timeOfDay === "night";

  return (
    <>
      <color attach="background" args={[preset.bg]} />
      <fog attach="fog" args={[preset.fog, 10, 45]} />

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

      <MapScenery map={map} />

      <WaterSurface color={waterColor} />
    </>
  );
}
