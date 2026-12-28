import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Float, Text } from "@react-three/drei";
import type * as THREE from "three";
import {
  FOREST_BOUNDS,
  FOREST_TREES,
  LANDMARKS,
  ROAD_SEGMENTS,
  SIGNPOSTS,
} from "../../../config/forestConfig";
import { useBoatStore } from "../../../store/useBoatStore";
import BlueprintBoat from "../parts/BlueprintBoat";

function ForestTree({
  position,
  scale,
  rotY,
}: {
  position: [number, number, number];
  scale: number;
  rotY: number;
}) {
  return (
    <group position={position} scale={scale} rotation={[0, rotY, 0]}>
      <mesh position={[0, 0.75, 0]}>
        <cylinderGeometry args={[0.18, 0.28, 1.5, 6]} />
        <meshStandardMaterial color="#4a3222" roughness={0.95} flatShading />
      </mesh>
      <mesh position={[0, 2.2, 0]}>
        <coneGeometry args={[1.35, 2.4, 6]} />
        <meshStandardMaterial color="#1f4d2e" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[0, 3.4, 0]}>
        <coneGeometry args={[1.02, 2.0, 6]} />
        <meshStandardMaterial color="#28613a" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[0, 4.45, 0]}>
        <coneGeometry args={[0.68, 1.6, 6]} />
        <meshStandardMaterial color="#337346" roughness={0.9} flatShading />
      </mesh>
    </group>
  );
}

function RoadSign({
  x,
  z,
  rotY,
  label,
}: {
  x: number;
  z: number;
  rotY: number;
  label: string;
}) {
  return (
    <group position={[x, 0, z]} rotation={[0, rotY, 0]}>
      <mesh position={[0, 1.0, 0]}>
        <cylinderGeometry args={[0.07, 0.09, 2.0, 6]} />
        <meshStandardMaterial color="#4a3222" roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.75, 0.06]}>
        <boxGeometry args={[2.1, 0.52, 0.09]} />
        <meshStandardMaterial color="#6b4423" roughness={0.85} />
      </mesh>
      <Text
        position={[0, 1.75, 0.12]}
        fontSize={0.2}
        color="#fef3c7"
        anchorX="center"
        anchorY="middle"
      >
        {label}
      </Text>
    </group>
  );
}

function LaunchBeacon() {
  const beamRef = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (!beamRef.current) return;
    const pulse = 0.2 + Math.sin(state.clock.elapsedTime * 3.2) * 0.08;
    const mat = beamRef.current.material as THREE.MeshBasicMaterial;
    mat.opacity = pulse;
  });

  return (
    <mesh
      ref={beamRef}
      position={[LANDMARKS.riverDock.pierX, 9.0, LANDMARKS.riverDock.pierZEnd + 2.5]}
    >
      <cylinderGeometry args={[0.45, 1.25, 18, 16, 1, true]} />
      <meshBasicMaterial
        color="#4ade80"
        transparent
        opacity={0.22}
        depthWrite={false}
        side={2}
      />
    </mesh>
  );
}

export default function ForestHub() {
  const boatReadyAtDock = useBoatStore((state) => state.boatReadyAtDock);
  const boatBlueprint = useBoatStore((state) => state.boatBlueprint);
  const { dropZone, boatYard, riverDock } = LANDMARKS;
  const pierLen = Math.abs(riverDock.pierZEnd - riverDock.pierZStart);
  const pierMidZ = (riverDock.pierZStart + riverDock.pierZEnd) / 2;

  return (
    <group>
      {/* Lush low-poly forest valley ground */}
      <mesh position={[0, -0.5, 4]} rotation={[0, 0, 0]}>
        <boxGeometry args={[120, 1.0, 84]} />
        <meshStandardMaterial color="#3c6e47" roughness={0.95} />
      </mesh>

      {/* River channel running along the north edge (z < -38) */}
      <mesh
        position={[0, FOREST_BOUNDS.riverWaterY, -78]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[180, 82]} />
        <meshStandardMaterial color="#1f5e75" roughness={0.22} metalness={0.4} />
      </mesh>

      {/* Winding gravel/dirt road */}
      {ROAD_SEGMENTS.map((seg, i) => (
        <mesh
          key={i}
          position={[seg.x, 0.02, seg.z]}
          rotation={[-Math.PI / 2, 0, seg.rotY]}
        >
          <planeGeometry args={[seg.width, seg.length]} />
          <meshStandardMaterial color="#8c7356" roughness={0.98} />
        </mesh>
      ))}

      {/* 1. Forest Drop Zone clearing pad */}
      <mesh
        position={[dropZone.x, 0.03, dropZone.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[dropZone.radius, 24]} />
        <meshStandardMaterial color="#9c8669" roughness={0.98} />
      </mesh>

      {/* 2. Boat Yard parking pad + rustic wooden booth + planning desk trigger */}
      <mesh
        position={[boatYard.parkingPos.x, 0.03, boatYard.parkingPos.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[9.5, 8.5]} />
        <meshStandardMaterial color="#947e62" roughness={0.98} />
      </mesh>
      <group position={boatYard.cabinPos}>
        {/* Rustic cabin body */}
        <mesh position={[0, 1.6, 0]}>
          <boxGeometry args={[5.4, 3.2, 5.2]} />
          <meshStandardMaterial color="#6b4423" roughness={0.85} />
        </mesh>
        {/* Pitched roof */}
        <mesh position={[0, 3.7, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[4.4, 1.6, 4]} />
          <meshStandardMaterial color="#3b2618" roughness={0.85} flatShading />
        </mesh>
        {/* Front glowing window */}
        <mesh position={[-2.73, 1.5, 0]}>
          <boxGeometry args={[0.08, 1.2, 2.0]} />
          <meshStandardMaterial
            color="#fde68a"
            emissive="#f59e0b"
            emissiveIntensity={0.65}
          />
        </mesh>
        {/* BOAT YARD sign */}
        <mesh position={[-2.8, 2.8, 0]} rotation={[0, -Math.PI / 2, 0]}>
          <boxGeometry args={[3.4, 0.65, 0.12]} />
          <meshStandardMaterial color="#2b1b12" roughness={0.6} />
        </mesh>
        <Text
          position={[-2.89, 2.8, 0]}
          rotation={[0, -Math.PI / 2, 0]}
          fontSize={0.34}
          fontWeight={700}
          color="#fcd34d"
          anchorX="center"
          anchorY="middle"
        >
          BOAT YARD
        </Text>
      </group>
      {/* Interactive planning desk + glowing ring */}
      <group position={[boatYard.deskPos.x, 0, boatYard.deskPos.z]}>
        <mesh position={[0, 0.55, 0]}>
          <boxGeometry args={[1.1, 1.1, 2.0]} />
          <meshStandardMaterial color="#8d5524" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.8, 2.0, 28]} />
          <meshBasicMaterial
            color="#fbbf24"
            transparent
            opacity={0.75}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* 3. River Launch Dock parking + wooden pier */}
      <mesh
        position={[riverDock.parkingPos.x, 0.03, riverDock.parkingPos.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[10.5, 9.0]} />
        <meshStandardMaterial color="#947e62" roughness={0.98} />
      </mesh>
      <group>
        <mesh position={[riverDock.pierX, riverDock.pierY, pierMidZ]}>
          <boxGeometry args={[riverDock.pierWidth, 0.24, pierLen]} />
          <meshStandardMaterial color="#7c5233" roughness={0.88} />
        </mesh>
        {/* Pier support pilings */}
        {([-40, -45, -50.5] as const).map((pz) =>
          ([-1.9, 1.9] as const).map((dx) => (
            <mesh key={`${pz}-${dx}`} position={[riverDock.pierX + dx, -0.35, pz]}>
              <cylinderGeometry args={[0.18, 0.2, 1.8, 8]} />
              <meshStandardMaterial color="#4a2e1b" roughness={0.95} />
            </mesh>
          ))
        )}
        {/* Dock lantern posts */}
        {([-1.9, 1.9] as const).map((dx) => (
          <group key={dx} position={[riverDock.pierX + dx, riverDock.pierY, riverDock.pierZEnd + 0.6]}>
            <mesh position={[0, 0.75, 0]}>
              <cylinderGeometry args={[0.07, 0.08, 1.5, 8]} />
              <meshStandardMaterial color="#3b2618" roughness={0.9} />
            </mesh>
            <mesh position={[0, 1.58, 0]}>
              <sphereGeometry args={[0.16, 10, 10]} />
              <meshStandardMaterial
                color="#ffe0a3"
                emissive={boatReadyAtDock ? "#4ade80" : "#ffb347"}
                emissiveIntensity={2.2}
              />
            </mesh>
          </group>
        ))}

        {/* Glowing beacon + actual custom boat moored at the dock once delivered! */}
        {boatReadyAtDock && (
          <>
            <LaunchBeacon />
            <group position={riverDock.mooredBoatPos}>
              <Float speed={1.8} rotationIntensity={0.05} floatIntensity={0.14}>
                <BlueprintBoat blueprint={boatBlueprint} />
              </Float>
            </group>
            <mesh
              position={[riverDock.boardPos.x, riverDock.pierY + 0.14, riverDock.boardPos.z]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <ringGeometry args={[1.4, 1.65, 28]} />
              <meshBasicMaterial
                color="#4ade80"
                transparent
                opacity={0.75}
                depthWrite={false}
              />
            </mesh>
          </>
        )}
      </group>

      {/* Directional wooden signposts */}
      {SIGNPOSTS.map((sp) => (
        <RoadSign key={sp.id} x={sp.x} z={sp.z} rotY={sp.rotY} label={sp.label} />
      ))}

      {/* Surrounding low-poly pine forest */}
      {FOREST_TREES.map((t) => (
        <ForestTree
          key={t.id}
          position={[t.x, 0, t.z]}
          scale={t.scale}
          rotY={t.rotY}
        />
      ))}
    </group>
  );
}
