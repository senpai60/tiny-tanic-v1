import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { Sky, Stars } from "@react-three/drei";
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
    fog: "#c9e4f5",
    ambient: 0.7,
    lightPos: [10, 12, 6],
    lightIntensity: 1.5,
    lightColor: "#fff8e7",
    sunPosition: [10, 5, 10],
  },
  sunset: {
    bg: "#d97b54",
    fog: "#e08e68",
    ambient: 0.45,
    lightPos: [14, 3, -10],
    lightIntensity: 1.8,
    lightColor: "#ff9f5a",
    sunPosition: [14, 1.2, -10],
  },
  night: {
    bg: "#070b14",
    fog: "#070b14",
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

const CANYON_ROCKS: RockSpec[] = [
  // Left cliff formation (asymmetric, layered dark grey/brown rock)
  { position: [-18.5, 3.8, -14], scale: [6.2, 7.6, 8.2], rotation: [0, 0.18, 0.04], color: "#4e433e", seed: 1, detail: 1 },
  { position: [-16.8, 2.4, -5.5], scale: [5.0, 5.2, 6.2], rotation: [0, -0.25, -0.05], color: "#5e4c41", seed: 2, detail: 1 },
  { position: [-19.5, 5.1, -22.5], scale: [7.4, 9.6, 7.2], rotation: [0, 0.35, 0], color: "#413b39", seed: 3, detail: 1 },
  { position: [-14.2, 0.9, -9.8], scale: [3.2, 2.5, 3.8], rotation: [0.05, 0.4, 0], color: "#3d3735", seed: 4, detail: 0 },
  { position: [-12.6, 0.4, -4.2], scale: [2.1, 1.5, 2.4], rotation: [0, 0.7, 0], color: "#534843", seed: 5, detail: 0 },
  { position: [-15.2, 1.1, -19.2], scale: [3.8, 3.2, 4.0], rotation: [0, -0.5, 0], color: "#5c4d44", seed: 6, detail: 0 },

  // Right cliff formation (slightly taller/deeper for organic silhouette)
  { position: [19.2, 4.4, -15.5], scale: [6.8, 8.8, 9.0], rotation: [0, -0.22, -0.04], color: "#473f3b", seed: 11, detail: 1 },
  { position: [17.0, 2.6, -6.8], scale: [5.1, 5.6, 6.0], rotation: [0, 0.3, 0.05], color: "#5b4a3f", seed: 12, detail: 1 },
  { position: [20.5, 5.6, -24.0], scale: [7.5, 10.4, 7.5], rotation: [0, -0.4, 0], color: "#3c3735", seed: 13, detail: 1 },
  { position: [14.6, 1.0, -11.2], scale: [3.4, 2.7, 3.6], rotation: [0, -0.6, 0.05], color: "#4f4642", seed: 14, detail: 0 },
  { position: [13.2, 0.45, -5.0], scale: [2.2, 1.6, 2.5], rotation: [0, 0.5, 0], color: "#5d4f46", seed: 15, detail: 0 },
  { position: [16.2, 1.3, -20.5], scale: [3.6, 3.4, 4.2], rotation: [0, 0.28, 0], color: "#443d3a", seed: 16, detail: 0 },
];

const CANYON_TREES: TreeSpec[] = [
  // Left cliff pine trees (seated solidly into the rocky ridges)
  { position: [-18.2, 9.0, -13.0], scale: 1.15, rotationY: 0.4 },
  { position: [-16.6, 8.7, -15.6], scale: 0.95, rotationY: 1.7 },
  { position: [-16.2, 5.9, -4.8], scale: 0.95, rotationY: 2.3 },
  { position: [-17.8, 5.8, -7.2], scale: 0.85, rotationY: 0.9 },
  { position: [-19.4, 11.5, -21.8], scale: 1.25, rotationY: 1.2 },
  { position: [-17.4, 11.0, -23.6], scale: 1.0, rotationY: 2.8 },

  // Right cliff pine trees
  { position: [18.4, 10.2, -14.2], scale: 1.2, rotationY: 0.7 },
  { position: [20.6, 9.9, -17.0], scale: 0.95, rotationY: 2.1 },
  { position: [16.6, 6.4, -6.2], scale: 0.95, rotationY: 1.4 },
  { position: [18.2, 6.2, -8.4], scale: 0.82, rotationY: 3.0 },
  { position: [19.8, 12.5, -23.2], scale: 1.3, rotationY: 0.2 },
  { position: [21.8, 11.9, -25.2], scale: 1.05, rotationY: 1.9 },
];

function MapScenery({ map }: { map: WorldMap }) {
  if (map === "canyon") {
    return (
      <group>
        {/* Jagged low-poly canyon cliffs framing the boat */}
        {CANYON_ROCKS.map((rock) => (
          <JaggedRock key={rock.seed} {...rock} />
        ))}

        {/* Low-poly green pine trees perched on the cliff tops */}
        {CANYON_TREES.map((tree, idx) => (
          <PineTree key={idx} {...tree} />
        ))}
      </group>
    );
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

export default function World() {
  const map = useBoatStore((state) => state.map);
  const timeOfDay = useBoatStore((state) => state.timeOfDay);

  const preset = TIME_PRESETS[timeOfDay];
  const waterColor = WATER_COLORS[map][timeOfDay];
  const isNight = timeOfDay === "night";

  return (
    <>
      <color attach="background" args={[preset.bg]} />
      <fog attach="fog" args={[preset.fog, 22, 75]} />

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

      {/* Water surface strictly at y = 0 (per boat.md) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[150, 150]} />
        <meshStandardMaterial
          color={waterColor}
          roughness={0.2}
          metalness={0.45}
        />
      </mesh>
    </>
  );
}
