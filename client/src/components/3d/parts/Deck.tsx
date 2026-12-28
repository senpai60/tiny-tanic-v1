import { BOAT_DIMS } from "../../../config/boatDimensions";

export interface DeckProps {
  woodColor: string;
}

export default function Deck({ woodColor }: DeckProps) {
  const { width, length, height, centerY } = BOAT_DIMS.deck;
  const trimHalfX = width / 2 + 0.02;

  return (
    <group position={[0, centerY, 0]}>
      {/* Main wooden deck — top surface strictly at y = BOAT_DIMS.deck.topY (0.45) */}
      <mesh>
        <boxGeometry args={[width, height, length]} />
        <meshStandardMaterial color={woodColor} roughness={0.75} />
      </mesh>

      {/* Flush outer side trim rails */}
      <mesh position={[-trimHalfX, 0, 0]}>
        <boxGeometry args={[0.04, height, length + 0.04]} />
        <meshStandardMaterial color="#3b2618" roughness={0.8} />
      </mesh>
      <mesh position={[trimHalfX, 0, 0]}>
        <boxGeometry args={[0.04, height, length + 0.04]} />
        <meshStandardMaterial color="#3b2618" roughness={0.8} />
      </mesh>
    </group>
  );
}
