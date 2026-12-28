import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Float } from "@react-three/drei";
import * as THREE from "three";
import { audioManager } from "../../audio/AudioManager";
import { FLOOR_Y } from "../../config/boatBlueprint";
import { getChunksForRoute } from "../../config/chunksConfig";
import {
  emitBoatTransform,
  emitStatePatch,
} from "../../network/socketClient";
import {
  COOK_DURATION_MS,
  executeVoyageInteract,
  showActivityToast,
  toggleAnchor,
} from "../../store/boatActions";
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

// Calm, heavy, realistic houseboat handling (~45% slower top speed, ~2.5s ramp, smooth glide)
const MAX_FORWARD_SPEED = 4.65;
const ACCELERATION = 2.15;
const BRAKE_DECEL = 3.2;
const WATER_DRAG = 0.58;
const MAX_TURN_RATE = 0.85;
const BOAT_SEND_INTERVAL_MS = 50; // ~20Hz outgoing sync
const AUTO_TURN_DURATION = 2.0;
const AUTO_TURN_SPEED = 2.6;

const WAKE_COUNT = 26;

/**
 * Pool of soft white foaming water wake puffs emitted behind the pontoons & propeller
 * whenever the boat moves (zero React re-renders, zero per-frame allocations).
 */
function WakeTrail() {
  const meshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const spawnIdxRef = useRef(0);
  const timerRef = useRef(0);
  const particlesRef = useRef(
    Array.from({ length: WAKE_COUNT }, () => ({
      active: false,
      x: 0,
      z: 0,
      age: 0,
      life: 1.8,
      baseScale: 0.35,
    }))
  );

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const speed = boatPhysics.speed;
    const pool = particlesRef.current;

    if (speed > 0.3) {
      timerRef.current += dt;
      const interval = Math.max(0.08, 0.22 - (speed / MAX_FORWARD_SPEED) * 0.12);
      if (timerRef.current >= interval) {
        timerRef.current = 0;
        // Alternate left pontoon, right pontoon, and central propeller foam!
        const lane = spawnIdxRef.current % 3;
        const p = pool[spawnIdxRef.current % WAKE_COUNT];
        p.active = true;
        p.x = lane === 0 ? -1.45 : lane === 1 ? 1.45 : 0;
        p.z = lane === 2 ? 3.55 : 3.25;
        p.age = 0;
        p.life = lane === 2 ? 1.7 : 2.1;
        p.baseScale = lane === 2 ? 0.32 : 0.44;
        spawnIdxRef.current++;
      }
    }

    for (let i = 0; i < WAKE_COUNT; i++) {
      const m = meshRefs.current[i];
      const p = pool[i];
      if (!m) continue;
      if (!p.active) {
        m.visible = false;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        m.visible = false;
        continue;
      }
      // Drift backward behind the moving boat & expand softly
      p.z += Math.max(0.9, speed * 0.92) * dt;
      p.x += Math.sign(p.x) * 0.22 * dt;
      const k = p.age / p.life;
      m.visible = true;
      m.position.set(p.x, 0.035, p.z);
      m.scale.setScalar(p.baseScale + k * 1.45);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.sin(k * Math.PI) * 0.34 * Math.min(1, speed / 2.2 + 0.25);
    }
  });

  return (
    <group>
      {Array.from({ length: WAKE_COUNT }).map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            meshRefs.current[i] = el;
          }}
          visible={false}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[0.35, 0.85, 14]} />
          <meshBasicMaterial
            color="#f0f9ff"
            transparent
            opacity={0}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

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

      // [F] key: shared contextual voyage interaction handler (always leaves helm when driving)
      if (!e.repeat && (e.code === "KeyF" || e.key === "f" || e.key === "F")) {
        e.preventDefault();
        executeVoyageInteract();
        return;
      }

      // [G] key: anchor / raise anchor at dock zones while driving
      if (!e.repeat && (e.code === "KeyG" || e.key === "g" || e.key === "G")) {
        e.preventDefault();
        toggleAnchor();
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
  useFrame((state, delta) => {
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

      const routeChunks = getChunksForRoute(store.selectedRoute);
      const safeIdx = Math.min(store.currentChunkIndex, routeChunks.length - 1);
      const activeChunk = routeChunks[safeIdx] ?? routeChunks[0];
      const nextChunk = routeChunks[safeIdx + 1];
      const isLastChunk = safeIdx >= routeChunks.length - 1;
      const autoTurn = autoTurnRef.current;

      if (store.isAnchored) {
        // Anchored: smoothly stop boat & lock movement
        if (autoTurn.active) {
          autoTurn.active = false;
          autoTurn.timer = 0;
          if (store.autoTurningToast !== null) {
            store.setField("autoTurningToast", null);
          }
        }
        boatPhysics.speed = damp(boatPhysics.speed, 0, 4.5, dt);
        if (boatPhysics.speed < 0.02) boatPhysics.speed = 0;
        boatPhysics.angularVel = damp(boatPhysics.angularVel, 0, 5, dt);
        boatPhysics.rudderAngle = damp(boatPhysics.rudderAngle, 0, 6, dt);
      } else {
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
      }

      const speedNorm = boatPhysics.speed / MAX_FORWARD_SPEED;
      boatPhysics.vx = -Math.sin(boatPhysics.yaw) * boatPhysics.speed;
      boatPhysics.vz = -Math.cos(boatPhysics.yaw) * boatPhysics.speed;

      boatPhysics.worldX += boatPhysics.vx * dt;
      boatPhysics.worldZ += boatPhysics.vz * dt;

      if (
        safeIdx < routeChunks.length - 1 &&
        boatPhysics.worldZ <= activeChunk.zEnd
      ) {
        const nextIdx = safeIdx + 1;
        store.setField("currentChunkIndex", nextIdx);
        if (mp.status === "connected" && mp.driverId === mp.selfId) {
          emitStatePatch({ currentChunkIndex: nextIdx });
        }
      }

      // Supply drop proximity check across current & next chunk (~6.5 unit radius)
      let foundDrop: { id: string; itemId: typeof store.inventory[number]; label: string } | null = null;
      for (const ch of [activeChunk, nextChunk]) {
        if (!ch?.supplyDrop) continue;
        if (store.collectedDropIds.includes(ch.supplyDrop.id)) continue;
        const d = Math.hypot(
          boatPhysics.worldX - ch.supplyDrop.position[0],
          boatPhysics.worldZ - ch.supplyDrop.position[2]
        );
        if (d <= 6.5) {
          foundDrop = {
            id: ch.supplyDrop.id,
            itemId: ch.supplyDrop.itemId,
            label: ch.supplyDrop.label,
          };
          break;
        }
      }
      if ((foundDrop?.id ?? null) !== (store.nearDrop?.id ?? null)) {
        store.setField("nearDrop", foundDrop);
      }

      // Dock zone proximity check (only while driving)
      let foundDockZone: string | null = null;
      if (isDriving) {
        for (const ch of [activeChunk, nextChunk]) {
          if (!ch?.dockZone) continue;
          const d = Math.hypot(
            boatPhysics.worldX - ch.dockZone.center[0],
            boatPhysics.worldZ - ch.dockZone.center[1]
          );
          if (d <= ch.dockZone.radius) {
            foundDockZone = ch.dockZone.name;
            break;
          }
        }
      }
      if (foundDockZone !== store.nearDockZone) {
        store.setField("nearDockZone", foundDockZone);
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

    // Complete 12-second synced Night Trip Chicken cooking timer (also runs while remote drives)
    if (
      !isBuilder &&
      store.cookingStartedAt !== null &&
      Date.now() - store.cookingStartedAt >= COOK_DURATION_MS
    ) {
      store.setField("cookingStartedAt", null);
      store.setField("chickenReady", true);
      store.setField("isCooking", false);
      if (mp.status === "connected" && (!remoteDriverActive || mp.driverId === mp.selfId)) {
        emitStatePatch({
          cookingStartedAt: null,
          chickenReady: true,
          isCooking: false,
        });
      }
      audioManager.playCookDone();
      showActivityToast("Chicken Ready! Press [F] to Eat 🍗", 4200);
    }

    // Also allow remote passenger to detect nearby supply drops during voyage
    if (!isBuilder && remoteDriverActive) {
      const routeChunks = getChunksForRoute(store.selectedRoute);
      const safeIdx = Math.min(store.currentChunkIndex, routeChunks.length - 1);
      const activeChunk = routeChunks[safeIdx] ?? routeChunks[0];
      const nextChunk = routeChunks[safeIdx + 1];
      let foundDrop: { id: string; itemId: typeof store.inventory[number]; label: string } | null = null;
      for (const ch of [activeChunk, nextChunk]) {
        if (!ch?.supplyDrop) continue;
        if (store.collectedDropIds.includes(ch.supplyDrop.id)) continue;
        const d = Math.hypot(
          boatPhysics.worldX - ch.supplyDrop.position[0],
          boatPhysics.worldZ - ch.supplyDrop.position[2]
        );
        if (d <= 6.5) {
          foundDrop = {
            id: ch.supplyDrop.id,
            itemId: ch.supplyDrop.itemId,
            label: ch.supplyDrop.label,
          };
          break;
        }
      }
      if ((foundDrop?.id ?? null) !== (store.nearDrop?.id ?? null)) {
        store.setField("nearDrop", foundDrop);
      }
      if (store.nearDockZone !== null) {
        store.setField("nearDockZone", null);
      }
    }

    const group = driveGroupRef.current;
    if (group) {
      const waveT = state.clock.elapsedTime;
      const gentlePitch = Math.sin(waveT * 1.1) * 0.014;
      const gentleRoll = Math.cos(waveT * 0.85) * 0.018;
      group.rotation.order = "YXZ";
      group.position.set(0, 0, 0);
      group.rotation.y = boatPhysics.yaw;
      group.rotation.z = boatPhysics.roll + gentleRoll;
      group.rotation.x = boatPhysics.pitch + gentlePitch;
    }
  });

  return (
    <group ref={driveGroupRef}>
      <WakeTrail />
      <Float
        speed={1.4}
        rotationIntensity={0.05}
        floatIntensity={0.14}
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
