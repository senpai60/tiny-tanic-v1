import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { BOAT_DIMS } from "../../../config/boatDimensions";
import {
  boatPhysics,
  getSteerInput,
  getThrottleInput,
  playerState,
} from "../../../store/boatInput";
import { useBoatStore } from "../../../store/useBoatStore";

const WALK_SPEED = 2.6;
const PLAYER_R = BOAT_DIMS.player.radius;

interface Box2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function resolveCircleAABB(
  pos: { x: number; z: number },
  radius: number,
  box: Box2D
): void {
  const closestX = Math.max(box.minX, Math.min(box.maxX, pos.x));
  const closestZ = Math.max(box.minZ, Math.min(box.maxZ, pos.z));
  const dx = pos.x - closestX;
  const dz = pos.z - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) return;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    pos.x += (dx / dist) * push;
    pos.z += (dz / dist) * push;
    return;
  }

  // Fallback if center is strictly inside the box: push to nearest edge
  const dLeft = Math.abs(pos.x - box.minX);
  const dRight = Math.abs(box.maxX - pos.x);
  const dFront = Math.abs(pos.z - box.minZ);
  const dBack = Math.abs(box.maxZ - pos.z);
  const m = Math.min(dLeft, dRight, dFront, dBack);
  if (m === dLeft) pos.x = box.minX - radius;
  else if (m === dRight) pos.x = box.maxX + radius;
  else if (m === dFront) pos.z = box.minZ - radius;
  else pos.z = box.maxZ + radius;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

// Precomputed collision boxes derived from BOAT_DIMS
const CABIN_LEFT_WALL: Box2D = {
  minX: -BOAT_DIMS.cabin.width / 2,
  maxX: -BOAT_DIMS.cabin.innerHalfX,
  minZ: BOAT_DIMS.cabin.frontZ,
  maxZ: BOAT_DIMS.cabin.backZ,
};
const CABIN_RIGHT_WALL: Box2D = {
  minX: BOAT_DIMS.cabin.innerHalfX,
  maxX: BOAT_DIMS.cabin.width / 2,
  minZ: BOAT_DIMS.cabin.frontZ,
  maxZ: BOAT_DIMS.cabin.backZ,
};
const CABIN_FRONT_WALL: Box2D = {
  minX: -BOAT_DIMS.cabin.width / 2,
  maxX: BOAT_DIMS.cabin.width / 2,
  minZ: BOAT_DIMS.cabin.frontZ,
  maxZ: BOAT_DIMS.cabin.innerFrontZ,
};
const BED_BOX: Box2D = {
  minX: BOAT_DIMS.bed.centerX - BOAT_DIMS.bed.width / 2,
  maxX: BOAT_DIMS.bed.centerX + BOAT_DIMS.bed.width / 2,
  minZ: BOAT_DIMS.bed.centerZ - BOAT_DIMS.bed.length / 2,
  maxZ: BOAT_DIMS.bed.centerZ + BOAT_DIMS.bed.length / 2,
};
const COUNTER_BOX: Box2D = {
  minX: BOAT_DIMS.counter.centerX - BOAT_DIMS.counter.width / 2,
  maxX: BOAT_DIMS.counter.centerX + BOAT_DIMS.counter.width / 2,
  minZ: BOAT_DIMS.counter.centerZ - BOAT_DIMS.counter.length / 2,
  maxZ: BOAT_DIMS.counter.centerZ + BOAT_DIMS.counter.length / 2,
};
const MOTOR_CLAMP_BOX: Box2D = {
  minX: -0.14,
  maxX: 0.14,
  minZ: BOAT_DIMS.helm.motorPos[2] - 0.16,
  maxZ: BOAT_DIMS.helm.motorPos[2] + 0.06,
};

/**
 * Cute stylized low-poly character (~1.50m tall) living inside <Boat/>'s local space.
 * Floor is always flat at y = BOAT_DIMS.deck.topY (0.45), regardless of boat bob/yaw.
 */
export default function Character() {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const walkPhaseRef = useRef(0);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useBoatStore.getState();
    const isDriving = store.playerMode === "DRIVING";

    if (isDriving) {
      // Smoothly seat/stand character at the helm behind the trolling motor tiller
      playerState.x = damp(playerState.x, BOAT_DIMS.helm.standPos.x, 8, dt);
      playerState.z = damp(playerState.z, BOAT_DIMS.helm.standPos.z, 8, dt);
      playerState.yaw = dampAngle(playerState.yaw, 0, 8, dt);
      playerState.isMoving = false;
    } else {
      // ROAMING: WASD / Arrows move the character across the boat's local deck floor
      const inputX = getSteerInput();
      const inputZ = -getThrottleInput(); // Forward (W/Up) -> -Z (toward cabin/bow)

      let moveX = inputX;
      let moveZ = inputZ;
      const mag = Math.hypot(moveX, moveZ);
      if (mag > 0) {
        moveX /= mag;
        moveZ /= mag;
        playerState.x += moveX * WALK_SPEED * dt;
        playerState.z += moveZ * WALK_SPEED * dt;
        const targetYaw = Math.atan2(-moveX, -moveZ);
        playerState.yaw = dampAngle(playerState.yaw, targetYaw, 10, dt);
        playerState.isMoving = true;
      } else {
        playerState.isMoving = false;
      }

      // Clamp strictly within the walkable deck bounds
      const maxX = BOAT_DIMS.deck.width / 2 - PLAYER_R;
      const maxZ = BOAT_DIMS.deck.length / 2 - PLAYER_R;
      playerState.x = Math.max(-maxX, Math.min(maxX, playerState.x));
      playerState.z = Math.max(-maxZ, Math.min(maxZ, playerState.z));

      // Resolve collisions with cabin walls, bed, kitchen counter & motor mount
      if (store.parts.cabin) {
        resolveCircleAABB(playerState, PLAYER_R, CABIN_LEFT_WALL);
        resolveCircleAABB(playerState, PLAYER_R, CABIN_RIGHT_WALL);
        resolveCircleAABB(playerState, PLAYER_R, CABIN_FRONT_WALL);
        if (store.props.bed) {
          resolveCircleAABB(playerState, PLAYER_R, BED_BOX);
        }
        resolveCircleAABB(playerState, PLAYER_R, COUNTER_BOX);
      }
      resolveCircleAABB(playerState, PLAYER_R, MOTOR_CLAMP_BOX);

      // Re-clamp outer edges after collision push-out
      playerState.x = Math.max(-maxX, Math.min(maxX, playerState.x));
      playerState.z = Math.max(-maxZ, Math.min(maxZ, playerState.z));
    }

    // Proximity check to rear trolling motor helm (update store ONLY on change)
    const helmDx = playerState.x - BOAT_DIMS.helm.motorPos[0];
    const helmDz = playerState.z - BOAT_DIMS.helm.motorPos[2];
    const nextNearHelm =
      Math.hypot(helmDx, helmDz) <= BOAT_DIMS.helm.interactRadius;
    playerState.nearHelm = nextNearHelm;
    if (nextNearHelm !== store.nearHelm) {
      store.setField("nearHelm", nextNearHelm);
    }

    // Apply transform to root group
    if (rootRef.current) {
      rootRef.current.position.set(
        playerState.x,
        BOAT_DIMS.deck.topY,
        playerState.z
      );
      rootRef.current.rotation.y = playerState.yaw;
    }

    // Idle breathing / walk bounce / steering hand pose
    const t = state.clock.elapsedTime;
    if (playerState.isMoving) {
      walkPhaseRef.current += dt * 11;
    }
    const swing = playerState.isMoving ? Math.sin(walkPhaseRef.current) * 0.55 : 0;
    const bounce = playerState.isMoving
      ? Math.abs(Math.sin(walkPhaseRef.current)) * 0.045
      : Math.sin(t * 2.2) * 0.015;

    if (bodyRef.current) {
      bodyRef.current.position.y = bounce;
      bodyRef.current.rotation.x = playerState.isMoving ? 0.08 : 0;
      bodyRef.current.rotation.z = isDriving
        ? boatPhysics.rudderAngle * 0.14
        : 0;
    }
    if (leftLegRef.current && rightLegRef.current) {
      leftLegRef.current.rotation.x = damp(leftLegRef.current.rotation.x, swing, 12, dt);
      rightLegRef.current.rotation.x = damp(rightLegRef.current.rotation.x, -swing, 12, dt);
    }
    if (leftArmRef.current && rightArmRef.current) {
      const targetLeftArm = isDriving ? 0.08 : -swing * 0.85;
      const targetRightArm = isDriving ? 0.65 : swing * 0.85;
      leftArmRef.current.rotation.x = damp(leftArmRef.current.rotation.x, targetLeftArm, 10, dt);
      rightArmRef.current.rotation.x = damp(rightArmRef.current.rotation.x, targetRightArm, 10, dt);
    }
  });

  return (
    <group
      ref={rootRef}
      position={[
        BOAT_DIMS.player.spawnPos.x,
        BOAT_DIMS.deck.topY,
        BOAT_DIMS.player.spawnPos.z,
      ]}
    >
      <group ref={bodyRef}>
        {/* Left leg (pivot at hip y = 0.44) */}
        <group ref={leftLegRef} position={[-0.1, 0.44, 0]}>
          <mesh position={[0, -0.19, 0]}>
            <cylinderGeometry args={[0.068, 0.058, 0.36, 10]} />
            <meshStandardMaterial color="#334155" roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.39, -0.04]}>
            <boxGeometry args={[0.11, 0.08, 0.18]} />
            <meshStandardMaterial color="#4a3222" roughness={0.85} />
          </mesh>
        </group>

        {/* Right leg */}
        <group ref={rightLegRef} position={[0.1, 0.44, 0]}>
          <mesh position={[0, -0.19, 0]}>
            <cylinderGeometry args={[0.068, 0.058, 0.36, 10]} />
            <meshStandardMaterial color="#334155" roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.39, -0.04]}>
            <boxGeometry args={[0.11, 0.08, 0.18]} />
            <meshStandardMaterial color="#4a3222" roughness={0.85} />
          </mesh>
        </group>

        {/* Cozy capsule torso (sweater) */}
        <mesh position={[0, 0.72, 0]}>
          <capsuleGeometry args={[0.2, 0.32, 6, 14]} />
          <meshStandardMaterial color="#2a9d8f" roughness={0.85} />
        </mesh>

        {/* Warm scarf collar accent */}
        <mesh position={[0, 0.99, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.145, 0.042, 8, 16]} />
          <meshStandardMaterial color="#e76f51" roughness={0.9} />
        </mesh>

        {/* Left arm (pivot at shoulder y = 0.90) */}
        <group ref={leftArmRef} position={[-0.25, 0.9, 0]}>
          <mesh position={[0, -0.17, 0]}>
            <capsuleGeometry args={[0.06, 0.24, 4, 8]} />
            <meshStandardMaterial color="#2a9d8f" roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.33, 0]}>
            <sphereGeometry args={[0.058, 10, 10]} />
            <meshStandardMaterial color="#f5cba7" roughness={0.8} />
          </mesh>
        </group>

        {/* Right arm (reaches forward to tiller while driving) */}
        <group ref={rightArmRef} position={[0.25, 0.9, 0]}>
          <mesh position={[0, -0.17, 0]}>
            <capsuleGeometry args={[0.06, 0.24, 4, 8]} />
            <meshStandardMaterial color="#2a9d8f" roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.33, 0]}>
            <sphereGeometry args={[0.058, 10, 10]} />
            <meshStandardMaterial color="#f5cba7" roughness={0.8} />
          </mesh>
        </group>

        {/* Sphere head (~top of beanie reaches y ≈ 1.52m) */}
        <group position={[0, 1.24, 0]}>
          <mesh>
            <sphereGeometry args={[0.22, 16, 14]} />
            <meshStandardMaterial color="#f5cba7" roughness={0.8} />
          </mesh>

          {/* Simple cute eyes on the front (-Z) face */}
          <mesh position={[-0.075, 0.02, -0.195]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshStandardMaterial color="#1e293b" roughness={0.3} />
          </mesh>
          <mesh position={[0.075, 0.02, -0.195]}>
            <sphereGeometry args={[0.026, 8, 8]} />
            <meshStandardMaterial color="#1e293b" roughness={0.3} />
          </mesh>

          {/* Cozy knitted beanie hat */}
          <mesh position={[0, 0.07, 0.015]} rotation={[-0.12, 0, 0]}>
            <sphereGeometry args={[0.225, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.54]} />
            <meshStandardMaterial color="#b83227" roughness={0.95} />
          </mesh>
          {/* Beanie cuff brim */}
          <mesh position={[0, 0.06, 0.01]} rotation={[Math.PI / 2 - 0.12, 0, 0]}>
            <torusGeometry args={[0.215, 0.032, 8, 18]} />
            <meshStandardMaterial color="#d14236" roughness={0.95} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
