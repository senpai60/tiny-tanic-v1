import { Text } from "@react-three/drei";
import type { RoofStyle, WindowStyle } from "../../../store/useBoatStore";
import CabinLight from "./CabinLight";
import CabinRoof from "./CabinRoof";
import Props from "./Props";

export interface CabinProps {
  boatName: string;
  woodColor: string;
  roofStyle: RoofStyle;
  windowStyle: WindowStyle;
  solarPanel?: boolean;
  lightOn?: boolean;
}

interface CabinWindowProps {
  style: WindowStyle;
  position: [number, number, number];
  rotation?: [number, number, number];
}

function CabinWindow({
  style,
  position,
  rotation = [0, 0, 0],
}: CabinWindowProps) {
  return (
    <group position={position} rotation={rotation}>
      {style === "round" ? (
        <>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.28, 0.28, 0.11, 20]} />
            <meshStandardMaterial color="#3b2618" roughness={0.6} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.22, 0.22, 0.125, 20]} />
            <meshStandardMaterial
              color="#93c5fd"
              roughness={0.15}
              metalness={0.2}
              transparent
              opacity={0.75}
            />
          </mesh>
        </>
      ) : (
        <>
          <mesh>
            <boxGeometry args={[0.11, 0.56, 0.66]} />
            <meshStandardMaterial color="#3b2618" roughness={0.6} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.125, 0.44, 0.54]} />
            <meshStandardMaterial
              color="#93c5fd"
              roughness={0.15}
              metalness={0.2}
              transparent
              opacity={0.75}
            />
          </mesh>
        </>
      )}
    </group>
  );
}

function FrontWindshield({ woodColor }: { woodColor: string }) {
  // Front wall at local z=-1.26 (world z=-1.9), width=2.2 (-1.1..+1.1), height=1.7 (0..1.7)
  // Real see-through cutout opening: x=-0.75..+0.75 (1.50m wide), y=0.78..1.46 (0.68m tall)
  return (
    <group>
      {/* Bottom front wall */}
      <mesh position={[0, 0.39, -1.26]}>
        <boxGeometry args={[2.2, 0.78, 0.08]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>
      {/* Top front header */}
      <mesh position={[0, 1.58, -1.26]}>
        <boxGeometry args={[2.2, 0.24, 0.08]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>
      {/* Left front pillar */}
      <mesh position={[-0.925, 1.12, -1.26]}>
        <boxGeometry args={[0.35, 0.68, 0.08]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>
      {/* Right front pillar */}
      <mesh position={[0.925, 1.12, -1.26]}>
        <boxGeometry args={[0.35, 0.68, 0.08]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>

      {/* Dark wood windshield frame trim */}
      <mesh position={[0, 1.46, -1.26]}>
        <boxGeometry args={[1.56, 0.05, 0.11]} />
        <meshStandardMaterial color="#3b2618" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.78, -1.26]}>
        <boxGeometry args={[1.56, 0.05, 0.12]} />
        <meshStandardMaterial color="#3b2618" roughness={0.6} />
      </mesh>
      <mesh position={[-0.75, 1.12, -1.26]}>
        <boxGeometry args={[0.05, 0.63, 0.11]} />
        <meshStandardMaterial color="#3b2618" roughness={0.6} />
      </mesh>
      <mesh position={[0.75, 1.12, -1.26]}>
        <boxGeometry args={[0.05, 0.63, 0.11]} />
        <meshStandardMaterial color="#3b2618" roughness={0.6} />
      </mesh>

      {/* Clear see-through windshield glass (depthWrite=false avoids sorting artifacts over water/cliffs) */}
      <mesh position={[0, 1.12, -1.26]}>
        <boxGeometry args={[1.45, 0.63, 0.015]} />
        <meshStandardMaterial
          color="#e0f2fe"
          roughness={0.08}
          metalness={0.1}
          transparent
          opacity={0.22}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function BoatNameplate({
  name,
  position,
  rotation,
}: {
  name: string;
  position: [number, number, number];
  rotation: [number, number, number];
}) {
  return (
    <group position={position} rotation={rotation}>
      {/* Dark wood plaque backing sitting proud of outer cabin wall */}
      <mesh>
        <boxGeometry args={[0.88, 0.24, 0.02]} />
        <meshStandardMaterial color="#2b1b12" roughness={0.6} />
      </mesh>
      {/* Subtle brass corner studs */}
      {(
        [
          [-0.39, 0.08],
          [0.39, 0.08],
          [-0.39, -0.08],
          [0.39, -0.08],
        ] as const
      ).map(([x, y], i) => (
        <mesh key={i} position={[x, y, 0.012]}>
          <sphereGeometry args={[0.012, 8, 8]} />
          <meshStandardMaterial color="#d4a64a" metalness={0.8} roughness={0.25} />
        </mesh>
      ))}
      {/* Crisp custom boat name text */}
      <Text
        position={[0, 0, 0.014]}
        fontSize={0.105}
        maxWidth={0.74}
        color="#f5d08a"
        anchorX="center"
        anchorY="middle"
      >
        {name}
      </Text>
    </group>
  );
}

export default function Cabin({
  boatName,
  woodColor,
  roofStyle,
  windowStyle,
  solarPanel = false,
  lightOn = true,
}: CabinProps) {
  return (
    // Pivot sits at deck surface y=0.45, centered over cabin footprint Z=-1.9 to +0.7
    // Width(X)=2.2 (-1.1 to +1.1), Length(Z)=2.6, Height(Y)=1.7 (top at y=2.15)
    // Rear wall (local z=+1.3, world z=+0.7) is intentionally left OPEN.
    <group position={[0, 0.45, -0.6]}>
      {/* Front wall (world z=-1.9) with real see-through windshield cutout */}
      <FrontWindshield woodColor={woodColor} />

      {/* Left wall (world x=-1.1) */}
      <mesh position={[-1.06, 0.85, 0.04]}>
        <boxGeometry args={[0.08, 1.7, 2.52]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>

      {/* Right wall (world x=+1.1) */}
      <mesh position={[1.06, 0.85, 0.04]}>
        <boxGeometry args={[0.08, 1.7, 2.52]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>

      {/* Side windows (left, right) */}
      <CabinWindow style={windowStyle} position={[-1.06, 1.05, -0.1]} />
      <CabinWindow style={windowStyle} position={[1.06, 1.05, -0.1]} />

      {/* Outer side wall boat nameplates (rear half, clear of side windows) */}
      <BoatNameplate
        name={boatName}
        position={[-1.11, 1.02, 0.76]}
        rotation={[0, -Math.PI / 2, 0]}
      />
      <BoatNameplate
        name={boatName}
        position={[1.11, 1.02, 0.76]}
        rotation={[0, Math.PI / 2, 0]}
      />

      {/* Roof, interior ceiling light & cabin props */}
      <CabinRoof roofStyle={roofStyle} solarPanel={solarPanel} />
      <CabinLight isOn={lightOn} />
      <Props />
    </group>
  );
}
