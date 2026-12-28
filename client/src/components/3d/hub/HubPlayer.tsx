import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import {
  BOAT_YARD_CABIN_BOX,
  clampToHubRoad,
  FOREST_BOUNDS,
  LANDMARKS,
} from "../../../config/forestConfig";
import { emitPlayerMove } from "../../../network/socketClient";
import {
  boatInput,
  getSteerInput,
  getThrottleInput,
  resetBoatInput,
} from "../../../store/boatInput";
import { executeHubInteract } from "../../../store/hubActions";
import { carPhysics, hubPlayerState } from "../../../store/hubState";
import {
  chatBubblesRef,
  remotePlayersRef,
} from "../../../store/multiplayerState";
import type { PlayerSnapshot } from "../../../store/multiplayerState";
import { useBoatStore } from "../../../store/useBoatStore";
import type { HubPrompt } from "../../../store/useBoatStore";
import { useMultiplayerStore } from "../../../store/useMultiplayerStore";
import { damp, dampAngle } from "../../../utils/math";
import { StylizedCharacterMesh } from "../parts/Character";

const WALK_SPEED = 5.4;
const CAR_INTERACT_RADIUS = 3.8;
const MOVE_SEND_MS = 50;

function RemoteHubAvatar({ player }: { player: PlayerSnapshot }) {
  const photoMode = useBoatStore((state) => state.photoMode);
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const curRef = useRef({ x: player.localX, z: player.localZ, yaw: player.rotY, phase: 0 });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const target = remotePlayersRef.get(player.id);
    const seated =
      target?.state === "CAR_DRIVER" || target?.state === "CAR_PASSENGER";

    if (rootRef.current) {
      rootRef.current.visible = !seated;
    }
    if (seated) return;

    let moving = false;
    if (target) {
      const a = 1 - Math.exp(-12 * dt);
      const nx = THREE.MathUtils.lerp(curRef.current.x, target.localX, a);
      const nz = THREE.MathUtils.lerp(curRef.current.z, target.localZ, a);
      moving = Math.hypot(nx - curRef.current.x, nz - curRef.current.z) > 0.005;
      curRef.current.x = nx;
      curRef.current.z = nz;
      curRef.current.yaw = dampAngle(curRef.current.yaw, target.rotY, 12, dt);
    }

    if (rootRef.current) {
      rootRef.current.position.set(curRef.current.x, 0, curRef.current.z);
      rootRef.current.rotation.y = curRef.current.yaw;
    }

    if (moving) curRef.current.phase += dt * 11;
    const swing = moving ? Math.sin(curRef.current.phase) * 0.55 : 0;
    const bounce = moving
      ? Math.abs(Math.sin(curRef.current.phase)) * 0.05
      : Math.sin(state.clock.elapsedTime * 2.2) * 0.015;
    if (bodyRef.current) bodyRef.current.position.y = bounce;
    if (leftLegRef.current && rightLegRef.current) {
      leftLegRef.current.rotation.x = damp(leftLegRef.current.rotation.x, swing, 12, dt);
      rightLegRef.current.rotation.x = damp(rightLegRef.current.rotation.x, -swing, 12, dt);
    }
    if (leftArmRef.current && rightArmRef.current) {
      leftArmRef.current.rotation.x = damp(leftArmRef.current.rotation.x, -swing * 0.85, 10, dt);
      rightArmRef.current.rotation.x = damp(rightArmRef.current.rotation.x, swing * 0.85, 10, dt);
    }

    if (bubbleRef.current) {
      const bubble = chatBubblesRef.get(player.id);
      if (bubble && performance.now() < bubble.expiresAt) {
        bubbleRef.current.style.display = "block";
        bubbleRef.current.textContent = bubble.text;
      } else {
        bubbleRef.current.style.display = "none";
      }
    }
  });

  return (
    <group ref={rootRef} position={[player.localX, 0, player.localZ]}>
      <StylizedCharacterMesh
        color={player.color}
        bodyRef={bodyRef}
        leftLegRef={leftLegRef}
        rightLegRef={rightLegRef}
        leftArmRef={leftArmRef}
        rightArmRef={rightArmRef}
      />
      {!photoMode && (
        <Html
          position={[0, 1.78, 0]}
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
            ref={bubbleRef}
            style={{
              display: "none",
              maxWidth: 180,
              padding: "5px 9px",
              borderRadius: 10,
              background: "rgba(255,255,255,0.94)",
              color: "#0f172a",
              fontSize: 11,
              textAlign: "center",
            }}
          />
          <div
            style={{
              padding: "2px 8px",
              borderRadius: 999,
              background: "rgba(15, 23, 42, 0.72)",
              border: `1px solid ${player.color}`,
              color: "#f8fafc",
              fontSize: 11,
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            {player.name}
          </div>
        </Html>
      )}
    </group>
  );
}

/**
 * Local & remote on-foot avatars + [F] interaction controller for HUB_FOREST.
 */
export default function HubPlayer() {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const walkPhaseRef = useRef(0);
  const lastEmitRef = useRef(0);
  const camTurnKeysRef = useRef({ left: false, right: false });
  const wasInCarRef = useRef(false);

  const players = useMultiplayerStore((state) => state.players);
  const selfId = useMultiplayerStore((state) => state.selfId);
  const selfColor =
    selfId && players[selfId] ? players[selfId].color : "#2a9d8f";

  const remotes = Object.values(players).filter((p) => p.id !== selfId);

  // Bind WASD / Arrows / [F] for HUB_FOREST phase
  useEffect(() => {
    const mapKey = (e: KeyboardEvent): keyof (typeof boatInput)["keyboard"] | null => {
      switch (e.code) {
        case "KeyA":
        case "ArrowLeft":
          return "left";
        case "KeyD":
        case "ArrowRight":
          return "right";
        case "KeyW":
        case "ArrowUp":
          return "forward";
        case "KeyS":
        case "ArrowDown":
          return "backward";
      }
      switch (e.key) {
        case "a":
        case "A":
          return "left";
        case "d":
        case "D":
          return "right";
        case "w":
        case "W":
          return "forward";
        case "s":
        case "S":
          return "backward";
        default:
          return null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable) ||
        (target instanceof HTMLInputElement &&
          target.type !== "range" &&
          target.type !== "checkbox" &&
          target.type !== "button");
      if (isTextInput) return;

      const store = useBoatStore.getState();
      if (store.gamePhase !== "HUB_FOREST") return;

      if (!e.repeat && (e.code === "KeyF" || e.key === "f" || e.key === "F")) {
        e.preventDefault();
        executeHubInteract();
        return;
      }

      if (e.code === "KeyQ" || e.key === "q" || e.key === "Q") {
        camTurnKeysRef.current.left = true;
        return;
      }
      if (e.code === "KeyE" || e.key === "e" || e.key === "E") {
        camTurnKeysRef.current.right = true;
        return;
      }

      const action = mapKey(e);
      if (!action) return;
      e.preventDefault();
      boatInput.keyboard[action] = true;
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "KeyQ" || e.key === "q" || e.key === "Q") {
        camTurnKeysRef.current.left = false;
        return;
      }
      if (e.code === "KeyE" || e.key === "e" || e.key === "E") {
        camTurnKeysRef.current.right = false;
        return;
      }
      const action = mapKey(e);
      if (!action) return;
      boatInput.keyboard[action] = false;
    };

    const handleBlur = () => {
      resetBoatInput();
      camTurnKeysRef.current.left = false;
      camTurnKeysRef.current.right = false;
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useBoatStore.getState();
    const mp = useMultiplayerStore.getState();
    const inCar = store.hubMode !== "ROAMING";
    if (wasInCarRef.current && !inCar) {
      // Align on-foot camera yaw with the car heading the instant you step out
      hubPlayerState.camYaw = carPhysics.rotY;
      hubPlayerState.rotY = carPhysics.rotY;
    }
    wasInCarRef.current = inCar;

    if (rootRef.current) rootRef.current.visible = !inCar;

    if (!inCar) {
      // Optional smooth Q / E camera orbit keys
      const camTurn =
        (camTurnKeysRef.current.left ? 1 : 0) -
        (camTurnKeysRef.current.right ? 1 : 0);
      if (camTurn !== 0) {
        hubPlayerState.camYaw += camTurn * 2.1 * dt;
      }

      // Camera-relative movement:
      // W always walks away from camera, S toward camera, A screen-left, D screen-right
      const inputRight = getSteerInput();
      const inputForward = getThrottleInput();
      const sinC = Math.sin(hubPlayerState.camYaw);
      const cosC = Math.cos(hubPlayerState.camYaw);
      const fwdX = -sinC;
      const fwdZ = -cosC;
      const rightX = cosC;
      const rightZ = -sinC;

      let moveX = fwdX * inputForward + rightX * inputRight;
      let moveZ = fwdZ * inputForward + rightZ * inputRight;
      const mag = Math.hypot(moveX, moveZ);
      if (mag > 0) {
        moveX /= mag;
        moveZ /= mag;
        hubPlayerState.x += moveX * WALK_SPEED * dt;
        hubPlayerState.z += moveZ * WALK_SPEED * dt;
        hubPlayerState.rotY = dampAngle(
          hubPlayerState.rotY,
          Math.atan2(-moveX, -moveZ),
          12,
          dt
        );
        hubPlayerState.isMoving = true;
      } else {
        hubPlayerState.isMoving = false;
      }

      // Allow walking onto the wooden River Launch Pier beyond the shoreline
      const onPierX =
        Math.abs(hubPlayerState.x - LANDMARKS.riverDock.pierX) <
        LANDMARKS.riverDock.pierWidth / 2 - 0.25;
      const onPier = onPierX && hubPlayerState.z < FOREST_BOUNDS.minZ + 1.2;

      if (!onPier) {
        const clamped = clampToHubRoad(hubPlayerState.x, hubPlayerState.z, 0.3);
        hubPlayerState.x = clamped.x;
        hubPlayerState.z = clamped.z;
      }

      const minZ = onPierX
        ? LANDMARKS.riverDock.pierZEnd + 0.6
        : FOREST_BOUNDS.minZ;

      hubPlayerState.x = Math.max(
        FOREST_BOUNDS.minX,
        Math.min(FOREST_BOUNDS.maxX, hubPlayerState.x)
      );
      hubPlayerState.z = Math.max(
        minZ,
        Math.min(FOREST_BOUNDS.maxZ, hubPlayerState.z)
      );

      // Keep outside Boat Yard cabin solid walls (push out along nearest edge)
      const pad = 0.4;
      const minBX = BOAT_YARD_CABIN_BOX.minX - pad;
      const maxBX = BOAT_YARD_CABIN_BOX.maxX + pad;
      const minBZ = BOAT_YARD_CABIN_BOX.minZ - pad;
      const maxBZ = BOAT_YARD_CABIN_BOX.maxZ + pad;
      if (
        hubPlayerState.x > minBX &&
        hubPlayerState.x < maxBX &&
        hubPlayerState.z > minBZ &&
        hubPlayerState.z < maxBZ
      ) {
        const dLeft = Math.abs(hubPlayerState.x - minBX);
        const dRight = Math.abs(maxBX - hubPlayerState.x);
        const dNorth = Math.abs(hubPlayerState.z - minBZ);
        const dSouth = Math.abs(maxBZ - hubPlayerState.z);
        const nearest = Math.min(dLeft, dRight, dNorth, dSouth);
        if (nearest === dLeft) hubPlayerState.x = minBX;
        else if (nearest === dRight) hubPlayerState.x = maxBX;
        else if (nearest === dNorth) hubPlayerState.z = minBZ;
        else hubPlayerState.z = maxBZ;
      }

      const groundY =
        onPierX && hubPlayerState.z < FOREST_BOUNDS.minZ + 0.2
          ? LANDMARKS.riverDock.pierY + 0.12
          : 0;

      if (rootRef.current) {
        rootRef.current.position.set(hubPlayerState.x, groundY, hubPlayerState.z);
        rootRef.current.rotation.y = hubPlayerState.rotY;
      }

      if (hubPlayerState.isMoving) walkPhaseRef.current += dt * 11;
      const swing = hubPlayerState.isMoving
        ? Math.sin(walkPhaseRef.current) * 0.55
        : 0;
      const bounce = hubPlayerState.isMoving
        ? Math.abs(Math.sin(walkPhaseRef.current)) * 0.05
        : Math.sin(state.clock.elapsedTime * 2.2) * 0.015;

      if (bodyRef.current) bodyRef.current.position.y = bounce;
      if (leftLegRef.current && rightLegRef.current) {
        leftLegRef.current.rotation.x = damp(leftLegRef.current.rotation.x, swing, 12, dt);
        rightLegRef.current.rotation.x = damp(rightLegRef.current.rotation.x, -swing, 12, dt);
      }
      if (leftArmRef.current && rightArmRef.current) {
        leftArmRef.current.rotation.x = damp(leftArmRef.current.rotation.x, -swing * 0.85, 10, dt);
        rightArmRef.current.rotation.x = damp(rightArmRef.current.rotation.x, swing * 0.85, 10, dt);
      }
    }

    // Proximity prompts (only update Zustand when prompt changes!)
    let nextPrompt: HubPrompt = null;
    if (inCar) {
      nextPrompt = "EXIT_CAR";
    } else {
      const distCar = Math.hypot(
        hubPlayerState.x - carPhysics.x,
        hubPlayerState.z - carPhysics.z
      );
      const distDesk = Math.hypot(
        hubPlayerState.x - LANDMARKS.boatYard.deskPos.x,
        hubPlayerState.z - LANDMARKS.boatYard.deskPos.z
      );
      const distDock = Math.hypot(
        hubPlayerState.x - LANDMARKS.riverDock.boardPos.x,
        hubPlayerState.z - LANDMARKS.riverDock.boardPos.z
      );

      if (store.boatReadyAtDock && distDock <= LANDMARKS.riverDock.boardRadius) {
        nextPrompt = "BOARD_BOAT";
      } else if (distDesk <= LANDMARKS.boatYard.deskRadius) {
        nextPrompt = "OPEN_BUILDER";
      } else if (distCar <= CAR_INTERACT_RADIUS) {
        const driverTaken =
          mp.carState.driverId !== null && mp.carState.driverId !== mp.selfId;
        nextPrompt = driverTaken ? "ENTER_CAR_PASSENGER" : "ENTER_CAR_DRIVER";
      }
    }

    if (nextPrompt !== store.hubPrompt) {
      store.setField("hubPrompt", nextPrompt);
    }

    // Throttled ~20Hz outgoing player:move sync
    if (mp.status === "connected" && mp.roomId) {
      const now = performance.now();
      if (now - lastEmitRef.current >= MOVE_SEND_MS) {
        lastEmitRef.current = now;
        emitPlayerMove({
          localX: hubPlayerState.x,
          localY: 0,
          localZ: hubPlayerState.z,
          floorLevel: 0,
          rotY: hubPlayerState.rotY,
          state: store.hubMode,
        });
      }
    }
  });

  return (
    <group>
      <group ref={rootRef} position={[hubPlayerState.x, 0, hubPlayerState.z]}>
        <StylizedCharacterMesh
          color={selfColor}
          bodyRef={bodyRef}
          leftLegRef={leftLegRef}
          rightLegRef={rightLegRef}
          leftArmRef={leftArmRef}
          rightArmRef={rightArmRef}
        />
      </group>
      {remotes.map((p) => (
        <RemoteHubAvatar key={p.id} player={p} />
      ))}
    </group>
  );
}
