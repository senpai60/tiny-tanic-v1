export interface DeckProps {
  woodColor: string;
}

export default function Deck({ woodColor }: DeckProps) {
  return (
    <group position={[0, 0.375, 0]}>
      {/* Main wooden deck: width(X)=2.6, height(Y)=0.15, length(Z)=4.4 -> top strictly at y=0.45 */}
      <mesh>
        <boxGeometry args={[2.6, 0.15, 4.4]} />
        <meshStandardMaterial color={woodColor} roughness={0.75} />
      </mesh>

      {/* Subtle side trim rails kept flush with deck top (y=0.45) */}
      <mesh position={[-1.315, 0, 0]}>
        <boxGeometry args={[0.03, 0.15, 4.42]} />
        <meshStandardMaterial color="#3b2618" roughness={0.8} />
      </mesh>
      <mesh position={[1.315, 0, 0]}>
        <boxGeometry args={[0.03, 0.15, 4.42]} />
        <meshStandardMaterial color="#3b2618" roughness={0.8} />
      </mesh>
    </group>
  );
}
