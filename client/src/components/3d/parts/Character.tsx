import { useRef } from "react";
import type { RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import {
  findClimbableTiles,
  findHelmTile,
  FLOOR_Y,
  floorTopY,
  getPropCollisionBoxes,
  getSafeFloorSpawn,
  getWallCollisionBoxes,
  gridToLocalX,
  gridToLocalZ,
  isPointOnFloor,
  parseTileKey,
  TILE_SIZE,
} from "../../../config/boatBlueprint";
import type { BoatBlueprint, Box2D, PropType } from "../../../config/boatBlueprint";
import { emitPlayerMove } from "../../../network/socketClient";
import {
  boatPhysics,
  getSteerInput,
  getThrottleInput,
  playerState,
} from "../../../store/boatInput";
import { chatBubblesRef } from "../../../store/multiplayerState";
import { useBoatStore } from "../../../store/useBoatStore";
import { useMultiplayerStore } from "../../../store/useMultiplayerStore";
import { damp, dampAngle } from "../../../utils/math";

const WALK_SPEED = 2.6;
const PLAYER_R = 0.22;
const MOVE_SEND_INTERVAL_MS = 50; // ~20Hz outgoing sync
const HELM_INTERACT_RADIUS = 1.65;
const LADDER_INTERACT_RADIUS = 1.25;
const STOVE_INTERACT_RADIUS = 1.65;
const BED_INTERACT_RADIUS = 1.55;

function findNearestPropTile(
  bp: BoatBlueprint,
  prop: PropType,
  floorLevel: number,
  px: number,
  pz: number
): { x: number; z: number; dist: number } | null {
  let best: { x: number; z: number; dist: number } | null = null;
  for (const [key, tile] of Object.entries(bp.tiles)) {
    if (tile.prop !== prop) continue;
    const c = parseTileKey(key);
    if (!c || c.y !== floorLevel) continue;
    const lx = gridToLocalX(c.x);
    const lz = gridToLocalZ(c.z);
    const dist = Math.hypot(px - lx, pz - lz);
    if (!best || dist < best.dist) {
      best = { x: lx, z: lz, dist };
    }
  }
  return best;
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

export interface StylizedCharacterMeshProps {
  color: string;
  bodyRef: RefObject<THREE.Group | null>;
  leftLegRef: RefObject<THREE.Group | null>;
  rightLegRef: RefObject<THREE.Group | null>;
  leftArmRef: RefObject<THREE.Group | null>;
  rightArmRef: RefObject<THREE.Group | null>;
  holdingCoffee?: boolean;
}

/**
 * Shared cute low-poly stylized character mesh (~1.52m tall), reused for both
 * the local player and remote co-op players.
 */
export function StylizedCharacterMesh({
  color,
  bodyRef,
  leftLegRef,
  rightLegRef,
  leftArmRef,
  rightArmRef,
  holdingCoffee = false,
}: StylizedCharacterMeshProps) {
  return (
    <group ref={bodyRef}>
      {/* Left leg */}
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

      {/* Cozy capsule torso */}
      <mesh position={[0, 0.72, 0]}>
        <capsuleGeometry args={[0.2, 0.32, 6, 14]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>

      {/* Cute anime explorer backpack prop */}
      <group position={[0, 0.76, 0.2]}>
        <mesh>
          <boxGeometry args={[0.26, 0.3, 0.14]} />
          <meshStandardMaterial color="#f5d0a9" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.08, 0.075]}>
          <boxGeometry args={[0.22, 0.08, 0.03]} />
          <meshStandardMaterial color="#e76f51" roughness={0.8} />
        </mesh>
      </group>

      {/* Warm scarf collar accent */}
      <mesh position={[0, 0.99, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.145, 0.042, 8, 16]} />
        <meshStandardMaterial color="#e76f51" roughness={0.9} />
      </mesh>

      {/* Left arm */}
      <group ref={leftArmRef} position={[-0.25, 0.9, 0]}>
        <mesh position={[0, -0.17, 0]}>
          <capsuleGeometry args={[0.06, 0.24, 4, 8]} />
          <meshStandardMaterial color={color} roughness={0.85} />
        </mesh>
        <mesh position={[0, -0.33, 0]}>
          <sphereGeometry args={[0.058, 10, 10]} />
          <meshStandardMaterial color="#f5cba7" roughness={0.8} />
        </mesh>
      </group>

      {/* Right arm */}
      <group ref={rightArmRef} position={[0.25, 0.9, 0]}>
        <mesh position={[0, -0.17, 0]}>
          <capsuleGeometry args={[0.06, 0.24, 4, 8]} />
          <meshStandardMaterial color={color} roughness={0.85} />
        </mesh>
        <mesh position={[0, -0.33, 0]}>
          <sphereGeometry args={[0.058, 10, 10]} />
          <meshStandardMaterial color="#f5cba7" roughness={0.8} />
        </mesh>
        {holdingCoffee && (
          <group position={[0, -0.31, -0.09]}>
            {/* Cozy takeaway coffee cup with cardboard sleeve & white lid */}
            <mesh>
              <cylinderGeometry args={[0.052, 0.04, 0.14, 10]} />
              <meshStandardMaterial color="#fef3c7" roughness={0.7} />
            </mesh>
            <mesh position={[0, -0.01, 0]}>
              <cylinderGeometry args={[0.051, 0.045, 0.06, 10]} />
              <meshStandardMaterial color="#92400e" roughness={0.9} />
            </mesh>
            <mesh position={[0, 0.075, 0]}>
              <cylinderGeometry args={[0.056, 0.056, 0.025, 10]} />
              <meshStandardMaterial color="#ffffff" roughness={0.4} />
            </mesh>
          </group>
        )}
      </group>

      {/* Sphere head */}
      <group position={[0, 1.24, 0]}>
        <mesh>
          <sphereGeometry args={[0.22, 16, 14]} />
          <meshStandardMaterial color="#f5cba7" roughness={0.8} />
        </mesh>
        <mesh position={[-0.075, 0.02, -0.195]}>
          <sphereGeometry args={[0.026, 8, 8]} />
          <meshStandardMaterial color="#1e293b" roughness={0.3} />
        </mesh>
        <mesh position={[0.075, 0.02, -0.195]}>
          <sphereGeometry args={[0.026, 8, 8]} />
          <meshStandardMaterial color="#1e293b" roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.07, 0.015]} rotation={[-0.12, 0, 0]}>
          <sphereGeometry args={[0.225, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.54]} />
          <meshStandardMaterial color={color} roughness={0.95} />
        </mesh>
        <mesh position={[0, 0.06, 0.01]} rotation={[Math.PI / 2 - 0.12, 0, 0]}>
          <torusGeometry args={[0.215, 0.032, 8, 18]} />
          <meshStandardMaterial color="#1e293b" roughness={0.95} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Local player character inside <Boat/>'s local space.
 * Dynamically derives walkable floors, walls, props, helm & ladder zones
 * from boatBlueprint so any custom single or double-decker layout works seamlessly.
 */
export default function Character() {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const emoteRef = useRef<HTMLDivElement>(null);
  const walkPhaseRef = useRef(0);
  const lastEmitRef = useRef(0);
  const lastSentRef = useRef({ x: NaN, y: NaN, z: NaN, floor: -1, yaw: NaN, mode: "" });
  const camDirRef = useRef(new THREE.Vector3());
  const { camera } = useThree();

  const selfColor = useMultiplayerStore((state) =>
    state.selfId && state.players[state.selfId]
      ? state.players[state.selfId].color
      : "#2a9d8f"
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useBoatStore.getState();
    const mp = useMultiplayerStore.getState();
    const bp = store.boatBlueprint;
    const isBuilder = store.gamePhase === "BOAT_BUILDER";
    const isDriving = !isBuilder && store.playerMode === "DRIVING";
    const isChilling = !isBuilder && store.playerMode === "CHILLING";
    const helm = findHelmTile(bp);
    const climbables = findClimbableTiles(bp);
    const nearestBed = findNearestPropTile(bp, "bed", playerState.floorLevel, playerState.x, playerState.z);
    const nearestStove = findNearestPropTile(bp, "stove", playerState.floorLevel, playerState.x, playerState.z);

    // Sync local player's floor level smoothly (Floor 0 <-> 1 <-> 2; +0.25 seated on bed)
    const targetY = floorTopY(playerState.floorLevel) + (isChilling ? 0.25 : 0);
    playerState.y = damp(playerState.y, targetY, 9, dt);

    if (isDriving && helm) {
      playerState.floorLevel = (helm.coord.y === 2 ? 2 : helm.coord.y === 1 ? 1 : 0) as 0 | 1 | 2;
      playerState.x = damp(playerState.x, helm.localX, 8, dt);
      playerState.z = damp(playerState.z, helm.localZ - 0.14, 8, dt);
      playerState.yaw = dampAngle(playerState.yaw, 0, 8, dt);
      playerState.isMoving = false;
    } else if (isChilling && nearestBed) {
      playerState.x = damp(playerState.x, nearestBed.x, 8, dt);
      playerState.z = damp(playerState.z, nearestBed.z + 0.08, 8, dt);
      playerState.yaw = dampAngle(playerState.yaw, Math.PI, 8, dt);
      playerState.isMoving = false;
    } else if (!isBuilder) {
      // Camera-relative walking converted into boat-local space so W/A/S/D always match
      // the screen even after turning the boat or orbiting the camera!
      const inputRight = getSteerInput();
      const inputForward = getThrottleInput();
      let moveX = 0;
      let moveZ = 0;

      if (inputRight !== 0 || inputForward !== 0) {
        camera.getWorldDirection(camDirRef.current);
        let fwdX = camDirRef.current.x;
        let fwdZ = camDirRef.current.z;
        const fwdLen = Math.hypot(fwdX, fwdZ);
        if (fwdLen > 1e-4) {
          fwdX /= fwdLen;
          fwdZ /= fwdLen;
        } else {
          fwdX = 0;
          fwdZ = -1;
        }
        const rightX = -fwdZ;
        const rightZ = fwdX;

        const worldX = fwdX * inputForward + rightX * inputRight;
        const worldZ = fwdZ * inputForward + rightZ * inputRight;

        // Rotate world movement direction by -boatPhysics.yaw into boat-local X/Z
        const cosY = Math.cos(boatPhysics.yaw);
        const sinY = Math.sin(boatPhysics.yaw);
        moveX = worldX * cosY - worldZ * sinY;
        moveZ = worldX * sinY + worldZ * cosY;
      }

      // Ensure player is on a valid deck tile if a preset swapped underneath them
      if (!isPointOnFloor(bp, playerState.floorLevel, playerState.x, playerState.z, 0.05)) {
        const safe = getSafeFloorSpawn(bp, playerState.floorLevel);
        playerState.x = safe.x;
        playerState.z = safe.z;
      }

      const mag = Math.hypot(moveX, moveZ);
      if (mag > 0) {
        moveX /= mag;
        moveZ /= mag;

        // Slide smoothly along custom floor shapes (check X and Z independently)
        const nextX = playerState.x + moveX * WALK_SPEED * dt;
        const nextZ = playerState.z + moveZ * WALK_SPEED * dt;
        if (isPointOnFloor(bp, playerState.floorLevel, nextX, playerState.z)) {
          playerState.x = nextX;
        }
        if (isPointOnFloor(bp, playerState.floorLevel, playerState.x, nextZ)) {
          playerState.z = nextZ;
        }

        const targetYaw = Math.atan2(-moveX, -moveZ);
        playerState.yaw = dampAngle(playerState.yaw, targetYaw, 10, dt);
        playerState.isMoving = true;
      } else {
        playerState.isMoving = false;
      }

      // Resolve collisions with walls & solid furniture on current floor
      const wallBoxes = getWallCollisionBoxes(bp, playerState.floorLevel);
      for (const box of wallBoxes) {
        resolveCircleAABB(playerState, PLAYER_R, box);
      }
      const propBoxes = getPropCollisionBoxes(bp, playerState.floorLevel);
      for (const box of propBoxes) {
        resolveCircleAABB(playerState, PLAYER_R, box);
      }
    } else {
      playerState.isMoving = false;
    }

    // Proximity checks (measure against BOTH helm tile center and motor edge; update Zustand on change)
    const nextNearHelm =
      !isBuilder &&
      helm !== null &&
      helm.coord.y === playerState.floorLevel &&
      Math.min(
        Math.hypot(playerState.x - helm.localX, playerState.z - helm.localZ),
        Math.hypot(
          playerState.x - helm.localX,
          playerState.z - (helm.localZ + TILE_SIZE / 2)
        )
      ) <= HELM_INTERACT_RADIUS;

    const nextNearLadder =
      !isBuilder &&
      !isDriving &&
      !isChilling &&
      climbables.some(
        (c) =>
          (c.coord.y === playerState.floorLevel ||
            c.coord.y === playerState.floorLevel - 1) &&
          Math.hypot(playerState.x - c.localX, playerState.z - c.localZ) <=
            LADDER_INTERACT_RADIUS
      );

    const nextNearStove =
      !isBuilder &&
      !isDriving &&
      !isChilling &&
      nearestStove !== null &&
      nearestStove.dist <= STOVE_INTERACT_RADIUS;

    const nextNearBed =
      !isBuilder &&
      !isDriving &&
      !isChilling &&
      nearestBed !== null &&
      nearestBed.dist <= BED_INTERACT_RADIUS;

    playerState.nearHelm = nextNearHelm;
    playerState.nearLadder = nextNearLadder;

    if (nextNearHelm !== store.nearHelm) {
      store.setField("nearHelm", nextNearHelm);
    }
    if (nextNearLadder !== store.nearLadder) {
      store.setField("nearLadder", nextNearLadder);
    }
    if (nextNearStove !== store.nearStove) {
      store.setField("nearStove", nextNearStove);
    }
    if (nextNearBed !== store.nearBed) {
      store.setField("nearBed", nextNearBed);
    }
    if (playerState.floorLevel !== store.playerFloor) {
      store.setField("playerFloor", playerState.floorLevel);
    }

    // Throttled ~20Hz outgoing player:move sync (includes localY + floorLevel)
    if (mp.status === "connected" && mp.roomId) {
      const now = performance.now();
      const prev = lastSentRef.current;
      const changed =
        Math.abs(playerState.x - prev.x) > 0.004 ||
        Math.abs(playerState.y - prev.y) > 0.01 ||
        Math.abs(playerState.z - prev.z) > 0.004 ||
        playerState.floorLevel !== prev.floor ||
        Math.abs(playerState.yaw - prev.yaw) > 0.01 ||
        store.playerMode !== prev.mode;
      if (
        (changed && now - lastEmitRef.current >= MOVE_SEND_INTERVAL_MS) ||
        now - lastEmitRef.current >= 1000
      ) {
        lastEmitRef.current = now;
        prev.x = playerState.x;
        prev.y = playerState.y;
        prev.z = playerState.z;
        prev.floor = playerState.floorLevel;
        prev.yaw = playerState.yaw;
        prev.mode = store.playerMode;
        emitPlayerMove({
          localX: playerState.x,
          localY: playerState.y,
          localZ: playerState.z,
          floorLevel: playerState.floorLevel,
          rotY: playerState.yaw,
          state: store.playerMode,
        });
      }
    }

    // 5-second local speech bubble via DOM ref
    if (bubbleRef.current && mp.selfId) {
      const bubble = chatBubblesRef.get(mp.selfId);
      if (bubble && performance.now() < bubble.expiresAt) {
        bubbleRef.current.style.display = "block";
        bubbleRef.current.textContent = bubble.text;
      } else {
        bubbleRef.current.style.display = "none";
      }
    }

    // 2.5-second floating chicken emote burst on eating
    if (emoteRef.current) {
      const elapsed = Date.now() - store.emoteBurstAt;
      if (store.emoteBurstAt > 0 && elapsed < 2500) {
        const p = elapsed / 2500;
        emoteRef.current.style.display = "block";
        emoteRef.current.style.opacity = String(1 - p * p);
        emoteRef.current.style.transform = `translateY(${-p * 38}px) scale(${1 + Math.sin(p * Math.PI) * 0.35})`;
      } else {
        emoteRef.current.style.display = "none";
      }
    }

    if (rootRef.current) {
      rootRef.current.position.set(playerState.x, playerState.y, playerState.z);
      rootRef.current.rotation.y = playerState.yaw;
    }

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
      bodyRef.current.rotation.x = playerState.isMoving ? 0.08 : isChilling ? -0.1 : 0;
      bodyRef.current.rotation.z = isDriving ? boatPhysics.rudderAngle * 0.14 : 0;
    }
    if (leftLegRef.current && rightLegRef.current) {
      const targetLeg = isChilling ? Math.PI / 2.2 : swing;
      const targetLegR = isChilling ? Math.PI / 2.2 : -swing;
      leftLegRef.current.rotation.x = damp(leftLegRef.current.rotation.x, targetLeg, 12, dt);
      rightLegRef.current.rotation.x = damp(rightLegRef.current.rotation.x, targetLegR, 12, dt);
    }
    if (leftArmRef.current && rightArmRef.current) {
      const targetLeftArm = isDriving ? 0.08 : isChilling ? 0.25 : -swing * 0.85;
      const targetRightArm = isDriving ? 0.65 : isChilling ? 0.25 : swing * 0.85;
      leftArmRef.current.rotation.x = damp(leftArmRef.current.rotation.x, targetLeftArm, 10, dt);
      rightArmRef.current.rotation.x = damp(rightArmRef.current.rotation.x, targetRightArm, 10, dt);
    }
  });

  return (
    <group ref={rootRef} position={[0, FLOOR_Y[0], 1.4]}>
      <StylizedCharacterMesh
        color={selfColor}
        bodyRef={bodyRef}
        leftLegRef={leftLegRef}
        rightLegRef={rightLegRef}
        leftArmRef={leftArmRef}
        rightArmRef={rightArmRef}
      />
      <Html
        position={[0, 1.92, 0]}
        center
        style={{
          pointerEvents: "none",
          userSelect: "none",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 4,
        }}
      >
        <div
          ref={emoteRef}
          style={{
            display: "none",
            fontSize: 24,
            filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.45))",
            whiteSpace: "nowrap",
          }}
        >
          🍗✨
        </div>
        <div
          ref={bubbleRef}
          style={{
            display: "none",
            maxWidth: 180,
            padding: "6px 10px",
            borderRadius: 12,
            background: "rgba(255, 255, 255, 0.94)",
            color: "#0f172a",
            fontSize: 12,
            fontWeight: 500,
            lineHeight: 1.3,
            boxShadow: "0 6px 18px rgba(0, 0, 0, 0.25)",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            textAlign: "center",
          }}
        />
      </Html>
    </group>
  );
}
