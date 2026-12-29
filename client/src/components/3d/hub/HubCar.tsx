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
import { sampleDrivableSurface } from "../../../world/colliderRegistry";
import { resolveObstaclePush } from "../../../world/obstacleColliders";
import { getSurfaceHeight, getTerrainDims, getTerrainHeight, getTerrainNormal } from "../../../world/terrainUtils";
import { WETNESS_UNIFORM } from "../../../world/wetRoadShader";
import { StylizedCharacterMesh } from "../parts/Character";

// Unity-style 4-wheel raycast suspension constants (60Hz fixed-timestep rigid body)
const FIXED_DT = 1 / 60;
const GRAVITY = 14.5;
const SUSP_REST_LEN = 0.48;
const SUSP_MAX_TRAVEL = 0.24;
const SUSP_SPRING_K = 46.0;
const SUSP_DAMPER_C = 9.2; // ~0.94 critical damping -> silky, weighty SUV coil-spring feel
const ARCH_LOCAL_Y = 0.70; // Exact equilibrium: archY - groundY = (0.48 + 0.38) - 0.164 = 0.696 -> carY == groundY!
const WHEEL_MOUNTS: ReadonlyArray<readonly [number, number]> = [
  [-0.79, -1.42], // FL (HubCar local: -X left, -Z front)
  [0.79, -1.42],  // FR (+X right, -Z front)
  [-0.79, 1.20],  // RL (-X left, +Z rear)
  [0.79, 1.20],   // RR (+X right, +Z rear)
];

const CAR_MODEL_PATH = "/models/hero_suv.glb";
// Verified GLB layout: Wheel_FL/FR are at z = +1.42, Wheel_RL/RR at z = -1.20.
// Rotating Math.PI aligns the front bumper with our -Z forward driving vector.
const CAR_MODEL_ROT_Y = Math.PI;
const WHEEL_RADIUS = 0.38;
const HIDE_AVATAR_INSIDE_CAR = true;
const DRIVER_SEAT_OFFSET: [number, number, number] = [-0.45, 0.72, 0.15];
const PASSENGER_SEAT_OFFSET: [number, number, number] = [0.45, 0.72, 0.15];

// Calm Forza Horizon automatic touring pace (~52 km/h max, gradual 4-speed torque curve!)
const MAX_CAR_SPEED = 14.5;
const MAX_REVERSE_SPEED = -5.5;
const CAR_BRAKE = 11.5;
const CAR_DRAG = 1.15;
const CAR_TURN_RATE = 1.95;
const CAR_SEND_MS = 50;

// 4-speed automatic gear bands (m/s) -> smooth gradual pull with gentle upshift dip!
function getAutoGearAccel(speedAbs: number): { gear: number; accel: number } {
  const kmh = speedAbs * 3.6;
  if (kmh < 14) return { gear: 1, accel: 5.4 };
  if (kmh < 28) return { gear: 2, accel: 4.1 };
  if (kmh < 40) return { gear: 3, accel: 2.9 };
  return { gear: 4, accel: 1.95 };
}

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
  wheelBaseY: Record<"fl" | "fr" | "rl" | "rr", number>,
  wheelOffsets: readonly [number, number, number, number],
  steeringWheel: THREE.Object3D | null,
  outlineMeshes: THREE.Mesh[],
  glassMats: THREE.MeshStandardMaterial[],
  headMats: THREE.MeshStandardMaterial[],
  tailMats: THREE.MeshStandardMaterial[],
  bodyMats: THREE.MeshStandardMaterial[],
  spin: number,
  steer: number,
  braking: boolean,
  isDay: boolean,
  isRaining: boolean,
  interiorActive: boolean,
  dt: number
): void {
  const { fl, fr, rl, rr } = wheels;
  const sLerp = 1 - Math.exp(-16 * dt);
  if (fl) {
    fl.rotation.y = steer;
    fl.rotation.x = spin;
    fl.position.y += (wheelBaseY.fl + wheelOffsets[0] - fl.position.y) * sLerp;
  }
  if (fr) {
    fr.rotation.y = steer;
    fr.rotation.x = spin;
    fr.position.y += (wheelBaseY.fr + wheelOffsets[1] - fr.position.y) * sLerp;
  }
  if (rl) {
    rl.rotation.x = spin;
    rl.position.y += (wheelBaseY.rl + wheelOffsets[2] - rl.position.y) * sLerp;
  }
  if (rr) {
    rr.rotation.x = spin;
    rr.position.y += (wheelBaseY.rr + wheelOffsets[3] - rr.position.y) * sLerp;
  }

  // Smoothly rotate rigged RHD Steering_Wheel strictly clamped to [-3.32, +3.32] rad around local Z
  if (steeringWheel) {
    const steerNorm = Math.max(-1, Math.min(1, steer / 0.42));
    const targetSW = THREE.MathUtils.clamp(-steerNorm * 3.32, -3.32, 3.32);
    steeringWheel.rotation.z = THREE.MathUtils.clamp(
      THREE.MathUtils.damp(steeringWheel.rotation.z, targetSW, 10, dt),
      -3.32,
      3.32
    );
  }

  // Hide exterior BackSide ink outline while inside the cabin so zero dark edges clip inward
  for (const h of outlineMeshes) {
    h.visible = !interiorActive;
  }

  // Crystal-clear windshield in RHD interior mode (depthWrite: false avoids Z-fighting!)
  for (const gm of glassMats) {
    const targetOp = interiorActive ? 0.05 : 0.86;
    gm.opacity = targetOp;
    gm.depthWrite = !interiorActive;
    gm.side = interiorActive ? THREE.FrontSide : THREE.DoubleSide;
    gm.color.set(interiorActive ? "#b8dcf2" : "#1d303d");
    gm.envMapIntensity = interiorActive ? 0.12 : 1.35;
  }

  // Tie headlights & taillights to BOTH timeOfDay and continuous wetness (cozy overcast wet pop!)
  const wet = WETNESS_UNIFORM.value;
  const targetHead = isDay ? 1.0 + wet * 1.4 : 4.6;
  const hLerp = 1 - Math.exp(-6 * dt);
  for (const m of headMats) {
    m.emissiveIntensity += (targetHead - m.emissiveIntensity) * hLerp;
  }

  const targetTail = braking ? 4.8 : isDay ? 0.25 + wet * 0.85 : 2.15 + wet * 0.45;
  const tLerp = 1 - Math.exp(-10 * dt);
  for (const m of tailMats) {
    m.emissive.set("#ff2e24"); // Crisp ruby-red taillight glow (overrides grey GLTF factor [0.25])
    m.toneMapped = false;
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
    <mesh position={[0, 0.03, -0.1]} rotation={[-Math.PI / 2, 0, 0]} scale={[2.6, 5.0, 1]} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={tex} transparent opacity={0.36} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  );
}

/**
 * Lightweight Inverted-Hull Anime Ink Outline (BackSide, warm charcoal #242126).
 */
function createInkOutlineMaterial(thickness: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: new THREE.Color("#242126") },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 extruded = position + normalize(normal) * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });
}

function HeroSUVBody({
  wheelSpinRef,
  wheelSteerRef,
  wheelOffsetsRef,
  wheelRadiusRef,
  brakingRef,
}: {
  wheelSpinRef: RefObject<number>;
  wheelSteerRef: RefObject<number>;
  wheelOffsetsRef: RefObject<[number, number, number, number]>;
  wheelRadiusRef: RefObject<number>;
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
    const wheelBaseY: Record<"fl" | "fr" | "rl" | "rr", number> = {
      fl: 0.38,
      fr: 0.38,
      rl: 0.38,
      rr: 0.38,
    };
    let measuredRadius = WHEEL_RADIUS;
    const headlightMats: THREE.MeshStandardMaterial[] = [];
    const taillightMats: THREE.MeshStandardMaterial[] = [];
    const bodyMats: THREE.MeshStandardMaterial[] = [];
    const glassMats: THREE.MeshStandardMaterial[] = [];
    const outlineMeshes: THREE.Mesh[] = [];
    const disposableMats: THREE.Material[] = [];
    const outlineMat = createInkOutlineMaterial(0.013);
    disposableMats.push(outlineMat);
    const outlineTargets: THREE.Mesh[] = [];
    let steeringWheel: THREE.Object3D | null = null;

    clone.traverse((obj) => {
      if (obj.name === "Wheel_FL") {
        obj.rotation.order = "YXZ";
        wheels.fl = obj;
        wheelBaseY.fl = obj.position.y;
        const box = new THREE.Box3().setFromObject(obj);
        if (!box.isEmpty()) {
          measuredRadius = Math.max(0.28, Math.min(0.55, (box.max.y - box.min.y) * 0.5));
        }
      } else if (obj.name === "Wheel_FR") {
        obj.rotation.order = "YXZ";
        wheels.fr = obj;
        wheelBaseY.fr = obj.position.y;
      } else if (obj.name === "Wheel_RL") {
        wheels.rl = obj;
        wheelBaseY.rl = obj.position.y;
      } else if (obj.name === "Wheel_RR") {
        wheels.rr = obj;
        wheelBaseY.rr = obj.position.y;
      } else if (obj.name === "Steering_Wheel") {
        // XYZ intrinsic order: R_x(tilt) * R_z(spin) spins rim cleanly in its own XY plane with zero wobble!
        obj.rotation.order = "XYZ";
        steeringWheel = obj;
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
              std.color.set("#1d303d");
              std.transparent = true;
              std.opacity = 0.86;
              std.roughness = 0.1;
              std.metalness = 0.3;
              std.envMapIntensity = 1.35;
              glassMats.push(std);
            }
          }
          return mat;
        });
        obj.material = Array.isArray(obj.material) ? clonedList : clonedList[0];

        const isGlass = clonedList.some((m) =>
          m.name.toLowerCase().includes("glass")
        );
        const isInterior = obj.name.startsWith("Interior_") || obj.name === "Steering_Wheel";
        const isLightOrPlate = clonedList.some((m) => {
          const ln = m.name.toLowerCase();
          return ln.includes("light") || ln.includes("plate") || ln.includes("headrest");
        });
        obj.castShadow = !isGlass && !isInterior;
        obj.receiveShadow = true;
        obj.frustumCulled = true;

        if (!isGlass && !isInterior && !isLightOrPlate && obj.name.startsWith("SUV_Body")) {
          outlineTargets.push(obj);
        }
      }
    });

    for (const target of outlineTargets) {
      const hull = new THREE.Mesh(target.geometry, outlineMat);
      hull.castShadow = false;
      hull.receiveShadow = false;
      hull.renderOrder = 0;
      target.add(hull);
      outlineMeshes.push(hull);
    }

    return {
      scene: clone,
      wheels,
      wheelBaseY,
      measuredRadius,
      steeringWheel,
      outlineMeshes,
      glassMats,
      headlightMats,
      taillightMats,
      bodyMats,
      disposableMats,
    };
  }, [gltf.scene]);

  const wheelObjsRef = useRef<Record<"fl" | "fr" | "rl" | "rr", THREE.Object3D | null>>({
    fl: null,
    fr: null,
    rl: null,
    rr: null,
  });
  const wheelBaseYRef = useRef<Record<"fl" | "fr" | "rl" | "rr", number>>({
    fl: 0.38,
    fr: 0.38,
    rl: 0.38,
    rr: 0.38,
  });
  const steeringWheelRef = useRef<THREE.Object3D | null>(null);
  const outlineMeshesRef = useRef<THREE.Mesh[]>([]);
  const glassMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const headlightMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const taillightMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const bodyMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  useEffect(() => {
    wheelObjsRef.current = rig.wheels;
    wheelBaseYRef.current = rig.wheelBaseY;
    wheelRadiusRef.current = rig.measuredRadius;
    steeringWheelRef.current = rig.steeringWheel;
    outlineMeshesRef.current = rig.outlineMeshes;
    glassMatsRef.current = rig.glassMats;
    headlightMatsRef.current = rig.headlightMats;
    taillightMatsRef.current = rig.taillightMats;
    bodyMatsRef.current = rig.bodyMats;
    return () => {
      wheelObjsRef.current = { fl: null, fr: null, rl: null, rr: null };
      steeringWheelRef.current = null;
      outlineMeshesRef.current = [];
      glassMatsRef.current = [];
      headlightMatsRef.current = [];
      taillightMatsRef.current = [];
      bodyMatsRef.current = [];
      for (const m of rig.disposableMats) m.dispose();
    };
  }, [rig, wheelRadiusRef]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const st = useBoatStore.getState();
    applySuvRigFrame(
      wheelObjsRef.current,
      wheelBaseYRef.current,
      wheelOffsetsRef.current,
      steeringWheelRef.current,
      outlineMeshesRef.current,
      glassMatsRef.current,
      headlightMatsRef.current,
      taillightMatsRef.current,
      bodyMatsRef.current,
      wheelSpinRef.current,
      wheelSteerRef.current,
      brakingRef.current,
      st.timeOfDay === "day",
      st.isRaining,
      carPhysics.interiorCamActive,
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
  const wheelOffsetsRef = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const wheelRadiusRef = useRef(WHEEL_RADIUS);
  const prevCompRef = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const velYRef = useRef(0);
  const pitchVelRef = useRef(0);
  const rollVelRef = useRef(0);
  const accumRef = useRef(0);
  const hitNormalRef = useRef(new THREE.Vector3(0, 1, 0));
  const brakingRef = useRef(false);
  const pitchRef = useRef(0);
  const rollRef = useRef(0);
  const prevSpeedRef = useRef(0);
  const smoothedAccelRef = useRef(0);
  const steerInputSmoothRef = useRef(0);
  const yawRateRef = useRef(0);
  const lastEmitRef = useRef(0);
  const throttleSmoothRef = useRef(0);
  const lastGearRef = useRef(1);
  const shiftDipRef = useRef(0);
  const eyeWorldRef = useRef(new THREE.Vector3());
  const headLightRef = useRef<THREE.PointLight>(null);
  const brakeLightRef = useRef<THREE.PointLight>(null);
  const chassisQuatRef = useRef(new THREE.Quaternion());
  const headOffsetQuatRef = useRef(new THREE.Quaternion());
  const headEulerRef = useRef(new THREE.Euler(0, 0, 0, "YXZ"));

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

  useFrame((state, delta) => {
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
        // Progressive pedal spool so tapping W glides forward smoothly without lunging
        throttleSmoothRef.current += (throttle - throttleSmoothRef.current) * (1 - Math.exp(-3.2 * dt));
        const { gear, accel } = getAutoGearAccel(Math.abs(carPhysics.speed));
        if (gear > lastGearRef.current) {
          shiftDipRef.current = 0.18; // Subtle 180ms automatic upshift torque dip
        }
        lastGearRef.current = gear;
        if (shiftDipRef.current > 0) shiftDipRef.current = Math.max(0, shiftDipRef.current - dt);
        const shiftFactor = shiftDipRef.current > 0 ? 0.35 : 1.0;
        const topFade = Math.max(0, 1.0 - Math.pow(Math.max(0, carPhysics.speed) / MAX_CAR_SPEED, 2.1));
        carPhysics.speed += throttleSmoothRef.current * accel * shiftFactor * (0.28 + 0.72 * topFade) * dt;
      } else if (throttle < 0) {
        throttleSmoothRef.current += (throttle - throttleSmoothRef.current) * (1 - Math.exp(-6.5 * dt));
        const rate = carPhysics.speed > 0.4 ? CAR_BRAKE : 4.2;
        carPhysics.speed += throttleSmoothRef.current * rate * dt;
      } else {
        throttleSmoothRef.current = damp(throttleSmoothRef.current, 0, 5.5, dt);
        carPhysics.speed = damp(carPhysics.speed, 0, CAR_DRAG, dt);
        if (Math.abs(carPhysics.speed) < 0.04) carPhysics.speed = 0;
        if (Math.abs(carPhysics.speed) < 0.5) lastGearRef.current = 1;
      }
      carPhysics.speed -= slope * 2.8 * dt;
      carPhysics.speed = Math.max(
        MAX_REVERSE_SPEED,
        Math.min(MAX_CAR_SPEED, carPhysics.speed)
      );

      const speedAbs = Math.abs(carPhysics.speed);
      const lowSpeedRamp = Math.min(1, speedAbs / 3.4);
      const highSpeedCalm = 1.0 - Math.min(1, speedAbs / MAX_CAR_SPEED) * 0.36;
      const dirSign = carPhysics.speed >= -0.05 ? 1 : -1;

      // Real-car illusion: progressive steering-rack turn-in + self-centering return + yaw angular inertia!
      // Slightly reduced lateral grip on wet asphalt for authentic rainy-road cruising!
      const isWetRoad = useBoatStore.getState().isRaining;
      const wetGrip = isWetRoad ? 0.86 : 1.0;
      const isSteering = Math.abs(steer) > 0.01;
      const rackRate = (isSteering ? 4.6 : 3.8) * (isWetRoad ? 0.88 : 1.0);
      steerInputSmoothRef.current = damp(steerInputSmoothRef.current, -steer, rackRate, dt);
      const targetYawRate =
        steerInputSmoothRef.current * CAR_TURN_RATE * lowSpeedRamp * highSpeedCalm * dirSign * wetGrip;
      yawRateRef.current = damp(yawRateRef.current, targetYawRate, isWetRoad ? 3.1 : 4.2, dt);

      carPhysics.rotY += yawRateRef.current * dt;
      carPhysics.steerAngle = damp(
        carPhysics.steerAngle,
        steerInputSmoothRef.current * 0.42 * highSpeedCalm,
        9.0,
        dt
      );

      carPhysics.x = Math.max(-boundX, Math.min(boundX, carPhysics.x - Math.sin(carPhysics.rotY) * carPhysics.speed * dt));
      carPhysics.z = Math.max(-boundZ, Math.min(boundZ, carPhysics.z - Math.cos(carPhysics.rotY) * carPhysics.speed * dt));

      // 6-Point Horizontal Perimeter Cliff/Hill Collision Check (bumper height ~0.65m, blocks slope > 40°)
      // Slides smoothly along hillsides instead of burying the hood inside steep mountains!
      const sCol = Math.sin(carPhysics.rotY);
      const cCol = Math.cos(carPhysics.rotY);
      const probePts: ReadonlyArray<readonly [number, number]> = [
        [-0.82, -2.15], // front-left
        [0.0,   -2.25], // front-center
        [0.82,  -2.15], // front-right
        [0.0,    2.18], // rear-center
        [-0.98,  0.0],  // left-side
        [0.98,   0.0],  // right-side
      ];
      const probeN = hitNormalRef.current;
      const STEEP_COS = Math.cos((40 * Math.PI) / 180); // ~0.766
      const fwdX = -sCol;
      const fwdZ = -cCol;

      for (let pi = 0; pi < probePts.length; pi++) {
        const [plx, plz] = probePts[pi];
        const px = carPhysics.x + plx * cCol + plz * sCol;
        const pz = carPhysics.z - plx * sCol + plz * cCol;
        const ph = getTerrainHeight(px, pz, mapData);
        getTerrainNormal(px, pz, mapData, probeN);

        const riseAboveBumper = ph - (carPhysics.y + 0.65);
        const isSteepWall = probeN.y < STEEP_COS && ph > carPhysics.y + 0.25;
        if (isSteepWall || riseAboveBumper > 0.22) {
          const hnLen = Math.hypot(probeN.x, probeN.z);
          if (hnLen > 0.001) {
            const nx = probeN.x / hnLen;
            const nz = probeN.z / hnLen;
            const push = Math.min(0.45, Math.max(0.06, riseAboveBumper * 0.45));
            carPhysics.x += nx * push;
            carPhysics.z += nz * push;

            // Remove inward velocity component so the SUV slides naturally along the cliff face
            const vx = fwdX * carPhysics.speed;
            const vz = fwdZ * carPhysics.speed;
            const vn = vx * nx + vz * nz;
            if (vn < 0) {
              carPhysics.speed *= 0.82;
            }
          }
        }
      }

      // Town trunk (0.65m*scale ONLY — never overhead canopy!) & JP boundary wall collisions
      const obsOut = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };
      const axleOffsets: readonly number[] = [-1.18, 1.05]; // front & rear axle centers
      for (let ai = 0; ai < axleOffsets.length; ai++) {
        const az = axleOffsets[ai];
        const ax = carPhysics.x + az * sCol;
        const awz = carPhysics.z + az * cCol;
        resolveObstaclePush(ax, awz, 1.02, obsOut);
        if (obsOut.hit) {
          carPhysics.x += obsOut.x - ax;
          carPhysics.z += obsOut.z - awz;
          const vn = fwdX * carPhysics.speed * obsOut.nx + fwdZ * carPhysics.speed * obsOut.nz;
          if (vn < 0) {
            carPhysics.speed *= 0.62;
          }
        }
      }

      // Fixed-timestep 60Hz Unity-style 4-Wheel Raycast Rigid-Body Suspension (Hooke's law F = k*x + c*v)
      accumRef.current = Math.min(accumRef.current + dt, FIXED_DT * 4);
      const wRadius = wheelRadiusRef.current;
      const sinY = Math.sin(carPhysics.rotY);
      const cosY = Math.cos(carPhysics.rotY);
      const hitNorm = hitNormalRef.current;

      while (accumRef.current >= FIXED_DT) {
        accumRef.current -= FIXED_DT;
        let totalUpForce = 0;
        let pitchTorque = 0;
        let rollTorque = 0;
        let groundedCount = 0;
        let highestFloorClamp = -Infinity;

        for (let wi = 0; wi < 4; wi++) {
          const [lx, lz] = WHEEL_MOUNTS[wi];
          const wx = carPhysics.x + lx * cosY + lz * sinY;
          const wz = carPhysics.z - lx * sinY + lz * cosY;
          // Local arch height taking current chassis pitch & roll into account
          const archY =
            carPhysics.y +
            ARCH_LOCAL_Y +
            lz * Math.sin(-carPhysics.pitch) +
            lx * Math.sin(carPhysics.roll);

          const maxRay = SUSP_REST_LEN + wRadius + 1.2;
          const fallbackY = getSurfaceHeight(wx, wz, mapData);
          const surf = sampleDrivableSurface(wx, wz, archY + 0.55, maxRay + 0.55, fallbackY, hitNorm);
          const groundY = surf.y;

          // Distance from arch mount to ground surface
          const distFromArch = archY - groundY;
          const restContactDist = SUSP_REST_LEN + wRadius;
          const rawComp = restContactDist - distFromArch;

          if (surf.hit && rawComp >= 0) {
            const comp = Math.min(SUSP_MAX_TRAVEL + 0.14, rawComp);
            const compVel = (comp - prevCompRef.current[wi]) / FIXED_DT;
            prevCompRef.current[wi] = comp;

            const springF = Math.max(0, SUSP_SPRING_K * comp + SUSP_DAMPER_C * compVel);
            totalUpForce += springF;
            // Pitch torque: front (-lz) pushing up tilts nose up (+rotation.x)
            pitchTorque += -lz * springF * 0.42;
            // Roll torque: left (-lx) pushing up lifts left side (-rotation.z)
            rollTorque += lx * springF * 0.48;
            groundedCount++;

            // Hard bottom-out clamp prevents sinking through bridges or steep terrain seams
            const minBodyY = groundY - 0.18;
            if (minBodyY > highestFloorClamp) highestFloorClamp = minBodyY;

            // Visual wheel offset relative to equilibrium compression (0.164m) -> tires sit flush!
            wheelOffsetsRef.current[wi] = Math.max(-0.14, Math.min(0.18, comp - 0.164));
          } else {
            prevCompRef.current[wi] = 0;
            // Natural wheel droop while airborne!
            wheelOffsetsRef.current[wi] = -0.16;
          }
        }

        // Rigid-body vertical integration (real gravity + airborne arcs + damped spring landing)
        const accelY = totalUpForce * 0.48 - GRAVITY;
        velYRef.current += accelY * FIXED_DT;
        velYRef.current *= groundedCount > 0 ? 0.94 : 0.992;
        carPhysics.y += velYRef.current * FIXED_DT;

        if (highestFloorClamp > -Infinity && carPhysics.y < highestFloorClamp) {
          carPhysics.y = highestFloorClamp;
          if (velYRef.current < 0) velYRef.current *= -0.12;
        }

        // 4-Corner + Center Chassis Floor Depenetration Check (SUV can NEVER sink halfway into hills!)
        const checkCorners: ReadonlyArray<readonly [number, number]> = [
          [-0.85, -1.55],
          [0.85,  -1.55],
          [-0.85,  1.35],
          [0.85,   1.35],
          [0.0,    0.0],
        ];
        let floorLift = -Infinity;
        for (let ci = 0; ci < checkCorners.length; ci++) {
          const [clx, clz] = checkCorners[ci];
          const cx = carPhysics.x + clx * cosY + clz * sinY;
          const cz = carPhysics.z - clx * sinY + clz * cosY;
          const minSafeY = getTerrainHeight(cx, cz, mapData) - 0.10;
          if (minSafeY > floorLift) floorLift = minSafeY;
        }
        if (carPhysics.y < floorLift) {
          carPhysics.y += (floorLift - carPhysics.y) * 0.65;
          if (velYRef.current < 0) velYRef.current = 0;
        }

        // Real angular pitch/roll integration with spring-damper self-stabilization
        pitchVelRef.current += (pitchTorque * 0.085 - carPhysics.pitch * 6.5 - pitchVelRef.current * 4.8) * FIXED_DT;
        rollVelRef.current += (rollTorque * 0.085 - carPhysics.roll * 7.0 - rollVelRef.current * 5.2) * FIXED_DT;
        carPhysics.pitch = Math.max(-0.34, Math.min(0.34, carPhysics.pitch + pitchVelRef.current * FIXED_DT));
        carPhysics.roll = Math.max(-0.28, Math.min(0.28, carPhysics.roll + rollVelRef.current * FIXED_DT));
      }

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
      steerInputSmoothRef.current = damp(steerInputSmoothRef.current, 0, 5.0, dt);
      yawRateRef.current = damp(yawRateRef.current, 0, 5.0, dt);
      carPhysics.speed = damp(carPhysics.speed, 0, CAR_DRAG * 1.4, dt);
      carPhysics.steerAngle = damp(carPhysics.steerAngle, 0, 6.0, dt);
      carPhysics.y = damp(carPhysics.y, getSurfaceHeight(carPhysics.x, carPhysics.z, mapData), 8.0, dt);
    }

    // Because hero_suv.glb is rotated Math.PI on Y, forward travel (+Z in GLB local) rolls by +rotation.x
    carPhysics.wheelSpin += (carPhysics.speed * dt) / wheelRadiusRef.current;
    wheelSpinRef.current = carPhysics.wheelSpin;
    wheelSteerRef.current = carPhysics.steerAngle;
    brakingRef.current = (isLocalDriver && throttle < 0) || carPhysics.speed < -0.15;
    const isTwilightOrNight = store.timeOfDay !== "day";
    const wetVal = WETNESS_UNIFORM.value;
    if (headLightRef.current) {
      const targetHeadInt = isTwilightOrNight ? 11.5 : wetVal * 5.2;
      headLightRef.current.intensity += (targetHeadInt - headLightRef.current.intensity) * (1 - Math.exp(-6 * dt));
    }
    if (brakeLightRef.current) {
      const targetBrakeInt = brakingRef.current ? 6.8 : isTwilightOrNight ? 2.4 : wetVal * 1.6;
      brakeLightRef.current.intensity += (targetBrakeInt - brakeLightRef.current.intensity) * (1 - Math.exp(-12 * dt));
    }

    // Heavily filtered acceleration so frame-time fluctuations never cause chassis shake
    const rawAccel = Math.max(-12, Math.min(12, (carPhysics.speed - prevSpeedRef.current) / Math.max(dt, 0.008)));
    prevSpeedRef.current = carPhysics.speed;
    smoothedAccelRef.current = damp(smoothedAccelRef.current, rawAccel, 5.0, dt);

    const suspPitch = Math.max(-0.036, Math.min(0.036, smoothedAccelRef.current * 0.0032));
    const speedNorm = Math.min(1, Math.abs(carPhysics.speed) / MAX_CAR_SPEED);
    // Natural outer body-roll lean driven by yaw inertia (feels weighty & planted!)
    const suspRoll = -yawRateRef.current * 0.055 * (0.4 + speedNorm * 0.6);
    pitchRef.current = damp(pitchRef.current, suspPitch, 4.5, dt);
    rollRef.current = damp(rollRef.current, suspRoll, 4.2, dt);

    if (chassisRef.current) {
      chassisRef.current.rotation.x = carPhysics.pitch + pitchRef.current;
      chassisRef.current.rotation.z = carPhysics.roll + rollRef.current;
    }

    if (carRef.current) {
      carRef.current.position.set(carPhysics.x, carPhysics.y, carPhysics.z);
      carRef.current.rotation.y = carPhysics.rotY;
    }

    // SAME-TICK LOCKED RHD COCKPIT CAMERA: zero 1-frame vibration relative to dash & Steering_Wheel!
    // Moved back (lz = +0.28, ly = 1.33, pitch = -0.15 rad, FOV = 58°) so the steering wheel,
    // 4-gauge cluster, walnut trim, retro radio, mini pine tree, wipers & yellow hood all read cleanly!
    if (
      carPhysics.interiorCamActive &&
      store.gamePhase === "HUB_FOREST" &&
      store.hubMode !== "ROAMING" &&
      !store.photoMode &&
      !useForestMapStore.getState().editorActive &&
      carRef.current &&
      chassisRef.current
    ) {
      carRef.current.updateMatrixWorld(true);
      const eye = eyeWorldRef.current;
      eye.set(0.36 + carPhysics.cockpitHeadLean, 1.34, 0.28);
      chassisRef.current.localToWorld(eye);

      const qChassis = chassisQuatRef.current;
      chassisRef.current.getWorldQuaternion(qChassis);

      headEulerRef.current.set(
        -0.145,
        carPhysics.cockpitApexYaw + carPhysics.cockpitGlanceYaw,
        0,
        "YXZ"
      );
      headOffsetQuatRef.current.setFromEuler(headEulerRef.current);

      state.camera.position.copy(eye);
      state.camera.quaternion.copy(qChassis).multiply(headOffsetQuatRef.current);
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
              wheelOffsetsRef={wheelOffsetsRef}
              wheelRadiusRef={wheelRadiusRef}
              brakingRef={brakingRef}
            />
          </Suspense>
        </CarErrorBoundary>

        {/* Smooth headlight road spill light driven by both timeOfDay & wetness (zero mount/recompile hitch!) */}
        <pointLight
          ref={headLightRef}
          position={[0, 0.85, -4.8]}
          color="#fde68a"
          intensity={0}
          distance={16}
          decay={2}
        />
        {/* Subtle low ruby-red ground-bounce taillight glow (won't wash out white license plate!) */}
        <pointLight
          ref={brakeLightRef}
          position={[0, 0.42, 2.85]}
          color="#ff2e24"
          intensity={0}
          distance={7.5}
          decay={2}
        />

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
