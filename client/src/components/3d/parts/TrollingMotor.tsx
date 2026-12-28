import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";

export interface TrollingMotorProps {
  position?: [number, number, number];
}

// Mounted on the rear open deck edge at [0, 0.45, 2.2] per boat.md.
// Boat faces -Z, rear deck edge is +Z.
export default function TrollingMotor({
  position = [0, 0.45, 2.2],
}: TrollingMotorProps) {
  const propellerRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (propellerRef.current) {
      propellerRef.current.rotation.z += delta * 12;
    }
  });

  return (
    <group position={position}>
      {/* Transom clamp bracket resting flush on rear deck edge (y=0 -> 0.14) */}
      <mesh position={[0, 0.05, -0.04]}>
        <boxGeometry args={[0.16, 0.1, 0.18]} />
        <meshStandardMaterial color="#18181b" metalness={0.45} roughness={0.45} />
      </mesh>
      {/* Rear mounting arm extending just past deck edge */}
      <mesh position={[0, 0.06, 0.1]}>
        <boxGeometry args={[0.12, 0.12, 0.14]} />
        <meshStandardMaterial color="#27272a" metalness={0.45} roughness={0.45} />
      </mesh>
      {/* Clamp tightening knob */}
      <mesh position={[0, 0.125, -0.04]}>
        <cylinderGeometry args={[0.032, 0.032, 0.05, 12]} />
        <meshStandardMaterial color="#3f3f46" metalness={0.5} roughness={0.4} />
      </mesh>

      {/* Vertical black shaft — pod sits near the waterline so propeller stays visible */}
      <mesh position={[0, 0.04, 0.16]}>
        <cylinderGeometry args={[0.024, 0.024, 0.82, 14]} />
        <meshStandardMaterial color="#111113" metalness={0.55} roughness={0.35} />
      </mesh>

      {/* Top electric motor control head */}
      <group position={[0, 0.46, 0.14]}>
        <mesh>
          <boxGeometry args={[0.17, 0.12, 0.24]} />
          <meshStandardMaterial color="#18181b" metalness={0.35} roughness={0.45} />
        </mesh>
        {/* Subtle green battery/power indicator LED */}
        <mesh position={[0, 0.064, -0.06]}>
          <sphereGeometry args={[0.014, 10, 10]} />
          <meshStandardMaterial
            color="#4ade80"
            emissive="#22c55e"
            emissiveIntensity={2}
          />
        </mesh>
        {/* Tiller steering handle pointing forward over rear deck (-Z) */}
        <mesh position={[0, 0.01, -0.25]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.018, 0.018, 0.28, 10]} />
          <meshStandardMaterial color="#18181b" metalness={0.4} roughness={0.5} />
        </mesh>
        {/* Ribbed rubber tiller grip */}
        <mesh position={[0, 0.01, -0.42]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.026, 0.024, 0.16, 12]} />
          <meshStandardMaterial color="#27272a" roughness={0.85} />
        </mesh>
      </group>

      {/* Lower motor pod skimming the waterline (world y ≈ 0.09) */}
      <group position={[0, -0.36, 0.16]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.062, 0.062, 0.24, 16]} />
          <meshStandardMaterial color="#111113" metalness={0.55} roughness={0.35} />
        </mesh>
        {/* Front hydrodynamic nose cap (-Z) */}
        <mesh position={[0, 0, -0.12]}>
          <sphereGeometry args={[0.062, 16, 12]} />
          <meshStandardMaterial color="#111113" metalness={0.55} roughness={0.35} />
        </mesh>

        {/* Spinning 3-blade propeller at rear (+Z) */}
        <group ref={propellerRef} position={[0, 0, 0.145]}>
          {/* Hub */}
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.028, 0.022, 0.055, 12]} />
            <meshStandardMaterial color="#3f3f46" metalness={0.6} roughness={0.35} />
          </mesh>
          {[0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].map((angle, i) => (
            <group key={i} rotation={[0, 0, angle]}>
              <mesh position={[0, 0.072, 0]} rotation={[0.28, 0.22, 0]}>
                <boxGeometry args={[0.036, 0.11, 0.01]} />
                <meshStandardMaterial
                  color="#18181b"
                  metalness={0.45}
                  roughness={0.4}
                />
              </mesh>
            </group>
          ))}
        </group>
      </group>
    </group>
  );
}
