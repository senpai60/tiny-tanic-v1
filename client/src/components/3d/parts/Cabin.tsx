import { Text } from "@react-three/drei";
import { BOAT_DIMS } from "../../../config/boatDimensions";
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
            <cylinderGeometry args={[0.36, 0.36, 0.13, 22]} />
            <meshStandardMaterial color="#3b2618" roughness={0.6} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.29, 0.29, 0.145, 22]} />
            <meshStandardMaterial
              color="#93c5fd"
              roughness={0.15}
              metalness={0.2}
              transparent
              opacity={0.72}
            />
          </mesh>
        </>
      ) : (
        <>
          <mesh>
            <boxGeometry args={[0.13, 0.7, 0.84]} />
            <meshStandardMaterial color="#3b2618" roughness={0.6} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.145, 0.56, 0.7]} />
            <meshStandardMaterial
              color="#93c5fd"
              roughness={0.15}
              metalness={0.2}
              transparent
              opacity={0.72}
            />
          </mesh>
        </>
      )}
    </group>
  );
}

function FrontWindshield({ woodColor }: { woodColor: string }) {
  // Cabin width = 3.2 (-1.6..+1.6), height = 2.3 (0..2.3), front wall at local z = -1.85
  // Wide clear cutout opening: x = -1.12..+1.12 (2.24m), y = 0.92..1.86 (0.94m)
  const frontZ = -(BOAT_DIMS.cabin.length / 2 - BOAT_DIMS.cabin.wallThickness / 2);
  const t = BOAT_DIMS.cabin.wallThickness;

  return (
    <group>
      {/* Bottom front wall (y: 0 -> 0.92) */}
      <mesh position={[0, 0.46, frontZ]}>
        <boxGeometry args={[3.2, 0.92, t]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>
      {/* Top front header (y: 1.86 -> 2.30) */}
      <mesh position={[0, 2.08, frontZ]}>
        <boxGeometry args={[3.2, 0.44, t]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>
      {/* Left front pillar (x: -1.60 -> -1.12) */}
      <mesh position={[-1.36, 1.39, frontZ]}>
        <boxGeometry args={[0.48, 0.94, t]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>
      {/* Right front pillar (x: +1.12 -> +1.60) */}
      <mesh position={[1.36, 1.39, frontZ]}>
        <boxGeometry args={[0.48, 0.94, t]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>

      {/* Dark wood windshield frame trim */}
      <mesh position={[0, 1.86, frontZ]}>
        <boxGeometry args={[2.32, 0.06, 0.13]} />
        <meshStandardMaterial color="#3b2618" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.92, frontZ]}>
        <boxGeometry args={[2.32, 0.06, 0.14]} />
        <meshStandardMaterial color="#3b2618" roughness={0.6} />
      </mesh>
      <mesh position={[-1.12, 1.39, frontZ]}>
        <boxGeometry args={[0.06, 0.88, 0.13]} />
        <meshStandardMaterial color="#3b2618" roughness={0.6} />
      </mesh>
      <mesh position={[1.12, 1.39, frontZ]}>
        <boxGeometry args={[0.06, 0.88, 0.13]} />
        <meshStandardMaterial color="#3b2618" roughness={0.6} />
      </mesh>

      {/* Clear see-through windshield glass */}
      <mesh position={[0, 1.39, frontZ]}>
        <boxGeometry args={[2.18, 0.88, 0.015]} />
        <meshStandardMaterial
          color="#e0f2fe"
          roughness={0.08}
          metalness={0.1}
          transparent
          opacity={0.2}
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
      <mesh>
        <boxGeometry args={[1.22, 0.34, 0.024]} />
        <meshStandardMaterial color="#2b1b12" roughness={0.6} />
      </mesh>
      {(
        [
          [-0.55, 0.12],
          [0.55, 0.12],
          [-0.55, -0.12],
          [0.55, -0.12],
        ] as const
      ).map(([x, y], i) => (
        <mesh key={i} position={[x, y, 0.015]}>
          <sphereGeometry args={[0.016, 8, 8]} />
          <meshStandardMaterial color="#d4a64a" metalness={0.8} roughness={0.25} />
        </mesh>
      ))}
      <Text
        position={[0, 0, 0.017]}
        fontSize={0.145}
        letterSpacing={0.05}
        lineHeight={1}
        maxWidth={1.1}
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
  const { width, length, height, wallThickness, centerZ } = BOAT_DIMS.cabin;
  const sideWallX = width / 2 - wallThickness / 2; // 1.55
  const sideWallLen = length - wallThickness; // 3.70
  const sideWallZ = wallThickness / 2; // +0.05 (butt joint cleanly behind front wall)
  const nameplateX = width / 2 + 0.012; // 1.612

  return (
    // Pivot sits at deck surface y=0.45, centered over cabin footprint Z=-2.8 to +1.0
    // Rear wall (local z=+1.9, world z=+1.0) is intentionally left OPEN.
    <group position={[0, BOAT_DIMS.deck.topY, centerZ]}>
      <FrontWindshield woodColor={woodColor} />

      {/* Left wall */}
      <mesh position={[-sideWallX, height / 2, sideWallZ]}>
        <boxGeometry args={[wallThickness, height, sideWallLen]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>

      {/* Right wall */}
      <mesh position={[sideWallX, height / 2, sideWallZ]}>
        <boxGeometry args={[wallThickness, height, sideWallLen]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>

      {/* Side windows */}
      <CabinWindow style={windowStyle} position={[-sideWallX, 1.35, -0.25]} />
      <CabinWindow style={windowStyle} position={[sideWallX, 1.35, -0.25]} />

      {/* Outer side wall boat nameplates (rear half, clear of windows) */}
      <BoatNameplate
        name={boatName}
        position={[-nameplateX, 1.32, 1.05]}
        rotation={[0, -Math.PI / 2, 0]}
      />
      <BoatNameplate
        name={boatName}
        position={[nameplateX, 1.32, 1.05]}
        rotation={[0, Math.PI / 2, 0]}
      />

      {/* Roof, interior ceiling light & cabin props */}
      <CabinRoof roofStyle={roofStyle} solarPanel={solarPanel} />
      <CabinLight isOn={lightOn} />
      <Props />
    </group>
  );
}
