export interface PontoonProps {
  x: number;
  color?: string;
}

export default function Pontoon({ x, color = "#2b2d30" }: PontoonProps) {
  return (
    <group position={[x, 0.05, 0]}>
      {/* Main hull cylinder aligned along Z-axis (boat faces -Z) */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.3, 0.3, 4.6, 20]} />
        <meshStandardMaterial color={color} metalness={0.35} roughness={0.55} />
      </mesh>

      {/* Tapered nose cone at the front (-Z) */}
      <mesh position={[0, 0, -2.55]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.3, 0.5, 20]} />
        <meshStandardMaterial color={color} metalness={0.35} roughness={0.55} />
      </mesh>
    </group>
  );
}
