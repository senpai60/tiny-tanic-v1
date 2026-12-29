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
import { getSurfaceHeight, getTerrainDims } from "../../../world/terrainUtils";
import { StylizedCharacterMesh } from "../parts/Character";

const CAR_MODEL_PATH = "/models/hero_suv.glb";
// Verified GLB layout: Wheel_FL/FR are at z = +1.42, Wheel_RL/RR at z = -1.20.
// Rotating Math.PI aligns the front bumper with our -Z forward driving vector.
const CAR_MODEL_ROT_Y = Math.PI;
const WHEEL_RADIUS = 0.38;
const HIDE_AVATAR_INSIDE_CAR = true;
const DRIVER_SEAT_OFFSET: [number, number, number] = [-0.45, 0.72, 0.15];
const PASSENGER_SEAT_OFFSET: [number, number, number] = [0.45, 0.72, 0.15];

const MAX_CAR_SPEED = 22.0;
const MAX_REVERSE_SPEED = -7.5;
const CAR_ACCEL = 16.5;
const CAR_BRAKE = 26.0;
const CAR_DRAG = 2.1;
const CAR_TURN_RATE = 2.15;
const CAR_SEND_MS = 50;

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
      position={[xOffset, 2.25, 0]}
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

function applySuvRigFrame(
  wheels: Record<"fl" | "fr" | "rl" | "rr", THREE.Object3D | null>,
  headMats: THREE.MeshStandardMaterial[],
  tailMats: THREE.MeshStandardMaterial[],
  bodyMats: THREE.MeshStandardMaterial[],
  spin: number,
  steer: number,
  braking: boolean,
  isDay: boolean,
  isRaining: boolean,
  dt: number
): void {
  const { fl, fr, rl, rr } = wheels;
  if (fl) {
    fl.rotation.y = steer;
    fl.rotation.x = spin;
  }
  if (fr) {
    fr.rotation.y = steer;
    fr.rotation.x = spin;
  }
  if (rl) rl.rotation.x = spin;
  if (rr) rr.rotation.x = spin;

  const targetHead = isDay ? 1.0 : 4.5;
  const hLerp = 1 - Math.exp(-6 * dt);
  for (const m of headMats) {
    m.emissiveIntensity += (targetHead - m.emissiveIntensity) * hLerp;
  }

  const targetTail = braking ? 4.2 : 1.0;
  const tLerp = 1 - Math.exp(-10 * dt);
  for (const m of tailMats) {
    m.emissiveIntensity += (targetTail - m.emissiveIntensity) * tLerp;
  }

  const targetRough = isRaining ? 0.28 : 0.52;
  const rLerp = 1 - Math.exp(-3 * dt);
  for (const m of bodyMats) {
    m.roughness += (targetRough - m.roughness) * rLerp;
  }
}

/**
 * Loads /models/hero_suv.glb, wires Wheel_FL/FR/RL/RR (rotation.order = 'YXZ'
 * on front steering wheels), and drives Mat_Headlights / Mat_Taillights emissives.
 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, "rgba(10, 24, 54, 0.62)");
    grad.addColorStop(0.55, "rgba(14, 34, 72, 0.34)");
    grad.addColorStop(1, "rgba(14, 34, 72, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function ContactShadowPlane() {
  const tex = useMemo(() => createContactShadowTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh position={[0, 0.03, -0.1]} rotation={[-Math.PI / 2, 0, 0]} scale={[2.7, 5.2, 1]} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={tex} transparent opacity={0.9} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  );
}

function HeroSUVBody({
  wheelSpinRef,
  wheelSteerRef,
  brakingRef,
}: {
  wheelSpinRef: RefObject<number>;
  wheelSteerRef: RefObject<number>;
  brakingRef: RefObject<boolean>;
}) {
  const gltf = useGLTF(CAR_MODEL_PATH, true);

  const rig = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const wheels: Record<"fl" | "fr" | "rl" | "rr", THREE.Object3D | null> = {
      fl: null,
      fr: null,
      rl: null,
      rr: null,
    };
    const headlightMats: THREE.MeshStandardMaterial[] = [];
    const taillightMats: THREE.MeshStandardMaterial[] = [];
    const bodyMats: THREE.MeshStandardMaterial[] = [];
    const disposableMats: THREE.Material[] = [];

    clone.traverse((obj) => {
      if (obj.name === "Wheel_FL") {
        obj.rotation.order = "YXZ";
        wheels.fl = obj;
      } else if (obj.name === "Wheel_FR") {
        obj.rotation.order = "YXZ";
        wheels.fr = obj;
      } else if (obj.name === "Wheel_RL") {
        wheels.rl = obj;
      } else if (obj.name === "Wheel_RR") {
        wheels.rr = obj;
      }

      if (obj instanceof THREE.Mesh) {
        const rawList = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedList = rawList.map((raw) => {
          const mat = raw.clone();
          disposableMats.push(mat);
          const std = mat as THREE.MeshStandardMaterial;
          if (std.isMeshStandardMaterial) {
            if (std.name === "Mat_Headlights") {
              headlightMats.push(std);
            } else if (std.name === "Mat_Taillights") {
              taillightMats.push(std);
            } else if (std.name === "Mat_Body_Ghibli") {
              std.envMapIntensity = 0.72;
              bodyMats.push(std);
            } else if (std.name === "Mat_Car_Glass" || std.name.toLowerCase().includes("glass")) {
              std.roughness = 0.06;
              std.metalness = 0.45;
              std.envMapIntensity = 1.45;
            }
          }
          return mat;
        });
        obj.material = Array.isArray(obj.material) ? clonedList : clonedList[0];

        const isGlass = clonedList.some((m) =>
          m.name.toLowerCase().includes("glass")
        );
        obj.castShadow = !isGlass;
        obj.receiveShadow = true;
        obj.frustumCulled = true;
      }
    });

    return { scene: clone, wheels, headlightMats, taillightMats, bodyMats, disposableMats };
  }, [gltf.scene]);

  const wheelObjsRef = useRef<Record<"fl" | "fr" | "rl" | "rr", THREE.Object3D | null>>({
    fl: null,
    fr: null,
    rl: null,
    rr: null,
  });
  const headlightMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const taillightMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const bodyMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  useEffect(() => {
    wheelObjsRef.current = rig.wheels;
    headlightMatsRef.current = rig.headlightMats;
    taillightMatsRef.current = rig.taillightMats;
    bodyMatsRef.current = rig.bodyMats;
    return () => {
      wheelObjsRef.current = { fl: null, fr: null, rl: null, rr: null };
      headlightMatsRef.current = [];
      taillightMatsRef.current = [];
      bodyMatsRef.current = [];
      for (const m of rig.disposableMats) m.dispose();
    };
  }, [rig]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const st = useBoatStore.getState();
    applySuvRigFrame(
      wheelObjsRef.current,
      headlightMatsRef.current,
      taillightMatsRef.current,
      bodyMatsRef.current,
      wheelSpinRef.current,
      wheelSteerRef.current,
      brakingRef.current,
      st.timeOfDay === "day",
      st.isRaining,
      dt
    );
  });

  return (
    <group rotation={[0, CAR_MODEL_ROT_Y, 0]}>
      <primitive object={rig.scene} />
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

export default function HubCar() {
  const carRef = useRef<THREE.Group>(null);
  const chassisRef = useRef<THREE.Group>(null);
  const wheelSpinRef = useRef(0);
  const wheelSteerRef = useRef(0);
  const brakingRef = useRef(false);
  const pitchRef = useRef(0);
  const rollRef = useRef(0);
  const prevSpeedRef = useRef(0);
  const lastEmitRef = useRef(0);

  const carState = useMultiplayerStore((state) => state.carState);
  const players = useMultiplayerStore((state) => state.players);
  const selfId = useMultiplayerStore((state) => state.selfId);
  const hubMode = useBoatStore((state) => state.hubMode);
  const isNightOrSunset = useBoatStore((state) => state.timeOfDay !== "day");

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
    const { halfX, halfZ } = getTerrainDims(mapData);
    const boundX = halfX - 10;
    const boundZ = halfZ - 10;

    const isLocalDriver = store.hubMode === "CAR_DRIVER";
    const remoteDriverActive =
      mp.status === "connected" &&
      mp.carState.driverId !== null &&
      mp.carState.driverId !== mp.selfId;

    let throttle = 0;

    if (isLocalDriver) {
      const steer = getSteerInput();
      throttle = getThrottleInput();

      const sinR = Math.sin(carPhysics.rotY);
      const cosR = Math.cos(carPhysics.rotY);
      const hFront = getSurfaceHeight(carPhysics.x - sinR * 1.4, carPhysics.z - cosR * 1.4, mapData);
      const hBack = getSurfaceHeight(carPhysics.x + sinR * 1.4, carPhysics.z + cosR * 1.4, mapData);
      const slope = (hFront - hBack) / 2.8;

      if (throttle > 0) {
        const curve = 1.0 - Math.pow(Math.max(0, carPhysics.speed) / MAX_CAR_SPEED, 1.5) * 0.45;
        carPhysics.speed += throttle * CAR_ACCEL * curve * dt;
      } else if (throttle < 0) {
        const rate = carPhysics.speed > 0.5 ? CAR_BRAKE : CAR_ACCEL * 0.72;
        carPhysics.speed += throttle * rate * dt;
      } else {
        carPhysics.speed = damp(carPhysics.speed, 0, CAR_DRAG, dt);
        if (Math.abs(carPhysics.speed) < 0.05) carPhysics.speed = 0;
      }
      carPhysics.speed -= slope * 4.0 * dt;
      carPhysics.speed = Math.max(
        MAX_REVERSE_SPEED,
        Math.min(MAX_CAR_SPEED, carPhysics.speed)
      );

      const speedAbs = Math.abs(carPhysics.speed);
      const lowSpeedRamp = Math.min(1, speedAbs / 2.8);
      const highSpeedCalm = 1.0 - Math.min(1, speedAbs / MAX_CAR_SPEED) * 0.34;
      const dirSign = carPhysics.speed >= -0.05 ? 1 : -1;
      carPhysics.rotY += -steer * CAR_TURN_RATE * lowSpeedRamp * highSpeedCalm * dirSign * dt;
      carPhysics.steerAngle = damp(carPhysics.steerAngle, -steer * 0.42 * highSpeedCalm, 11, dt);

      carPhysics.x = Math.max(-boundX, Math.min(boundX, carPhysics.x - Math.sin(carPhysics.rotY) * carPhysics.speed * dt));
      carPhysics.z = Math.max(-boundZ, Math.min(boundZ, carPhysics.z - Math.cos(carPhysics.rotY) * carPhysics.speed * dt));

      const s = Math.sin(carPhysics.rotY);
      const c = Math.cos(carPhysics.rotY);
      const hw = 0.8;
      const hl = 1.32;
      const hFL = getSurfaceHeight(carPhysics.x - s * hl - c * hw, carPhysics.z - c * hl + s * hw, mapData);
      const hFR = getSurfaceHeight(carPhysics.x - s * hl + c * hw, carPhysics.z - c * hl - s * hw, mapData);
      const hRL = getSurfaceHeight(carPhysics.x + s * hl - c * hw, carPhysics.z + c * hl + s * hw, mapData);
      const hRR = getSurfaceHeight(carPhysics.x + s * hl + c * hw, carPhysics.z + c * hl - s * hw, mapData);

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
      carPhysics.y = damp(carPhysics.y, getSurfaceHeight(carPhysics.x, carPhysics.z, mapData), 10, dt);
    }

    // Because hero_suv.glb is rotated Math.PI on Y, forward travel (+Z in GLB local) rolls by +rotation.x
    carPhysics.wheelSpin += (carPhysics.speed * dt) / WHEEL_RADIUS;
    wheelSpinRef.current = carPhysics.wheelSpin;
    wheelSteerRef.current = carPhysics.steerAngle;
    brakingRef.current = (isLocalDriver && throttle < 0) || carPhysics.speed < -0.15;

    const accel = (carPhysics.speed - prevSpeedRef.current) / Math.max(dt, 0.001);
    prevSpeedRef.current = carPhysics.speed;
    const suspPitch = Math.max(-0.045, Math.min(0.045, accel * 0.0032));
    const speedNorm = Math.min(1, Math.abs(carPhysics.speed) / MAX_CAR_SPEED);
    const suspRoll = -carPhysics.steerAngle * 0.14 * speedNorm;
    pitchRef.current = damp(pitchRef.current, suspPitch, 7, dt);
    rollRef.current = damp(rollRef.current, suspRoll, 7, dt);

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
      <ContactShadowPlane />
      <group ref={chassisRef}>
        <CarErrorBoundary fallback={<SimpleFallbackSUV />}>
          <Suspense fallback={<SimpleFallbackSUV />}>
            <HeroSUVBody
              wheelSpinRef={wheelSpinRef}
              wheelSteerRef={wheelSteerRef}
              brakingRef={brakingRef}
            />
          </Suspense>
        </CarErrorBoundary>

        {/* Subtle headlight road spill light active at twilight/night */}
        {isNightOrSunset && (
          <pointLight
            position={[0, 0.85, -4.8]}
            color="#fde68a"
            intensity={11}
            distance={16}
            decay={2}
          />
        )}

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
