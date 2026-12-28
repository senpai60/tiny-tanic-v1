import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { useBoatStore } from "../../../store/useBoatStore";

// All positions inside this component are cabin-local:
// Cabin origin is [0, 0.45, -0.6], so local y = 0 is the deck top (world y = 0.45).
// Countertop top is local y = 0.65 (world y = 1.10), per boat.md.

const STEAM_COUNT = 6;
const STEAM_BASE_OFFSETS: ReadonlyArray<{ x: number; z: number; phase: number }> = [
  { x: -0.04, z: 0.02, phase: 0.0 },
  { x: 0.05, z: -0.03, phase: 0.17 },
  { x: 0.0, z: 0.05, phase: 0.33 },
  { x: -0.05, z: -0.04, phase: 0.5 },
  { x: 0.04, z: 0.04, phase: 0.67 },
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

      // Looping normalized progress 0 -> 1
      const progress = (t * 0.42 + cfg.phase) % 1;
      mesh.position.set(
        cfg.x + Math.sin(t * 1.8 + i * 1.4) * 0.045,
        progress * 0.62,
        cfg.z + Math.cos(t * 1.5 + i * 1.9) * 0.04
      );
      const scale = 0.45 + progress * 0.95;
      mesh.scale.setScalar(scale);

      // Soft fade-in at bottom and fade-out as it rises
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
          <sphereGeometry args={[0.075, 10, 10]} />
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
  return (
    <group position={[-0.55, 0, -0.2]}>
      {/* Wooden bed base (y: 0 -> 0.16, z: -0.94 -> +0.94) */}
      <mesh position={[0, 0.08, 0]}>
        <boxGeometry args={[0.86, 0.16, 1.88]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.85} />
      </mesh>

      {/* Cream mattress (y: 0.16 -> 0.30, x: -0.40 -> +0.40, z: -0.91 -> +0.91) */}
      <mesh position={[0, 0.23, 0]}>
        <boxGeometry args={[0.8, 0.14, 1.82]} />
        <meshStandardMaterial color="#f2ece1" roughness={0.92} />
      </mesh>

      {/* Red blanket top — sits cleanly ON TOP of mattress (y: 0.30 -> 0.34, zero overlap) */}
      <mesh position={[0, 0.32, 0.31]}>
        <boxGeometry args={[0.84, 0.04, 1.24]} />
        <meshStandardMaterial color="#b83227" roughness={0.95} />
      </mesh>
      {/* Draped blanket side on the aisle edge (x: 0.40 -> 0.42, y: 0.17 -> 0.30) */}
      <mesh position={[0.41, 0.235, 0.31]}>
        <boxGeometry args={[0.02, 0.13, 1.24]} />
        <meshStandardMaterial color="#a62b21" roughness={0.95} />
      </mesh>
      {/* Draped blanket end facing the open rear (z: 0.91 -> 0.93, stops at aisle drape x=0.40) */}
      <mesh position={[-0.01, 0.235, 0.92]}>
        <boxGeometry args={[0.82, 0.13, 0.02]} />
        <meshStandardMaterial color="#a62b21" roughness={0.95} />
      </mesh>
      {/* Folded blanket cuff resting cleanly ON TOP of blanket (y: 0.34 -> 0.376) */}
      <mesh position={[0, 0.358, -0.22]}>
        <boxGeometry args={[0.84, 0.036, 0.18]} />
        <meshStandardMaterial color="#d14236" roughness={0.95} />
      </mesh>

      {/* Pillow resting cleanly above mattress (min corner y ≈ 0.303 > 0.30) */}
      <mesh position={[0, 0.362, -0.66]} rotation={[0.08, 0, 0]}>
        <boxGeometry args={[0.6, 0.09, 0.34]} />
        <meshStandardMaterial color="#f8f4ec" roughness={0.95} />
      </mesh>
    </group>
  );
}

function KitchenCabinet() {
  return (
    <group position={[0.65, 0, -0.35]}>
      {/* Wooden cabinet body (y: 0 -> 0.60) */}
      <mesh position={[0, 0.3, 0]}>
        <boxGeometry args={[0.62, 0.6, 1.44]} />
        <meshStandardMaterial color="#6b4423" roughness={0.85} />
      </mesh>

      {/* Recessed cabinet doors facing the aisle (-X) */}
      <mesh position={[-0.315, 0.27, -0.34]}>
        <boxGeometry args={[0.02, 0.44, 0.58]} />
        <meshStandardMaterial color="#59361a" roughness={0.85} />
      </mesh>
      <mesh position={[-0.315, 0.27, 0.34]}>
        <boxGeometry args={[0.02, 0.44, 0.58]} />
        <meshStandardMaterial color="#59361a" roughness={0.85} />
      </mesh>
      {/* Small brushed-metal door knobs */}
      <mesh position={[-0.335, 0.36, -0.1]}>
        <sphereGeometry args={[0.022, 10, 10]} />
        <meshStandardMaterial color="#d4d4d8" metalness={0.75} roughness={0.25} />
      </mesh>
      <mesh position={[-0.335, 0.36, 0.1]}>
        <sphereGeometry args={[0.022, 10, 10]} />
        <meshStandardMaterial color="#d4d4d8" metalness={0.75} roughness={0.25} />
      </mesh>

      {/* Countertop slab (y: 0.60 -> 0.65, matches world y = 1.10) */}
      <mesh position={[0, 0.625, 0]}>
        <boxGeometry args={[0.68, 0.05, 1.52]} />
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
    <group position={[0.64, 0.65, -0.1]}>
      {/* Main portable stove chassis */}
      <mesh position={[0, 0.03, 0]}>
        <boxGeometry args={[0.38, 0.06, 0.44]} />
        <meshStandardMaterial color="#2d3436" metalness={0.4} roughness={0.45} />
      </mesh>

      {/* Butane canister cover bay */}
      <mesh position={[0, 0.066, -0.15]}>
        <boxGeometry args={[0.34, 0.014, 0.11]} />
        <meshStandardMaterial color="#475569" metalness={0.35} roughness={0.5} />
      </mesh>

      {/* Control knob facing the aisle (-X) */}
      <mesh position={[-0.2, 0.032, -0.14]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.022, 0.022, 0.024, 12]} />
        <meshStandardMaterial color="#e11d48" roughness={0.4} />
      </mesh>

      {/* Burner grate ring */}
      <mesh position={[0, 0.068, 0.04]} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.105, 0.012, 8, 20]} />
        <meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.4} />
      </mesh>

      {/* Burner head */}
      <mesh position={[0, 0.064, 0.04]}>
        <cylinderGeometry args={[0.055, 0.055, 0.012, 14]} />
        <meshStandardMaterial color="#64748b" metalness={0.7} roughness={0.3} />
      </mesh>

      {/* Blue butane flame ring while cooking */}
      {isCooking && (
        <mesh
          ref={flameRef}
          position={[0, 0.072, 0.04]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <torusGeometry args={[0.062, 0.014, 8, 16]} />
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
  // Rest on stove grate when stove is present; otherwise directly on countertop (local y = 0.65)
  const potY = hasStove ? 0.728 : 0.65;
  const potZ = hasStove ? -0.06 : -0.1;

  return (
    <group position={[0.64, potY, potZ]}>
      {/* Pot body */}
      <mesh position={[0, 0.075, 0]}>
        <cylinderGeometry args={[0.135, 0.12, 0.15, 20]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.28} />
      </mesh>

      {/* Side handles */}
      <mesh position={[0, 0.12, -0.14]}>
        <boxGeometry args={[0.08, 0.02, 0.03]} />
        <meshStandardMaterial color="#334155" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.12, 0.14]}>
        <boxGeometry args={[0.08, 0.02, 0.03]} />
        <meshStandardMaterial color="#334155" roughness={0.6} />
      </mesh>

      {/* Golden simmering broth */}
      <mesh position={[0, 0.138, 0]}>
        <cylinderGeometry args={[0.122, 0.122, 0.02, 18]} />
        <meshStandardMaterial color="#c47a2c" roughness={0.22} metalness={0.05} />
      </mesh>

      {/* Cozy chicken pieces peeking out of the broth */}
      <mesh position={[-0.035, 0.152, 0.02]} rotation={[0.3, 0.5, 0.2]}>
        <sphereGeometry args={[0.038, 10, 10]} />
        <meshStandardMaterial color="#9a4e1c" roughness={0.75} />
      </mesh>
      <mesh position={[0.04, 0.15, -0.025]} rotation={[-0.2, 1.1, 0.4]}>
        <sphereGeometry args={[0.032, 10, 10]} />
        <meshStandardMaterial color="#854216" roughness={0.75} />
      </mesh>
      <mesh position={[0.01, 0.154, 0.045]} rotation={[0.4, 0.2, -0.3]}>
        <cylinderGeometry args={[0.01, 0.016, 0.055, 8]} />
        <meshStandardMaterial color="#d6b48c" roughness={0.8} />
      </mesh>

      {/* Animated gentle steam when cooking */}
      {isCooking && <SteamPuffs position={[0, 0.16, 0]} />}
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
      {/* Left side: Cozy bed with red blanket */}
      {bed && <CozyBed />}

      {/* Right side: Wooden cabinet countertop (top at world y = 1.10) */}
      <KitchenCabinet />

      {/* Stove & chicken pot sitting on the countertop */}
      {stove && <ButaneStove isCooking={isCooking} />}
      {chickenPot && <ChickenPot hasStove={stove} isCooking={isCooking} />}
    </group>
  );
}
