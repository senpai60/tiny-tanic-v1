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

function MapScenery({ map }: { map: WorldMap }) {
  if (map === "canyon") {
    return (
      <group>
        {/* Distant red-rock canyon walls framing the boat */}
        <mesh position={[-18, 4.5, -14]}>
          <boxGeometry args={[10, 10, 26]} />
          <meshStandardMaterial color="#8c4a32" roughness={0.95} />
        </mesh>
        <mesh position={[19, 5.5, -16]}>
          <boxGeometry args={[12, 12, 30]} />
          <meshStandardMaterial color="#7a3e29" roughness={0.95} />
        </mesh>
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
