import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Float } from "@react-three/drei";
import * as THREE from "three";
import { BOAT_DIMS } from "../../config/boatDimensions";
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
  resetBoatInput,
} from "../../store/boatInput";
import { remoteBoatRef } from "../../store/multiplayerState";
import { useBoatStore } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";
import { damp, dampAngle } from "../../utils/math";
import Cabin from "./parts/Cabin";
import Character from "./parts/Character";
import Deck from "./parts/Deck";
import Pontoon from "./parts/Pontoon";
import RemotePlayers from "./parts/RemotePlayers";
import TrollingMotor from "./parts/TrollingMotor";

const MAX_FORWARD_SPEED = 8.5;
const ACCELERATION = 5.5;
const BRAKE_DECEL = 7.5;
const WATER_DRAG = 1.15;
const MAX_TURN_RATE = 1.15;
const BOAT_SEND_INTERVAL_MS = 50; // ~20Hz outgoing sync
const AUTO_TURN_DURATION = 1.75; // seconds for GTA-style smooth boundary turn-around
const AUTO_TURN_SPEED = 3.6;

export default function Boat() {
  const driveGroupRef = useRef<THREE.Group>(null);
  const lastBoatEmitRef = useRef(0);
  const autoTurnRef = useRef({
    active: false,
    timer: 0,
    targetYaw: 0,
  });
  const boatName = useBoatStore((state) => state.boatName);
  const woodColor = useBoatStore((state) => state.woodColor);
  const parts = useBoatStore((state) => state.parts);
  const lanternOn = useBoatStore((state) => state.props.lantern);

  // Bind keyboard controls (WASD, Arrow keys, and [F] interact) in capture phase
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
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      // [F] key toggles between ROAMING (when near helm & unlocked) and DRIVING
      if (!e.repeat && (e.code === "KeyF" || e.key === "f" || e.key === "F")) {
        const store = useBoatStore.getState();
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
        } else if (store.nearHelm && !lockedByOther) {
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

  // Unclamped 360° free-roam boat physics + smooth multiplayer interpolation
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useBoatStore.getState();
    const mp = useMultiplayerStore.getState();
    const isDriving = store.playerMode === "DRIVING";
    const remoteDriverActive =
      mp.status === "connected" &&
      mp.driverId !== null &&
      mp.driverId !== mp.selfId;

    if (remoteDriverActive) {
      // Smoothly follow authoritative remote driver's boat transform (zero React re-renders)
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
      // Clear auto-turn toast cleanly if player steps away from helm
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

      // Check river bank / rear boundary / final cove end for GTA-style smooth turn-around
      if (isDriving && !autoTurn.active) {
        let toast: string | null = null;
        let targetYaw = 0;

        if (boatPhysics.worldX < -activeChunk.riverHalfWidth) {
          targetYaw = -Math.PI * 0.24; // turn smoothly inward-right & forward
          toast = "Strong river current! Turning back...";
        } else if (boatPhysics.worldX > activeChunk.riverHalfWidth) {
          targetYaw = Math.PI * 0.24; // turn smoothly inward-left & forward
          toast = "Strong river current! Turning back...";
        } else if (boatPhysics.worldZ > activeChunk.zStart + 4) {
          targetYaw = 0; // turn forward downriver (-Z)
          toast = "Strong river current! Turning back...";
        } else if (isLastChunk && boatPhysics.worldZ < activeChunk.zEnd + 18) {
          targetYaw = Math.PI; // turn gracefully back inside Hidden Waterfall Cove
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
        // Smoothly override steering & gently propel back into safe bounds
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

        // 1. Forward speed (W accelerates, release glides, S brakes cleanly to 0)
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

        // 2. Yaw steering: hull rotates only while moving; motor pivots even when stopped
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

      // 3. True 2D heading velocity (local -Z -> world (-sin(yaw), -cos(yaw)))
      boatPhysics.vx = -Math.sin(boatPhysics.yaw) * boatPhysics.speed;
      boatPhysics.vz = -Math.cos(boatPhysics.yaw) * boatPhysics.speed;

      boatPhysics.worldX += boatPhysics.vx * dt;
      boatPhysics.worldZ += boatPhysics.vz * dt;

      // Advance forward chunk progression (monotonic; synced to co-op partner)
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

      // Keep remoteBoatRef synced so if driver releases helm, everyone stays aligned
      remoteBoatRef.x = boatPhysics.worldX;
      remoteBoatRef.z = boatPhysics.worldZ;
      remoteBoatRef.rotY = boatPhysics.yaw;
      remoteBoatRef.speed = boatPhysics.speed;

      // 4. Subtle roll lean while turning & gentle bow lift under throttle
      const targetRoll =
        boatPhysics.angularVel * 0.14 * (0.35 + 0.65 * speedNorm);
      const targetPitch = speedNorm * 0.04;

      boatPhysics.roll = damp(boatPhysics.roll, targetRoll, 5.0, dt);
      boatPhysics.pitch = damp(boatPhysics.pitch, targetPitch, 4.0, dt);

      // Throttled ~20Hz outgoing boat:transform broadcast (driver only)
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
        rotationIntensity={0.1}
        floatIntensity={0.22}
        floatingRange={[-0.04, 0.04]}
      >
        <group>
          {/* Left & Right Pontoons */}
          <Pontoon x={-BOAT_DIMS.pontoon.xOffset} />
          <Pontoon x={BOAT_DIMS.pontoon.xOffset} />

          {/* Wooden Deck (top surface strictly at y = 0.45) */}
          <Deck woodColor={woodColor} />

          {/* Electric Trolling Motor mounted on rear open deck edge */}
          <TrollingMotor />

          {/* Cabin with Roof, Interior Light, Nameplates & Interior Props */}
          {parts.cabin && (
            <Cabin
              boatName={boatName}
              woodColor={woodColor}
              roofStyle={parts.roofStyle}
              windowStyle={parts.windowStyle}
              solarPanel={parts.solarPanel}
              lightOn={lanternOn}
            />
          )}

          {/* Local Player & Remote Co-op Players (all children of Boat local space!) */}
          <Character />
          <RemotePlayers />
        </group>
      </Float>
    </group>
  );
}
