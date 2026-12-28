import { Component, Suspense, useEffect, useMemo, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { emitCarTransform } from "../../../network/socketClient";
import { getSteerInput, getThrottleInput } from "../../../store/boatInput";
import { carPhysics, remoteCarRef } from "../../../store/hubState";
import { useBoatStore } from "../../../store/useBoatStore";
import { useForestMapStore } from "../../../store/useForestMapStore";
import { useMultiplayerStore } from "../../../store/useMultiplayerStore";
import { damp, dampAngle } from "../../../utils/math";
import { extractNormalizedCarParts } from "../../../utils/splitCarWheels";
import { getTerrainHeight } from "../../../world/terrainUtils";
import { StylizedCharacterMesh } from "../parts/Character";

// ---------- Easy 1-Line Orientation & Closed-Roof Avatar Tweaks ----------
const CAR_MODEL_PATH = "/models/car.glb";
const CAR_MODEL_ROT_Y = Math.PI; // Jeep grille & headlights face forward (-Z)
const TARGET_CAR_LENGTH = 4.4;
const HIDE_AVATAR_INSIDE_CAR = true; // Closed-roof SUV: prevent clipping through roof
const DRIVER_SEAT_OFFSET: [number, number, number] = [-0.45, 0.72, 0.15];
const PASSENGER_SEAT_OFFSET: [number, number, number] = [0.45, 0.72, 0.15];

const MAX_CAR_SPEED = 11.8; // Scenic unhurried SUV cruise across the grand ~1,774u island road trip
const MAX_REVERSE_SPEED = -5.5;
const CAR_ACCEL = 11.0;
const CAR_DRAG = 2.8;
const CAR_TURN_RATE = 2.0;
const CAR_SEND_MS = 50; // ~20Hz

class CarErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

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
    <group position={position} scale={0.76}>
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

function RoofNameplate({
  name,
  color,
  xOffset,
}: {
  name: string;
  color: string;
  xOffset: number;
}) {
  const photoMode = useBoatStore((state) => state.photoMode);
  if (photoMode) return null;
  return (
    <Html
      position={[xOffset, 2.18, 0]}
      center
      style={{ pointerEvents: "none", userSelect: "none" }}
    >
      <div
        style={{
          padding: "2px 8px",
          borderRadius: 999,
          background: "rgba(15, 23, 42, 0.78)",
          border: `1px solid ${color}`,
          color: "#f8fafc",
          fontSize: 11,
          fontWeight: 600,
          whiteSpace: "nowrap",
          boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
        }}
      >
        {name}
      </div>
    </Html>
  );
}

/**
 * Loads /models/car.glb, extracts the 4 real connected-component wheels out of
 * the merged Jeep Renegade mesh, and animates 4-wheel spin + front steering pivot!
 */
function CarGLBBody({
  wheelSpinRef,
  wheelSteerRef,
}: {
  wheelSpinRef: RefObject<number>;
  wheelSteerRef: RefObject<number>;
}) {
  const gltf = useGLTF(CAR_MODEL_PATH, true);
  const bodyMeshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const wheelPivotRefs = useRef<(THREE.Group | null)[]>([]);
  const wheelMeshRefs = useRef<(THREE.Mesh | null)[]>([]);

  const parts = useMemo(
    () => extractNormalizedCarParts(gltf.scene, TARGET_CAR_LENGTH, CAR_MODEL_ROT_Y),
    [gltf.scene]
  );

  useEffect(() => {
    return () => {
      for (const bm of parts.bodyMeshes) {
        bm.geometry.dispose();
        bm.material.dispose();
      }
      for (const w of parts.wheels) {
        w.geometry.dispose();
        w.material.dispose();
      }
    };
  }, [parts]);

  useFrame((_, delta) => {
    const spin = wheelSpinRef.current;
    const steer = wheelSteerRef.current;
    const raining = useBoatStore.getState().isRaining;
    const alpha = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    const targetRough = raining ? 0.15 : 0.42;
    const targetEnv = raining ? 1.5 : 0.8;

    for (let i = 0; i < bodyMeshRefs.current.length; i++) {
      const bm = bodyMeshRefs.current[i];
      const std = bm?.material as THREE.MeshStandardMaterial | undefined;
      if (std?.isMeshStandardMaterial) {
        std.roughness += (targetRough - std.roughness) * alpha;
        std.envMapIntensity += (targetEnv - std.envMapIntensity) * alpha;
      }
    }

    for (let i = 0; i < parts.wheels.length; i++) {
      const w = parts.wheels[i];
      const pivot = wheelPivotRefs.current[i];
      const mesh = wheelMeshRefs.current[i];
      if (pivot && w.isFront) {
        pivot.rotation.y = steer;
      }
      if (mesh) {
        mesh.rotation.x = spin;
      }
    }
  });

  return (
    <group>
      {/* Normalized car body + glass */}
      {parts.bodyMeshes.map((bm, i) => (
        <mesh
          key={bm.key}
          ref={(el) => {
            bodyMeshRefs.current[i] = el;
          }}
          geometry={bm.geometry}
          material={bm.material}
          castShadow={bm.castShadow}
          receiveShadow
          frustumCulled
        />
      ))}

      {/* 4 animated extracted wheels centered precisely on their real axle hubs! */}
      {parts.wheels.map((w, i) => (
        <group
          key={w.key}
          ref={(el) => {
            wheelPivotRefs.current[i] = el;
          }}
          position={w.hub}
        >
          <mesh
            ref={(el) => {
              wheelMeshRefs.current[i] = el;
            }}
            geometry={w.geometry}
            material={w.material}
            castShadow
            receiveShadow
          />
        </group>
      ))}
    </group>
  );
}

function SimpleFallbackSUV() {
  return (
    <group>
      <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.0, 0.72, 4.2]} />
        <meshStandardMaterial color="#d97706" roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.38, 0.25]} castShadow>
        <boxGeometry args={[1.82, 0.65, 2.3]} />
        <meshStandardMaterial color="#b45309" roughness={0.48} />
      </mesh>
    </group>
  );
}

/**
 * Closed-roof Jeep Renegade SUV (/models/car.glb) for HUB_FOREST with
 * extracted rolling/steering tires, suspension pitch/roll, headlights/taillights,
 * roof nameplates, arcade physics, and 20Hz Socket.io sync.
 */
export default function HubCar() {
  const carRef = useRef<THREE.Group>(null);
  const chassisRef = useRef<THREE.Group>(null);
  const tailMatRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const wheelSpinRef = useRef(0);
  const wheelSteerRef = useRef(0);
  const pitchRef = useRef(0);
  const rollRef = useRef(0);
  const prevSpeedRef = useRef(0);
  const lastEmitRef = useRef(0);

  const carState = useMultiplayerStore((state) => state.carState);
  const players = useMultiplayerStore((state) => state.players);
  const selfId = useMultiplayerStore((state) => state.selfId);
  const hubMode = useBoatStore((state) => state.hubMode);

  const driverSnap = carState.driverId ? players[carState.driverId] : null;
  const passengerSnap = carState.passengerId ? players[carState.passengerId] : null;

  const driverColor =
    driverSnap?.color ??
    (hubMode === "CAR_DRIVER"
      ? (selfId && players[selfId]?.color) || "#2a9d8f"
      : null);
  const passengerColor =
    passengerSnap?.color ??
    (hubMode === "CAR_PASSENGER"
      ? (selfId && players[selfId]?.color) || "#e76f51"
      : null);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useBoatStore.getState();
    const mp = useMultiplayerStore.getState();
    const mapData = useForestMapStore.getState().mapData;
    const halfBound = mapData.terrain.size / 2 - 8;

    const isLocalDriver = store.hubMode === "CAR_DRIVER";
    const remoteDriverActive =
      mp.status === "connected" &&
      mp.carState.driverId !== null &&
      mp.carState.driverId !== mp.selfId;

    let throttle = 0;

    if (isLocalDriver) {
      const steer = getSteerInput();
      throttle = getThrottleInput();

      // Sample incline slope drag (slightly slower uphill, smooth coasting downhill!)
      const sinR = Math.sin(carPhysics.rotY);
      const cosR = Math.cos(carPhysics.rotY);
      const hFront = getTerrainHeight(carPhysics.x - sinR * 1.4, carPhysics.z - cosR * 1.4, mapData);
      const hBack = getTerrainHeight(carPhysics.x + sinR * 1.4, carPhysics.z + cosR * 1.4, mapData);
      const slope = (hFront - hBack) / 2.8;

      if (throttle !== 0) {
        carPhysics.speed += throttle * CAR_ACCEL * dt;
      } else {
        carPhysics.speed = damp(carPhysics.speed, 0, CAR_DRAG, dt);
        if (Math.abs(carPhysics.speed) < 0.05) carPhysics.speed = 0;
      }
      // Natural gravity influence along hill incline
      carPhysics.speed -= slope * 4.2 * dt;
      carPhysics.speed = Math.max(
        MAX_REVERSE_SPEED,
        Math.min(MAX_CAR_SPEED, carPhysics.speed)
      );

      const speedFactor = Math.min(1, Math.abs(carPhysics.speed) / 3.0);
      const dirSign = carPhysics.speed >= -0.05 ? 1 : -1;
      carPhysics.rotY += -steer * CAR_TURN_RATE * speedFactor * dirSign * dt;
      carPhysics.steerAngle = damp(carPhysics.steerAngle, -steer * 0.45, 10, dt);

      carPhysics.x = Math.max(-halfBound, Math.min(halfBound, carPhysics.x - Math.sin(carPhysics.rotY) * carPhysics.speed * dt));
      carPhysics.z = Math.max(-halfBound, Math.min(halfBound, carPhysics.z - Math.cos(carPhysics.rotY) * carPhysics.speed * dt));

      // 4-wheel corner terrain height sampling for realistic climbing pitch & roll!
      const s = Math.sin(carPhysics.rotY);
      const c = Math.cos(carPhysics.rotY);
      const hw = 0.85;
      const hl = 1.45;
      const hFL = getTerrainHeight(carPhysics.x - s * hl - c * hw, carPhysics.z - c * hl + s * hw, mapData);
      const hFR = getTerrainHeight(carPhysics.x - s * hl + c * hw, carPhysics.z - c * hl - s * hw, mapData);
      const hRL = getTerrainHeight(carPhysics.x + s * hl - c * hw, carPhysics.z + c * hl + s * hw, mapData);
      const hRR = getTerrainHeight(carPhysics.x + s * hl + c * hw, carPhysics.z + c * hl - s * hw, mapData);

      const targetY = (hFL + hFR + hRL + hRR) / 4;
      const targetSlopePitch = Math.atan2((hFL + hFR - hRL - hRR) / 2, hl * 2);
      const targetSlopeRoll = Math.atan2((hFL + hRL - hFR - hRR) / 2, hw * 2);

      carPhysics.y = damp(carPhysics.y, targetY, 14, dt);
      carPhysics.pitch = damp(carPhysics.pitch, targetSlopePitch, 10, dt);
      carPhysics.roll = damp(carPhysics.roll, targetSlopeRoll, 10, dt);

      remoteCarRef.x = carPhysics.x;
      remoteCarRef.y = carPhysics.y;
      remoteCarRef.z = carPhysics.z;
      remoteCarRef.rotY = carPhysics.rotY;
      remoteCarRef.pitch = carPhysics.pitch;
      remoteCarRef.roll = carPhysics.roll;
      remoteCarRef.speed = carPhysics.speed;
      remoteCarRef.steerAngle = carPhysics.steerAngle;

      if (mp.status === "connected") {
        const now = performance.now();
        if (now - lastEmitRef.current >= CAR_SEND_MS) {
          lastEmitRef.current = now;
          emitCarTransform({
            x: carPhysics.x,
            y: carPhysics.y,
            z: carPhysics.z,
            rotY: carPhysics.rotY,
            pitch: carPhysics.pitch,
            roll: carPhysics.roll,
            speed: carPhysics.speed,
            steerAngle: carPhysics.steerAngle,
          });
        }
      }
    } else if (remoteDriverActive) {
      const a = 1 - Math.exp(-10 * dt);
      carPhysics.x += (remoteCarRef.x - carPhysics.x) * a;
      carPhysics.y += (remoteCarRef.y - carPhysics.y) * a;
      carPhysics.z += (remoteCarRef.z - carPhysics.z) * a;
      carPhysics.rotY = dampAngle(carPhysics.rotY, remoteCarRef.rotY, 10, dt);
      carPhysics.pitch = damp(carPhysics.pitch, remoteCarRef.pitch, 10, dt);
      carPhysics.roll = damp(carPhysics.roll, remoteCarRef.roll, 10, dt);
      carPhysics.speed += (remoteCarRef.speed - carPhysics.speed) * a;
      carPhysics.steerAngle = damp(carPhysics.steerAngle, remoteCarRef.steerAngle, 10, dt);
    } else {
      carPhysics.speed = damp(carPhysics.speed, 0, CAR_DRAG * 1.4, dt);
      carPhysics.steerAngle = damp(carPhysics.steerAngle, 0, 8, dt);
      carPhysics.y = damp(carPhysics.y, getTerrainHeight(carPhysics.x, carPhysics.z, mapData), 10, dt);
    }

    // Real 4-wheel rolling spin (forward -Z means negative rotation.x!) + front steering pivot
    carPhysics.wheelSpin -= carPhysics.speed * dt * 2.55;
    wheelSpinRef.current = carPhysics.wheelSpin;
    wheelSteerRef.current = carPhysics.steerAngle;

    // Gentle suspension pitch (accel/brake) and body roll (cornering) layered on hill slope
    const accel = (carPhysics.speed - prevSpeedRef.current) / Math.max(dt, 0.001);
    prevSpeedRef.current = carPhysics.speed;
    const suspPitch = Math.max(-0.045, Math.min(0.045, accel * 0.0032));
    const speedNorm = Math.min(1, Math.abs(carPhysics.speed) / MAX_CAR_SPEED);
    const suspRoll = -carPhysics.steerAngle * 0.14 * speedNorm;
    pitchRef.current = damp(pitchRef.current, suspPitch, 7, dt);
    rollRef.current = damp(rollRef.current, suspRoll, 7, dt);

    const isBraking = (isLocalDriver && throttle < 0) || carPhysics.speed < -0.15;
    for (const tm of tailMatRefs.current) {
      if (tm) tm.emissiveIntensity = isBraking ? 3.2 : 1.1;
    }

    if (chassisRef.current) {
      chassisRef.current.rotation.x = carPhysics.pitch + pitchRef.current;
      chassisRef.current.rotation.z = carPhysics.roll + rollRef.current;
    }

    if (carRef.current) {
      carRef.current.position.set(carPhysics.x, carPhysics.y, carPhysics.z);
      carRef.current.rotation.y = carPhysics.rotY;
    }
  });

  return (
    <group ref={carRef} position={[carPhysics.x, 0, carPhysics.z]}>
      <group ref={chassisRef}>
        <CarErrorBoundary fallback={<SimpleFallbackSUV />}>
          <Suspense fallback={<SimpleFallbackSUV />}>
            <CarGLBBody wheelSpinRef={wheelSpinRef} wheelSteerRef={wheelSteerRef} />
          </Suspense>
        </CarErrorBoundary>

        {/* Soft downward-angled additive front headlight beams aligned to bumper height */}
        {([-0.68, 0.68] as const).map((hx) => (
          <group key={`hl-${hx}`} position={[hx, 0.78, -2.18]}>
            <mesh>
              <boxGeometry args={[0.24, 0.12, 0.04]} />
              <meshStandardMaterial
                color="#fff9db"
                emissive="#fde047"
                emissiveIntensity={1.9}
              />
            </mesh>
            <mesh position={[0, -0.36, -3.4]} rotation={[Math.PI / 2 - 0.14, 0, 0]}>
              <coneGeometry args={[1.3, 6.8, 12, 1, true]} />
              <meshBasicMaterial
                color="#fef3c7"
                transparent
                opacity={0.055}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
                side={THREE.DoubleSide}
              />
            </mesh>
          </group>
        ))}
        <pointLight
          position={[0, 0.85, -4.8]}
          color="#fde68a"
          intensity={9}
          distance={13}
          decay={2}
        />

        {/* Subtle glowing red rear brake / tail lights */}
        {([-0.72, 0.72] as const).map((tx, i) => (
          <mesh key={`tl-${tx}`} position={[tx, 0.92, 2.16]}>
            <boxGeometry args={[0.28, 0.14, 0.04]} />
            <meshStandardMaterial
              ref={(el) => {
                tailMatRefs.current[i] = el;
              }}
              color="#ef4444"
              emissive="#dc2626"
              emissiveIntensity={1.1}
            />
          </mesh>
        ))}

        {/* Optional interior seated avatars (hidden by default for closed-roof SUV) */}
        {!HIDE_AVATAR_INSIDE_CAR && driverColor && (
          <SeatedAvatar color={driverColor} position={DRIVER_SEAT_OFFSET} />
        )}
        {!HIDE_AVATAR_INSIDE_CAR && passengerColor && (
          <SeatedAvatar color={passengerColor} position={PASSENGER_SEAT_OFFSET} />
        )}
      </group>

      {driverSnap && (
        <RoofNameplate
          name={driverSnap.name}
          color={driverSnap.color}
          xOffset={passengerSnap ? -0.52 : 0}
        />
      )}
      {passengerSnap && (
        <RoofNameplate
          name={passengerSnap.name}
          color={passengerSnap.color}
          xOffset={driverSnap ? 0.52 : 0}
        />
      )}
    </group>
  );
}

useGLTF.preload(CAR_MODEL_PATH, true);
