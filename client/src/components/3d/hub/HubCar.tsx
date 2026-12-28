import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { BOAT_YARD_CABIN_BOX, FOREST_BOUNDS } from "../../../config/forestConfig";
import { emitCarTransform } from "../../../network/socketClient";
import { getSteerInput, getThrottleInput } from "../../../store/boatInput";
import { carPhysics, remoteCarRef } from "../../../store/hubState";
import { useBoatStore } from "../../../store/useBoatStore";
import { useMultiplayerStore } from "../../../store/useMultiplayerStore";
import { damp, dampAngle } from "../../../utils/math";
import { StylizedCharacterMesh } from "../parts/Character";

const MAX_CAR_SPEED = 14.0;
const MAX_REVERSE_SPEED = -5.5;
const CAR_ACCEL = 11.0;
const CAR_DRAG = 2.8;
const CAR_TURN_RATE = 2.0;
const CAR_SEND_MS = 50; // ~20Hz

function SeatedAvatar({
  color,
  position,
}: {
  color: string;
  position: [number, number, number];
}) {
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);

  useFrame(() => {
    if (leftLegRef.current) leftLegRef.current.rotation.x = Math.PI / 2.2;
    if (rightLegRef.current) rightLegRef.current.rotation.x = Math.PI / 2.2;
    if (leftArmRef.current) leftArmRef.current.rotation.x = 0.7;
    if (rightArmRef.current) rightArmRef.current.rotation.x = 0.7;
  });

  return (
    <group position={position} scale={0.78}>
      <StylizedCharacterMesh
        color={color}
        bodyRef={bodyRef}
        leftLegRef={leftLegRef}
        rightLegRef={rightLegRef}
        leftArmRef={leftArmRef}
        rightArmRef={rightArmRef}
      />
    </group>
  );
}

/**
 * 2-seater open-top low-poly Jeep/Car for HUB_FOREST with arcade physics,
 * spinning wheels, front steering pivot, seated avatars, and 20Hz Socket.io sync.
 */
export default function HubCar() {
  const carRef = useRef<THREE.Group>(null);
  const flPivotRef = useRef<THREE.Group>(null);
  const frPivotRef = useRef<THREE.Group>(null);
  const wheelRefs = useRef<(THREE.Mesh | null)[]>([]);
  const lastEmitRef = useRef(0);

  const carState = useMultiplayerStore((state) => state.carState);
  const players = useMultiplayerStore((state) => state.players);
  const selfId = useMultiplayerStore((state) => state.selfId);
  const hubMode = useBoatStore((state) => state.hubMode);

  // Determine seated colors (supports offline solo testing too!)
  const driverColor = carState.driverId
    ? players[carState.driverId]?.color ?? "#2a9d8f"
    : hubMode === "CAR_DRIVER"
      ? (selfId && players[selfId]?.color) || "#2a9d8f"
      : null;

  const passengerColor = carState.passengerId
    ? players[carState.passengerId]?.color ?? "#e76f51"
    : hubMode === "CAR_PASSENGER"
      ? (selfId && players[selfId]?.color) || "#e76f51"
      : null;

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useBoatStore.getState();
    const mp = useMultiplayerStore.getState();

    const isLocalDriver = store.hubMode === "CAR_DRIVER";
    const remoteDriverActive =
      mp.status === "connected" &&
      mp.carState.driverId !== null &&
      mp.carState.driverId !== mp.selfId;

    if (isLocalDriver) {
      const steer = getSteerInput();
      const throttle = getThrottleInput();

      if (throttle !== 0) {
        carPhysics.speed += throttle * CAR_ACCEL * dt;
      } else {
        carPhysics.speed = damp(carPhysics.speed, 0, CAR_DRAG, dt);
        if (Math.abs(carPhysics.speed) < 0.05) carPhysics.speed = 0;
      }
      carPhysics.speed = Math.max(
        MAX_REVERSE_SPEED,
        Math.min(MAX_CAR_SPEED, carPhysics.speed)
      );

      // Steering only turns the car effectively while moving (reverses naturally in reverse)
      const speedFactor = Math.min(1, Math.abs(carPhysics.speed) / 3.0);
      const dirSign = carPhysics.speed >= -0.05 ? 1 : -1;
      carPhysics.rotY += -steer * CAR_TURN_RATE * speedFactor * dirSign * dt;

      carPhysics.steerAngle = damp(carPhysics.steerAngle, -steer * 0.45, 10, dt);

      const nextX = carPhysics.x - Math.sin(carPhysics.rotY) * carPhysics.speed * dt;
      const nextZ = carPhysics.z - Math.cos(carPhysics.rotY) * carPhysics.speed * dt;

      carPhysics.x = Math.max(FOREST_BOUNDS.minX + 2, Math.min(FOREST_BOUNDS.maxX - 2, nextX));
      carPhysics.z = Math.max(FOREST_BOUNDS.minZ + 2, Math.min(FOREST_BOUNDS.maxZ - 2, nextZ));

      // Keep car outside Boat Yard cabin footprint
      const pad = 1.6;
      if (
        carPhysics.x > BOAT_YARD_CABIN_BOX.minX - pad &&
        carPhysics.x < BOAT_YARD_CABIN_BOX.maxX + pad &&
        carPhysics.z > BOAT_YARD_CABIN_BOX.minZ - pad &&
        carPhysics.z < BOAT_YARD_CABIN_BOX.maxZ + pad
      ) {
        carPhysics.x = BOAT_YARD_CABIN_BOX.minX - pad;
        carPhysics.speed *= 0.2;
      }

      remoteCarRef.x = carPhysics.x;
      remoteCarRef.z = carPhysics.z;
      remoteCarRef.rotY = carPhysics.rotY;
      remoteCarRef.speed = carPhysics.speed;
      remoteCarRef.steerAngle = carPhysics.steerAngle;

      if (mp.status === "connected") {
        const now = performance.now();
        if (now - lastEmitRef.current >= CAR_SEND_MS) {
          lastEmitRef.current = now;
          emitCarTransform({
            x: carPhysics.x,
            z: carPhysics.z,
            rotY: carPhysics.rotY,
            speed: carPhysics.speed,
            steerAngle: carPhysics.steerAngle,
          });
        }
      }
    } else if (remoteDriverActive) {
      const a = 1 - Math.exp(-10 * dt);
      carPhysics.x += (remoteCarRef.x - carPhysics.x) * a;
      carPhysics.z += (remoteCarRef.z - carPhysics.z) * a;
      carPhysics.rotY = dampAngle(carPhysics.rotY, remoteCarRef.rotY, 10, dt);
      carPhysics.speed += (remoteCarRef.speed - carPhysics.speed) * a;
      carPhysics.steerAngle = damp(carPhysics.steerAngle, remoteCarRef.steerAngle, 10, dt);
    } else {
      carPhysics.speed = damp(carPhysics.speed, 0, CAR_DRAG * 1.4, dt);
      carPhysics.steerAngle = damp(carPhysics.steerAngle, 0, 8, dt);
    }

    // Visual wheel spin & front steering pivot
    carPhysics.wheelSpin -= carPhysics.speed * dt * 2.2;
    if (flPivotRef.current) flPivotRef.current.rotation.y = carPhysics.steerAngle;
    if (frPivotRef.current) frPivotRef.current.rotation.y = carPhysics.steerAngle;
    for (const w of wheelRefs.current) {
      if (w) w.rotation.x = carPhysics.wheelSpin;
    }

    if (carRef.current) {
      carRef.current.position.set(carPhysics.x, 0, carPhysics.z);
      carRef.current.rotation.y = carPhysics.rotY;
    }
  });

  const wheelPositions: Array<[number, number, number]> = [
    [-1.08, 0.42, -1.25], // FL
    [1.08, 0.42, -1.25], // FR
    [-1.08, 0.42, 1.25], // RL
    [1.08, 0.42, 1.25], // RR
  ];

  return (
    <group ref={carRef} position={[carPhysics.x, 0, carPhysics.z]}>
      {/* Main lower Jeep body */}
      <mesh position={[0, 0.68, 0]}>
        <boxGeometry args={[2.0, 0.56, 3.8]} />
        <meshStandardMaterial color="#d97706" roughness={0.55} />
      </mesh>
      {/* Hood */}
      <mesh position={[0, 1.0, -1.1]}>
        <boxGeometry args={[1.92, 0.28, 1.45]} />
        <meshStandardMaterial color="#b45309" roughness={0.55} />
      </mesh>
      {/* Rear bumper & headlights */}
      <mesh position={[0, 0.56, 1.98]}>
        <boxGeometry args={[2.1, 0.24, 0.2]} />
        <meshStandardMaterial color="#1f2937" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.56, -1.98]}>
        <boxGeometry args={[2.1, 0.24, 0.2]} />
        <meshStandardMaterial color="#1f2937" roughness={0.6} />
      </mesh>
      {([-0.68, 0.68] as const).map((hx) => (
        <mesh key={hx} position={[hx, 0.9, -1.92]}>
          <sphereGeometry args={[0.14, 10, 10]} />
          <meshStandardMaterial
            color="#fef9c3"
            emissive="#fde047"
            emissiveIntensity={1.6}
          />
        </mesh>
      ))}
      {/* Open-top windshield frame */}
      <mesh position={[0, 1.5, -0.45]}>
        <boxGeometry args={[1.92, 0.72, 0.08]} />
        <meshStandardMaterial
          color="#bae6fd"
          transparent
          opacity={0.35}
          depthWrite={false}
        />
      </mesh>
      {/* Rear roll bar */}
      <mesh position={[-0.86, 1.45, 0.95]}>
        <cylinderGeometry args={[0.05, 0.05, 1.0, 8]} />
        <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0.86, 1.45, 0.95]}>
        <cylinderGeometry args={[0.05, 0.05, 1.0, 8]} />
        <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, 1.95, 0.95]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.05, 0.05, 1.78, 8]} />
        <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* Two visible seats */}
      <mesh position={[-0.48, 0.96, 0.32]}>
        <boxGeometry args={[0.68, 0.16, 0.65]} />
        <meshStandardMaterial color="#374151" roughness={0.9} />
      </mesh>
      <mesh position={[0.48, 0.96, 0.32]}>
        <boxGeometry args={[0.68, 0.16, 0.65]} />
        <meshStandardMaterial color="#374151" roughness={0.9} />
      </mesh>

      {/* Seated Driver & Passenger avatars visibly riding inside the open-top car */}
      {driverColor && (
        <SeatedAvatar color={driverColor} position={[-0.48, 0.95, 0.3]} />
      )}
      {passengerColor && (
        <SeatedAvatar color={passengerColor} position={[0.48, 0.95, 0.3]} />
      )}

      {/* Wheels (front pair steer!) */}
      <group ref={flPivotRef} position={wheelPositions[0]}>
        <mesh
          ref={(el) => {
            wheelRefs.current[0] = el;
          }}
          rotation={[0, 0, Math.PI / 2]}
        >
          <cylinderGeometry args={[0.42, 0.42, 0.34, 16]} />
          <meshStandardMaterial color="#111827" roughness={0.92} />
        </mesh>
      </group>
      <group ref={frPivotRef} position={wheelPositions[1]}>
        <mesh
          ref={(el) => {
            wheelRefs.current[1] = el;
          }}
          rotation={[0, 0, Math.PI / 2]}
        >
          <cylinderGeometry args={[0.42, 0.42, 0.34, 16]} />
          <meshStandardMaterial color="#111827" roughness={0.92} />
        </mesh>
      </group>
      <mesh
        ref={(el) => {
          wheelRefs.current[2] = el;
        }}
        position={wheelPositions[2]}
        rotation={[0, 0, Math.PI / 2]}
      >
        <cylinderGeometry args={[0.42, 0.42, 0.34, 16]} />
        <meshStandardMaterial color="#111827" roughness={0.92} />
      </mesh>
      <mesh
        ref={(el) => {
          wheelRefs.current[3] = el;
        }}
        position={wheelPositions[3]}
        rotation={[0, 0, Math.PI / 2]}
      >
        <cylinderGeometry args={[0.42, 0.42, 0.34, 16]} />
        <meshStandardMaterial color="#111827" roughness={0.92} />
      </mesh>
    </group>
  );
}
