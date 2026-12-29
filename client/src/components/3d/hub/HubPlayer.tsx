import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { useForestMapStore } from "../../../store/useForestMapStore";
import { resolveObstaclePush } from "../../../world/obstacleColliders";
import { sampleDrivableSurface } from "../../../world/colliderRegistry";
import { getSurfaceHeight, getTerrainDims, getTerrainNormal } from "../../../world/terrainUtils";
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

const WALK_SPEED = 4.6;
const RUN_SPEED = 7.4;
const CAR_INTERACT_RADIUS = 3.8;
const MOVE_SEND_MS = 50;

const _tmpSurfNorm = new THREE.Vector3();

function getGroundedY(
  x: number,
  z: number,
  lastY: number,
  mapData: ReturnType<typeof useForestMapStore.getState>["mapData"]
): number {
  const fallback = getSurfaceHeight(x, z, mapData);
  const rayStart = Math.max(lastY, fallback) + 3.0;
  const hit = sampleDrivableSurface(x, z, rayStart, 8.0, fallback, _tmpSurfNorm);
  return hit.hit ? hit.y : fallback;
}

function RemoteHubAvatar({ player }: { player: PlayerSnapshot }) {
  const photoMode = useBoatStore((state) => state.photoMode);
  const coffeePickedUp = useBoatStore((state) => state.tripPrep.coffeePickedUp);
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const animModeRef = useRef<"idle" | "walk" | "run" | "drive" | "sit">("idle");
  const bubbleRef = useRef<HTMLDivElement>(null);
  const curRef = useRef({ x: player.localX, y: player.localY ?? 0, z: player.localZ, yaw: player.rotY, phase: 0 });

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
    let speed = 0;
    let groundY: number;
    const mapData = useForestMapStore.getState().mapData;
    if (target) {
      const a = 1 - Math.exp(-12 * dt);
      const nx = THREE.MathUtils.lerp(curRef.current.x, target.localX, a);
      const nz = THREE.MathUtils.lerp(curRef.current.z, target.localZ, a);
      const stepDist = Math.hypot(nx - curRef.current.x, nz - curRef.current.z);
      speed = dt > 1e-4 ? stepDist / dt : 0;
      moving = stepDist > 0.005;
      curRef.current.x = nx;
      curRef.current.z = nz;
      curRef.current.yaw = dampAngle(curRef.current.yaw, target.rotY, 12, dt);
      const targetY =
        typeof target.localY === "number" && target.localY !== 0
          ? target.localY
          : getGroundedY(nx, nz, curRef.current.y, mapData);
      groundY = THREE.MathUtils.lerp(curRef.current.y, targetY, a);
      curRef.current.y = groundY;
    } else {
      groundY = getGroundedY(curRef.current.x, curRef.current.z, curRef.current.y, mapData);
      curRef.current.y = groundY;
    }

    if (rootRef.current) {
      rootRef.current.position.set(curRef.current.x, groundY, curRef.current.z);
      rootRef.current.rotation.y = curRef.current.yaw;
    }

    animModeRef.current = moving ? (speed > 5.8 ? "run" : "walk") : "idle";
    if (moving) curRef.current.phase += dt * 11;
    const swing = moving ? Math.sin(curRef.current.phase) * 0.55 : 0;
    if (bodyRef.current) bodyRef.current.position.y = 0;
    void state;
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
        animModeRef={animModeRef}
        holdingCoffee={coffeePickedUp}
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
  const animModeRef = useRef<"idle" | "walk" | "run" | "drive" | "sit">("idle");
  const sprintRef = useRef(false);
  const walkPhaseRef = useRef(0);
  const lastEmitRef = useRef(0);
  const camTurnKeysRef = useRef({ left: false, right: false });
  const wasInCarRef = useRef(false);

  const players = useMultiplayerStore((state) => state.players);
  const selfId = useMultiplayerStore((state) => state.selfId);
  const coffeePickedUp = useBoatStore((state) => state.tripPrep.coffeePickedUp);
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
      if (useForestMapStore.getState().editorActive) return;

      if (!e.repeat && (e.code === "KeyM" || e.key === "m" || e.key === "M")) {
        e.preventDefault();
        store.setField("worldMapOpen", !store.worldMapOpen);
        return;
      }

      if (!e.repeat && (e.code === "KeyF" || e.key === "f" || e.key === "F")) {
        e.preventDefault();
        executeHubInteract();
        return;
      }

      if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift") {
        sprintRef.current = true;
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
      if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift") {
        sprintRef.current = false;
        return;
      }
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
      sprintRef.current = false;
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
    const editorActive = useForestMapStore.getState().editorActive;
    const mapData = useForestMapStore.getState().mapData;
    if (editorActive) {
      if (rootRef.current) rootRef.current.visible = false;
      if (store.hubPrompt !== null) store.setField("hubPrompt", null);
      return;
    }
    const inCar = store.hubMode !== "ROAMING";
    if (wasInCarRef.current && !inCar) {
      // Align on-foot camera yaw with the car heading the instant you step out
      hubPlayerState.camYaw = carPhysics.rotY;
      hubPlayerState.rotY = carPhysics.rotY;
    }
    wasInCarRef.current = inCar;

    if (rootRef.current) rootRef.current.visible = !inCar;

    const { boatYard, riverDock } = mapData.landmarks;
    const sinD = Math.sin(riverDock.rotY);
    const cosD = Math.cos(riverDock.rotY);
    const boardX = riverDock.x - sinD * 12;
    const boardZ = riverDock.z - cosD * 12;
    const deskX = boatYard.x + 3.5;
    const deskZ = boatYard.z;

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
      const isRunning = mag > 0 && sprintRef.current;
      const moveSpeed = isRunning ? RUN_SPEED : WALK_SPEED;
      if (mag > 0) {
        moveX /= mag;
        moveZ /= mag;
        const candX = hubPlayerState.x + moveX * moveSpeed * dt;
        const candZ = hubPlayerState.z + moveZ * moveSpeed * dt;
        const slopeN = getTerrainNormal(candX, candZ, mapData);
        const curH = getSurfaceHeight(hubPlayerState.x, hubPlayerState.z, mapData);
        const nextH = getSurfaceHeight(candX, candZ, mapData);
        const walkingUphill = nextH > curH + 0.04;
        // Steep-slope clamp (blocks walking uphill into >45° cliff faces, allows sliding / downhill!)
        if (walkingUphill && slopeN.y < 0.707) {
          const hnLen = Math.hypot(slopeN.x, slopeN.z);
          if (hnLen > 0.001) {
            const nx = slopeN.x / hnLen;
            const nz = slopeN.z / hnLen;
            const dot = moveX * nx + moveZ * nz;
            if (dot < 0) {
              moveX -= nx * dot;
              moveZ -= nz * dot;
            }
          }
          hubPlayerState.x += moveX * moveSpeed * 0.55 * dt;
          hubPlayerState.z += moveZ * moveSpeed * 0.55 * dt;
        } else {
          hubPlayerState.x = candX;
          hubPlayerState.z = candZ;
        }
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

      // Clamp player cleanly within the rectangular 1600x1000 terrain world bounds
      const { halfX, halfZ } = getTerrainDims(mapData);
      hubPlayerState.x = Math.max(-(halfX - 4), Math.min(halfX - 4, hubPlayerState.x));
      hubPlayerState.z = Math.max(-(halfZ - 4), Math.min(halfZ - 4, hubPlayerState.z));

      // Push player smoothly outside giant tree trunks (0.65m*scale ONLY) & Japanese town walls
      const pColOut = { x: hubPlayerState.x, z: hubPlayerState.z, hit: false, nx: 0, nz: 0 };
      resolveObstaclePush(hubPlayerState.x, hubPlayerState.z, 0.44, pColOut);
      if (pColOut.hit) {
        hubPlayerState.x = pColOut.x;
        hubPlayerState.z = pColOut.z;
      }

      // Keep outside Boat Yard cabin solid walls (push out along nearest edge)
      const cabinCX = boatYard.x + 8.5;
      const cabinCZ = boatYard.z;
      const pad = 0.45;
      const minBX = cabinCX - 2.8 - pad;
      const maxBX = cabinCX + 2.8 + pad;
      const minBZ = cabinCZ - 2.7 - pad;
      const maxBZ = cabinCZ + 2.7 + pad;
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

      // Check if walking onto the wooden River Launch Pier (respects dock rotation)
      const dxPier = hubPlayerState.x - riverDock.x;
      const dzPier = hubPlayerState.z - riverDock.z;
      const localPierX = dxPier * cosD - dzPier * sinD;
      const localPierZ = dxPier * sinD + dzPier * cosD;
      const onPier =
        Math.abs(localPierX) < 2.7 && localPierZ <= 0.4 && localPierZ >= -18.0;

      const dockBaseY = Math.max(0.2, getSurfaceHeight(riverDock.x, riverDock.z, mapData));
      const groundY = onPier
        ? dockBaseY + 0.27
        : getGroundedY(hubPlayerState.x, hubPlayerState.z, hubPlayerState.y, mapData);
      hubPlayerState.y = groundY;

      if (rootRef.current) {
        rootRef.current.position.set(hubPlayerState.x, groundY, hubPlayerState.z);
        rootRef.current.rotation.y = hubPlayerState.rotY;
      }

      animModeRef.current = hubPlayerState.isMoving
        ? isRunning
          ? "run"
          : "walk"
        : "idle";
      if (hubPlayerState.isMoving) walkPhaseRef.current += dt * 11;
      const swing = hubPlayerState.isMoving
        ? Math.sin(walkPhaseRef.current) * 0.55
        : 0;

      if (bodyRef.current) bodyRef.current.position.y = 0;
      void state;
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
        hubPlayerState.x - deskX,
        hubPlayerState.z - deskZ
      );
      const distDock = Math.hypot(
        hubPlayerState.x - boardX,
        hubPlayerState.z - boardZ
      );

      const pois = mapData.pois ?? [];
      const coffeePOI = pois.find((p) => p.kind === "coffee");
      const groceryPOI = pois.find((p) => p.kind === "grocery");
      const overlookPOI = pois.find((p) => p.kind === "overlook");

      const distCoffee = coffeePOI
        ? Math.hypot(hubPlayerState.x - coffeePOI.x, hubPlayerState.z - (coffeePOI.z + 5))
        : Infinity;
      const distGrocery = groceryPOI
        ? Math.hypot(hubPlayerState.x - groceryPOI.x, hubPlayerState.z - (groceryPOI.z - 5))
        : Infinity;
      const distOverlook = overlookPOI
        ? Math.hypot(hubPlayerState.x - overlookPOI.x, hubPlayerState.z - overlookPOI.z)
        : Infinity;

      if (store.boatReadyAtDock && distDock <= 4.6) {
        nextPrompt = "BOARD_BOAT";
      } else if (distDesk <= 4.2) {
        nextPrompt = "OPEN_BUILDER";
      } else if (!store.tripPrep.coffeePickedUp && distCoffee <= 6.2) {
        nextPrompt = "ORDER_COFFEE";
      } else if (!store.tripPrep.groceriesBought && distGrocery <= 6.4) {
        nextPrompt = "BUY_GROCERIES";
      } else if (!store.tripPrep.overlookVisited && distOverlook <= 5.5) {
        nextPrompt = "DISCOVER_OVERLOOK";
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
          localY: hubPlayerState.y,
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
      <group ref={rootRef} position={[hubPlayerState.x, hubPlayerState.y, hubPlayerState.z]}>
        <StylizedCharacterMesh
          color={selfColor}
          bodyRef={bodyRef}
          leftLegRef={leftLegRef}
          rightLegRef={rightLegRef}
          leftArmRef={leftArmRef}
          rightArmRef={rightArmRef}
          animModeRef={animModeRef}
          holdingCoffee={coffeePickedUp}
        />
      </group>
      {remotes.map((p) => (
        <RemoteHubAvatar key={p.id} player={p} />
      ))}
    </group>
  );
}
