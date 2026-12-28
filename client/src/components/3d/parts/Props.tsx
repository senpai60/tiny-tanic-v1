import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { BOAT_DIMS } from "../../../config/boatDimensions";
import { useBoatStore } from "../../../store/useBoatStore";

// All positions inside this component are cabin-local:
// Cabin origin is [0, BOAT_DIMS.deck.topY, BOAT_DIMS.cabin.centerZ].
// Convert boat-local Z to cabin-local Z by subtracting BOAT_DIMS.cabin.centerZ.

const BED_LOCAL_X = BOAT_DIMS.bed.centerX;
const BED_LOCAL_Z = BOAT_DIMS.bed.centerZ - BOAT_DIMS.cabin.centerZ;
const BED_W = BOAT_DIMS.bed.width;
const BED_L = BOAT_DIMS.bed.length;

const CTR_LOCAL_X = BOAT_DIMS.counter.centerX;
const CTR_LOCAL_Z = BOAT_DIMS.counter.centerZ - BOAT_DIMS.cabin.centerZ;
const CTR_W = BOAT_DIMS.counter.width;
const CTR_L = BOAT_DIMS.counter.length;
const CTR_H = BOAT_DIMS.counter.height; // 0.72 -> world y = 1.17

const STEAM_COUNT = 6;
const STEAM_BASE_OFFSETS: ReadonlyArray<{ x: number; z: number; phase: number }> = [
  { x: -0.05, z: 0.02, phase: 0.0 },
  { x: 0.06, z: -0.03, phase: 0.17 },
  { x: 0.0, z: 0.06, phase: 0.33 },
  { x: -0.06, z: -0.04, phase: 0.5 },
  { x: 0.05, z: 0.05, phase: 0.67 },
  { x: 0.01, z: -0.01, phase: 0.83 },
];

function SteamPuffs({ position }: { position: [number, number, number] }) {
  const puffRefs = useRef<(THREE.Mesh | null)[]>([]);
  const matRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (let i = 0; i < STEAM_COUNT; i++) {
      const mesh = puffRefs.current[i];
      const mat = matRefs.current[i];
      const cfg = STEAM_BASE_OFFSETS[i];
      if (!mesh || !mat) continue;

      const progress = (t * 0.42 + cfg.phase) % 1;
      mesh.position.set(
        cfg.x + Math.sin(t * 1.8 + i * 1.4) * 0.055,
        progress * 0.72,
        cfg.z + Math.cos(t * 1.5 + i * 1.9) * 0.05
      );
      const scale = 0.5 + progress * 1.05;
      mesh.scale.setScalar(scale);
      mat.opacity = Math.sin(progress * Math.PI) * 0.42;
    }
  });

  return (
    <group position={position}>
      {STEAM_BASE_OFFSETS.map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            puffRefs.current[i] = el;
          }}
        >
          <sphereGeometry args={[0.085, 10, 10]} />
          <meshStandardMaterial
            ref={(el) => {
              matRefs.current[i] = el;
            }}
            color="#f8fafc"
            roughness={1}
            transparent
            opacity={0}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

function CozyBed() {
  const matW = BED_W - 0.06; // 0.94
  const matL = BED_L - 0.07; // 1.98
  const blanketLen = 1.34;
  const blanketCenterZ = matL / 2 - blanketLen / 2 + 0.02; // overhangs rear +0.02 cleanly
  const drapeX = matW / 2 + 0.01; // flush outside mattress right edge
  const footDrapeZ = matL / 2 + 0.01; // flush outside mattress rear edge

  return (
    <group position={[BED_LOCAL_X, 0, BED_LOCAL_Z]}>
      {/* Wooden bed base (y: 0 -> 0.18) */}
      <mesh position={[0, 0.09, 0]}>
        <boxGeometry args={[BED_W, 0.18, BED_L]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.85} />
      </mesh>

      {/* Cream mattress (y: 0.18 -> 0.34, strictly zero overlap with blanket) */}
      <mesh position={[0, 0.26, 0]}>
        <boxGeometry args={[matW, 0.16, matL]} />
        <meshStandardMaterial color="#f2ece1" roughness={0.92} />
      </mesh>

      {/* Red blanket top (y: 0.34 -> 0.385) */}
      <mesh position={[0, 0.3625, blanketCenterZ]}>
        <boxGeometry args={[matW + 0.04, 0.045, blanketLen]} />
        <meshStandardMaterial color="#b83227" roughness={0.95} />
      </mesh>
      {/* Draped blanket edge on aisle side (+X) */}
      <mesh position={[drapeX, 0.265, blanketCenterZ]}>
        <boxGeometry args={[0.02, 0.15, blanketLen]} />
        <meshStandardMaterial color="#a62b21" roughness={0.95} />
      </mesh>
      {/* Draped blanket foot edge facing open rear (+Z), stops cleanly at aisle drape */}
      <mesh position={[-0.01, 0.265, footDrapeZ]}>
        <boxGeometry args={[matW + 0.02, 0.15, 0.02]} />
        <meshStandardMaterial color="#a62b21" roughness={0.95} />
      </mesh>
      {/* Folded blanket cuff cleanly on top of blanket (y: 0.385 -> 0.425) */}
      <mesh position={[0, 0.405, blanketCenterZ - blanketLen / 2 + 0.1]}>
        <boxGeometry args={[matW + 0.04, 0.04, 0.2]} />
        <meshStandardMaterial color="#d14236" roughness={0.95} />
      </mesh>

      {/* Pillow resting cleanly above mattress (min corner y ≈ 0.344 > 0.34) */}
      <mesh position={[0, 0.41, -matL / 2 + 0.28]} rotation={[0.08, 0, 0]}>
        <boxGeometry args={[0.7, 0.1, 0.38]} />
        <meshStandardMaterial color="#f8f4ec" roughness={0.95} />
      </mesh>
    </group>
  );
}

function KitchenCabinet() {
  const slabH = 0.06;
  const bodyH = CTR_H - slabH; // 0.66
  const bodyW = CTR_W - 0.06; // 0.72
  const bodyL = CTR_L - 0.08; // 1.77

  return (
    <group position={[CTR_LOCAL_X, 0, CTR_LOCAL_Z]}>
      {/* Wooden cabinet body (y: 0 -> 0.66) */}
      <mesh position={[0, bodyH / 2, 0]}>
        <boxGeometry args={[bodyW, bodyH, bodyL]} />
        <meshStandardMaterial color="#6b4423" roughness={0.85} />
      </mesh>

      {/* Recessed cabinet doors facing the aisle (-X) */}
      <mesh position={[-(bodyW / 2 + 0.01), bodyH * 0.46, -bodyL * 0.24]}>
        <boxGeometry args={[0.02, 0.5, 0.72]} />
        <meshStandardMaterial color="#59361a" roughness={0.85} />
      </mesh>
      <mesh position={[-(bodyW / 2 + 0.01), bodyH * 0.46, bodyL * 0.24]}>
        <boxGeometry args={[0.02, 0.5, 0.72]} />
        <meshStandardMaterial color="#59361a" roughness={0.85} />
      </mesh>
      {/* Brushed-metal door knobs */}
      <mesh position={[-(bodyW / 2 + 0.03), bodyH * 0.6, -0.11]}>
        <sphereGeometry args={[0.025, 10, 10]} />
        <meshStandardMaterial color="#d4d4d8" metalness={0.75} roughness={0.25} />
      </mesh>
      <mesh position={[-(bodyW / 2 + 0.03), bodyH * 0.6, 0.11]}>
        <sphereGeometry args={[0.025, 10, 10]} />
        <meshStandardMaterial color="#d4d4d8" metalness={0.75} roughness={0.25} />
      </mesh>

      {/* Countertop slab (top strictly at CTR_H = 0.72 -> world y = 1.17) */}
      <mesh position={[0, bodyH + slabH / 2, 0]}>
        <boxGeometry args={[CTR_W, slabH, CTR_L]} />
        <meshStandardMaterial color="#c89b6e" roughness={0.68} />
      </mesh>
    </group>
  );
}

function ButaneStove({ isCooking }: { isCooking: boolean }) {
  const flameRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!flameRef.current) return;
    const flicker = 0.92 + Math.sin(state.clock.elapsedTime * 18) * 0.12;
    flameRef.current.scale.set(flicker, 1, flicker);
  });

  return (
    <group position={[CTR_LOCAL_X, CTR_H, CTR_LOCAL_Z + 0.28]}>
      <mesh position={[0, 0.035, 0]}>
        <boxGeometry args={[0.44, 0.07, 0.5]} />
        <meshStandardMaterial color="#2d3436" metalness={0.4} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.077, -0.17]}>
        <boxGeometry args={[0.39, 0.015, 0.12]} />
        <meshStandardMaterial color="#475569" metalness={0.35} roughness={0.5} />
      </mesh>
      <mesh position={[-0.23, 0.036, -0.16]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.025, 0.025, 0.026, 12]} />
        <meshStandardMaterial color="#e11d48" roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.078, 0.05]} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.12, 0.013, 8, 20]} />
        <meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.074, 0.05]}>
        <cylinderGeometry args={[0.062, 0.062, 0.012, 14]} />
        <meshStandardMaterial color="#64748b" metalness={0.7} roughness={0.3} />
      </mesh>

      {isCooking && (
        <mesh
          ref={flameRef}
          position={[0, 0.082, 0.05]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <torusGeometry args={[0.072, 0.015, 8, 16]} />
          <meshStandardMaterial
            color="#7dd3fc"
            emissive="#38bdf8"
            emissiveIntensity={2.6}
            transparent
            opacity={0.9}
          />
        </mesh>
      )}
    </group>
  );
}

function ChickenPot({
  hasStove,
  isCooking,
}: {
  hasStove: boolean;
  isCooking: boolean;
}) {
  const potY = hasStove ? CTR_H + 0.09 : CTR_H;
  const potZ = hasStove ? CTR_LOCAL_Z + 0.33 : CTR_LOCAL_Z + 0.28;

  return (
    <group position={[CTR_LOCAL_X, potY, potZ]}>
      <mesh position={[0, 0.085, 0]}>
        <cylinderGeometry args={[0.155, 0.14, 0.17, 20]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.135, -0.16]}>
        <boxGeometry args={[0.09, 0.022, 0.032]} />
        <meshStandardMaterial color="#334155" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.135, 0.16]}>
        <boxGeometry args={[0.09, 0.022, 0.032]} />
        <meshStandardMaterial color="#334155" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.156, 0]}>
        <cylinderGeometry args={[0.14, 0.14, 0.022, 18]} />
        <meshStandardMaterial color="#c47a2c" roughness={0.22} metalness={0.05} />
      </mesh>
      <mesh position={[-0.04, 0.172, 0.025]} rotation={[0.3, 0.5, 0.2]}>
        <sphereGeometry args={[0.044, 10, 10]} />
        <meshStandardMaterial color="#9a4e1c" roughness={0.75} />
      </mesh>
      <mesh position={[0.045, 0.17, -0.028]} rotation={[-0.2, 1.1, 0.4]}>
        <sphereGeometry args={[0.036, 10, 10]} />
        <meshStandardMaterial color="#854216" roughness={0.75} />
      </mesh>
      <mesh position={[0.012, 0.175, 0.05]} rotation={[0.4, 0.2, -0.3]}>
        <cylinderGeometry args={[0.012, 0.018, 0.062, 8]} />
        <meshStandardMaterial color="#d6b48c" roughness={0.8} />
      </mesh>

      {isCooking && <SteamPuffs position={[0, 0.185, 0]} />}
    </group>
  );
}

export default function Props() {
  const bed = useBoatStore((state) => state.props.bed);
  const stove = useBoatStore((state) => state.props.stove);
  const chickenPot = useBoatStore((state) => state.props.chickenPot);
  const isCooking = useBoatStore((state) => state.isCooking);

  return (
    <group>
      {bed && <CozyBed />}
      <KitchenCabinet />
      {stove && <ButaneStove isCooking={isCooking} />}
      {chickenPot && <ChickenPot hasStove={stove} isCooking={isCooking} />}
    </group>
  );
}
