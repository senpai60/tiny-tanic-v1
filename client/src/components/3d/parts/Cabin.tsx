import type { RoofStyle, WindowStyle } from "../../../store/useBoatStore";
import CabinLight from "./CabinLight";
import CabinRoof from "./CabinRoof";

export interface CabinProps {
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

export default function Cabin({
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
      {/* Front wall (world z=-1.9) */}
      <mesh position={[0, 0.85, -1.26]}>
        <boxGeometry args={[2.2, 1.7, 0.08]} />
        <meshStandardMaterial color={woodColor} roughness={0.78} />
      </mesh>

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

      {/* Windows (front, left, right) */}
      <CabinWindow
        style={windowStyle}
        position={[0, 1.05, -1.26]}
        rotation={[0, Math.PI / 2, 0]}
      />
      <CabinWindow style={windowStyle} position={[-1.06, 1.05, -0.1]} />
      <CabinWindow style={windowStyle} position={[1.06, 1.05, -0.1]} />

      {/* Roof & interior ceiling light */}
      <CabinRoof roofStyle={roofStyle} solarPanel={solarPanel} />
      <CabinLight isOn={lightOn} />
    </group>
  );
}
