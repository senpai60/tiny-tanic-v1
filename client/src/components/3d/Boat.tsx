import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Float } from "@react-three/drei";
import * as THREE from "three";
import {
  findClimbableTiles,
  findHelmTile,
  FLOOR_Y,
} from "../../config/boatBlueprint";
import { CHUNKS_CONFIG } from "../../config/chunksConfig";
import {
  emitBoatTransform,
  emitStatePatch,
} from "../../network/socketClient";
import {
  boatInput,
  boatPhysics,
  getSteerInput,
  getThrottleInput,
  playerState,
  resetBoatInput,
} from "../../store/boatInput";
import { remoteBoatRef } from "../../store/multiplayerState";
import { useBoatStore } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";
import { damp, dampAngle } from "../../utils/math";
import BlueprintBoat from "./parts/BlueprintBoat";
import BuilderGrid from "./parts/BuilderGrid";
import Character from "./parts/Character";
import RemotePlayers from "./parts/RemotePlayers";

const MAX_FORWARD_SPEED = 8.5;
const ACCELERATION = 5.5;
const BRAKE_DECEL = 7.5;
const WATER_DRAG = 1.15;
const MAX_TURN_RATE = 1.15;
const BOAT_SEND_INTERVAL_MS = 50; // ~20Hz outgoing sync
const AUTO_TURN_DURATION = 1.75;
const AUTO_TURN_SPEED = 3.6;

export default function Boat() {
  const driveGroupRef = useRef<THREE.Group>(null);
  const lastBoatEmitRef = useRef(0);
  const autoTurnRef = useRef({
    active: false,
    timer: 0,
    targetYaw: 0,
  });

  const boatBlueprint = useBoatStore((state) => state.boatBlueprint);

  // Bind keyboard controls (WASD, Arrow keys, and [F] helm / ladder interact) in capture phase
  useEffect(() => {
    const mapKey = (
      e: KeyboardEvent
    ): keyof (typeof boatInput)["keyboard"] | null => {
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
        case "ArrowLeft":
          return "left";
        case "d":
        case "D":
        case "ArrowRight":
          return "right";
        case "w":
        case "W":
        case "ArrowUp":
          return "forward";
        case "s":
        case "S":
        case "ArrowDown":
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
      if (isTextInput) {
        return;
      }

      const store = useBoatStore.getState();
      if (store.gamePhase === "BOAT_BUILDER") return;

      // [F] key: Leave Helm -> Climb Ladder/Stairs -> Take Helm
      if (!e.repeat && (e.code === "KeyF" || e.key === "f" || e.key === "F")) {
        const mp = useMultiplayerStore.getState();
        const lockedByOther =
          mp.driverId !== null && mp.driverId !== mp.selfId;

        if (store.playerMode === "DRIVING") {
          e.preventDefault();
          resetBoatInput();
          store.setPlayerMode("ROAMING");
          if (mp.status === "connected") {
            emitStatePatch({ driverId: null });
          }
        } else if (playerState.nearLadder || store.nearLadder) {
          e.preventDefault();
          const climbables = findClimbableTiles(store.boatBlueprint);
          const cur = playerState.floorLevel;
          const hasUp = climbables.some(
            (c) =>
              c.coord.y === cur &&
              cur < 2 &&
              Math.hypot(playerState.x - c.localX, playerState.z - c.localZ) <= 1.25
          );
          const nextFloor: 0 | 1 | 2 = hasUp
            ? ((cur + 1) as 0 | 1 | 2)
            : ((Math.max(0, cur - 1)) as 0 | 1 | 2);
          playerState.floorLevel = nextFloor;
          store.setField("playerFloor", nextFloor);
        } else if (
          (playerState.nearHelm || store.nearHelm) &&
          !lockedByOther &&
          findHelmTile(store.boatBlueprint) !== null
        ) {
          e.preventDefault();
          resetBoatInput();
          store.setPlayerMode("DRIVING");
          if (mp.status === "connected" && mp.selfId) {
            emitStatePatch({ driverId: mp.selfId });
          }
        }
        return;
      }

      const action = mapKey(e);
      if (!action) return;
      e.preventDefault();
      boatInput.keyboard[action] = true;
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const action = mapKey(e);
      if (!action) return;
      boatInput.keyboard[action] = false;
    };

    const handleBlur = () => {
      resetBoatInput();
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("blur", handleBlur);
      resetBoatInput();
    };
  }, []);

  // Unclamped 360° free-roam physics + river chunk bounds + multiplayer interpolation
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useBoatStore.getState();
    const mp = useMultiplayerStore.getState();
    const isBuilder = store.gamePhase === "BOAT_BUILDER";
    const isDriving = !isBuilder && store.playerMode === "DRIVING";
    const remoteDriverActive =
      !isBuilder &&
      mp.status === "connected" &&
      mp.driverId !== null &&
      mp.driverId !== mp.selfId;

    if (isBuilder) {
      // Keep boat steady over calm water during building
      boatPhysics.speed = damp(boatPhysics.speed, 0, 5, dt);
      boatPhysics.vx = 0;
      boatPhysics.vz = 0;
      boatPhysics.yaw = dampAngle(boatPhysics.yaw, 0, 5, dt);
      boatPhysics.roll = damp(boatPhysics.roll, 0, 6, dt);
      boatPhysics.pitch = damp(boatPhysics.pitch, 0, 6, dt);
      if (store.autoTurningToast !== null) {
        store.setField("autoTurningToast", null);
      }
      // Keep player safely grounded at Floor 0 if builder resets
      if (playerState.y < FLOOR_Y[0] - 0.1) playerState.y = FLOOR_Y[0];
    } else if (remoteDriverActive) {
      const alpha = 1 - Math.exp(-10 * dt);
      boatPhysics.worldX = THREE.MathUtils.lerp(
        boatPhysics.worldX,
        remoteBoatRef.x,
        alpha
      );
      boatPhysics.worldZ = THREE.MathUtils.lerp(
        boatPhysics.worldZ,
        remoteBoatRef.z,
        alpha
      );
      boatPhysics.yaw = dampAngle(boatPhysics.yaw, remoteBoatRef.rotY, 10, dt);
      boatPhysics.speed = THREE.MathUtils.lerp(
        boatPhysics.speed,
        remoteBoatRef.speed,
        alpha
      );
      boatPhysics.vx = -Math.sin(boatPhysics.yaw) * boatPhysics.speed;
      boatPhysics.vz = -Math.cos(boatPhysics.yaw) * boatPhysics.speed;
      boatPhysics.rudderAngle = damp(boatPhysics.rudderAngle, 0, 5, dt);
      boatPhysics.roll = damp(boatPhysics.roll, 0, 5, dt);
      boatPhysics.pitch = damp(
        boatPhysics.pitch,
        (boatPhysics.speed / MAX_FORWARD_SPEED) * 0.04,
        4,
        dt
      );
    } else {
      if (!isDriving && autoTurnRef.current.active) {
        autoTurnRef.current.active = false;
        autoTurnRef.current.timer = 0;
        if (store.autoTurningToast !== null) {
          store.setField("autoTurningToast", null);
        }
      }

      const activeChunk =
        CHUNKS_CONFIG[store.currentChunkIndex] ?? CHUNKS_CONFIG[0];
      const isLastChunk = store.currentChunkIndex >= CHUNKS_CONFIG.length - 1;
      const autoTurn = autoTurnRef.current;

      if (isDriving && !autoTurn.active) {
        let toast: string | null = null;
        let targetYaw = 0;

        if (boatPhysics.worldX < -activeChunk.riverHalfWidth) {
          targetYaw = -Math.PI * 0.24;
          toast = "Strong river current! Turning back...";
        } else if (boatPhysics.worldX > activeChunk.riverHalfWidth) {
          targetYaw = Math.PI * 0.24;
          toast = "Strong river current! Turning back...";
        } else if (boatPhysics.worldZ > activeChunk.zStart + 4) {
          targetYaw = 0;
          toast = "Strong river current! Turning back...";
        } else if (isLastChunk && boatPhysics.worldZ < activeChunk.zEnd + 18) {
          targetYaw = Math.PI;
          toast = "Waterfall cove ahead! Turning around...";
        }

        if (toast) {
          autoTurn.active = true;
          autoTurn.timer = 0;
          autoTurn.targetYaw = targetYaw;
          store.setField("autoTurningToast", toast);
        }
      }

      if (isDriving && autoTurn.active) {
        autoTurn.timer += dt;
        boatPhysics.yaw = dampAngle(boatPhysics.yaw, autoTurn.targetYaw, 3.6, dt);
        boatPhysics.speed = damp(boatPhysics.speed, AUTO_TURN_SPEED, 3.0, dt);
        boatPhysics.angularVel = 0;
        const yawErr = Math.sin(autoTurn.targetYaw - boatPhysics.yaw);
        boatPhysics.rudderAngle = damp(boatPhysics.rudderAngle, -yawErr * 0.42, 6, dt);

        if (autoTurn.timer >= AUTO_TURN_DURATION) {
          autoTurn.active = false;
          autoTurn.timer = 0;
          store.setField("autoTurningToast", null);
        }
      } else {
        const steer = isDriving ? getSteerInput() : 0;
        const throttle = isDriving ? getThrottleInput() : 0;

        if (throttle > 0) {
          boatPhysics.speed += ACCELERATION * dt;
        } else if (throttle < 0) {
          boatPhysics.speed = Math.max(0, boatPhysics.speed - BRAKE_DECEL * dt);
        } else {
          boatPhysics.speed = damp(boatPhysics.speed, 0, WATER_DRAG, dt);
          if (boatPhysics.speed < 0.01) boatPhysics.speed = 0;
        }
        boatPhysics.speed = Math.max(
          0,
          Math.min(MAX_FORWARD_SPEED, boatPhysics.speed)
        );

        const turnAuthority =
          boatPhysics.speed < 0.15
            ? 0
            : Math.min(1, (boatPhysics.speed - 0.15) / 2.2);
        const targetAngularVel = -steer * MAX_TURN_RATE * turnAuthority;
        boatPhysics.angularVel = damp(
          boatPhysics.angularVel,
          targetAngularVel,
          steer !== 0 && turnAuthority > 0 ? 4.2 : 3.2,
          dt
        );
        if (
          Math.abs(boatPhysics.angularVel) < 0.002 &&
          (steer === 0 || turnAuthority === 0)
        ) {
          boatPhysics.angularVel = 0;
        }
        boatPhysics.yaw += boatPhysics.angularVel * dt;

        const targetRudder = steer * 0.42;
        boatPhysics.rudderAngle = damp(boatPhysics.rudderAngle, targetRudder, 7, dt);
      }

      const speedNorm = boatPhysics.speed / MAX_FORWARD_SPEED;
      boatPhysics.vx = -Math.sin(boatPhysics.yaw) * boatPhysics.speed;
      boatPhysics.vz = -Math.cos(boatPhysics.yaw) * boatPhysics.speed;

      boatPhysics.worldX += boatPhysics.vx * dt;
      boatPhysics.worldZ += boatPhysics.vz * dt;

      if (
        store.currentChunkIndex < CHUNKS_CONFIG.length - 1 &&
        boatPhysics.worldZ <= activeChunk.zEnd
      ) {
        const nextIdx = store.currentChunkIndex + 1;
        store.setField("currentChunkIndex", nextIdx);
        if (mp.status === "connected" && mp.driverId === mp.selfId) {
          emitStatePatch({ currentChunkIndex: nextIdx });
        }
      }

      remoteBoatRef.x = boatPhysics.worldX;
      remoteBoatRef.z = boatPhysics.worldZ;
      remoteBoatRef.rotY = boatPhysics.yaw;
      remoteBoatRef.speed = boatPhysics.speed;

      const targetRoll =
        boatPhysics.angularVel * 0.14 * (0.35 + 0.65 * speedNorm);
      const targetPitch = speedNorm * 0.04;

      boatPhysics.roll = damp(boatPhysics.roll, targetRoll, 5.0, dt);
      boatPhysics.pitch = damp(boatPhysics.pitch, targetPitch, 4.0, dt);

      if (isDriving && mp.status === "connected" && mp.driverId === mp.selfId) {
        const now = performance.now();
        if (now - lastBoatEmitRef.current >= BOAT_SEND_INTERVAL_MS) {
          lastBoatEmitRef.current = now;
          emitBoatTransform({
            x: boatPhysics.worldX,
            z: boatPhysics.worldZ,
            rotY: boatPhysics.yaw,
            speed: boatPhysics.speed,
          });
        }
      }
    }

    const group = driveGroupRef.current;
    if (group) {
      group.rotation.order = "YXZ";
      group.position.set(0, 0, 0);
      group.rotation.y = boatPhysics.yaw;
      group.rotation.z = boatPhysics.roll;
      group.rotation.x = boatPhysics.pitch;
    }
  });

  return (
    <group ref={driveGroupRef}>
      <Float
        speed={2}
        rotationIntensity={0.08}
        floatIntensity={0.18}
        floatingRange={[-0.03, 0.03]}
      >
        <group>
          <BlueprintBoat blueprint={boatBlueprint} />
          <BuilderGrid />
          <Character />
          <RemotePlayers />
        </group>
      </Float>
    </group>
  );
}
