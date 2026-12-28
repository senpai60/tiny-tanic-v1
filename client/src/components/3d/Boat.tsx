import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Float } from "@react-three/drei";
import type * as THREE from "three";
import { BOAT_DIMS } from "../../config/boatDimensions";
import {
  boatInput,
  boatPhysics,
  getSteerInput,
  getThrottleInput,
  resetBoatInput,
} from "../../store/boatInput";
import { useBoatStore } from "../../store/useBoatStore";
import Cabin from "./parts/Cabin";
import Character from "./parts/Character";
import Deck from "./parts/Deck";
import Pontoon from "./parts/Pontoon";
import TrollingMotor from "./parts/TrollingMotor";

const MAX_FORWARD_SPEED = 8.5;
const ACCELERATION = 5.5;
const BRAKE_DECEL = 7.5;
const WATER_DRAG = 1.15;
const MAX_TURN_RATE = 1.15;

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export default function Boat() {
  const driveGroupRef = useRef<THREE.Group>(null);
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

      // [F] key toggles between ROAMING (when near helm) and DRIVING
      if (!e.repeat && (e.code === "KeyF" || e.key === "f" || e.key === "F")) {
        const store = useBoatStore.getState();
        if (store.playerMode === "DRIVING") {
          e.preventDefault();
          resetBoatInput();
          store.setPlayerMode("ROAMING");
        } else if (store.nearHelm) {
          e.preventDefault();
          resetBoatInput();
          store.setPlayerMode("DRIVING");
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

  // Unclamped 360° free-roam boat physics (only steers/accelerates in DRIVING mode)
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const isDriving = useBoatStore.getState().playerMode === "DRIVING";

    const steer = isDriving ? getSteerInput() : 0;
    const throttle = isDriving ? getThrottleInput() : 0;

    // 1. Forward speed (W accelerates, release glides via water drag, S brakes cleanly to 0)
    if (throttle > 0) {
      boatPhysics.speed += ACCELERATION * dt;
    } else if (throttle < 0) {
      boatPhysics.speed = Math.max(0, boatPhysics.speed - BRAKE_DECEL * dt);
    } else {
      boatPhysics.speed = damp(boatPhysics.speed, 0, WATER_DRAG, dt);
      if (boatPhysics.speed < 0.01) boatPhysics.speed = 0;
    }
    boatPhysics.speed = Math.max(0, Math.min(MAX_FORWARD_SPEED, boatPhysics.speed));

    const speedNorm = boatPhysics.speed / MAX_FORWARD_SPEED;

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

    // 3. True 2D heading velocity (local -Z -> world (-sin(yaw), -cos(yaw)))
    boatPhysics.vx = -Math.sin(boatPhysics.yaw) * boatPhysics.speed;
    boatPhysics.vz = -Math.cos(boatPhysics.yaw) * boatPhysics.speed;

    boatPhysics.worldX += boatPhysics.vx * dt;
    boatPhysics.worldZ += boatPhysics.vz * dt;

    // 4. Subtle roll lean while turning & gentle bow lift under throttle
    const targetRoll = boatPhysics.angularVel * 0.14 * (0.35 + 0.65 * speedNorm);
    const targetPitch = speedNorm * 0.04;

    boatPhysics.roll = damp(boatPhysics.roll, targetRoll, 5.0, dt);
    boatPhysics.pitch = damp(boatPhysics.pitch, targetPitch, 4.0, dt);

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

          {/* Stylized Player Character (local-space child of Boat group!) */}
          <Character />
        </group>
      </Float>
    </group>
  );
}
