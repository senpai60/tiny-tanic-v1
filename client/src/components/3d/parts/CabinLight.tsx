import { BOAT_DIMS } from "../../../config/boatDimensions";

export interface CabinLightProps {
  isOn: boolean;
  position?: [number, number, number];
}

export default function CabinLight({
  isOn,
  position = [0, BOAT_DIMS.cabin.height, 0.2],
}: CabinLightProps) {
  return (
    <group position={position}>
      {/* Hanging cord attached to ceiling */}
      <mesh position={[0, -0.09, 0]}>
        <cylinderGeometry args={[0.012, 0.012, 0.18, 8]} />
        <meshStandardMaterial color="#1f1f1f" roughness={0.7} />
      </mesh>

      {/* Lantern shade */}
      <mesh position={[0, -0.2, 0]}>
        <coneGeometry args={[0.14, 0.09, 16]} />
        <meshStandardMaterial color="#2f3542" metalness={0.5} roughness={0.4} />
      </mesh>

      {/* Glowing bulb */}
      <mesh position={[0, -0.25, 0]}>
        <sphereGeometry args={[0.065, 16, 16]} />
        <meshStandardMaterial
          color={isOn ? "#ffe0a3" : "#cbd5e1"}
          emissive={isOn ? "#ffb347" : "#000000"}
          emissiveIntensity={isOn ? 1.8 : 0}
          roughness={0.25}
        />
      </mesh>

      {/* Warm interior light */}
      {isOn && (
        <pointLight
          position={[0, -0.32, 0]}
          intensity={6}
          color="#ffb347"
          distance={6}
          decay={2}
        />
      )}
    </group>
  );
}
