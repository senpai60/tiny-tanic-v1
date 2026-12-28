import { BOAT_DIMS } from "../../../config/boatDimensions";

export interface PontoonProps {
  x: number;
  color?: string;
}

export default function Pontoon({ x, color = "#2b2d30" }: PontoonProps) {
  const { y, radius, length, noseLength } = BOAT_DIMS.pontoon;

  return (
    <group position={[x, y, 0]}>
      {/* Main hull cylinder aligned along Z-axis (boat faces -Z) */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[radius, radius, length, 22]} />
        <meshStandardMaterial color={color} metalness={0.35} roughness={0.55} />
      </mesh>

      {/* Tapered nose cone at the front (-Z) */}
      <mesh
        position={[0, 0, -(length / 2 + noseLength / 2)]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <coneGeometry args={[radius, noseLength, 22]} />
        <meshStandardMaterial color={color} metalness={0.35} roughness={0.55} />
      </mesh>
    </group>
  );
}
