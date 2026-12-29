import { Suspense, useEffect, useRef } from "react";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation } from "@react-three/postprocessing";
import type { ComponentRef } from "react";
import * as THREE from "three";
import { boatPhysics } from "../../store/boatInput";
import { useBuilderToolStore } from "../../store/builderToolState";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import { useForestMapStore } from "../../store/useForestMapStore";
import { getSurfaceHeight } from "../../world/terrainUtils";
import { dampAngle } from "../../utils/math";
import Boat from "./Boat";
import ForestHub from "./hub/ForestHub";
import HubCar from "./hub/HubCar";
import HubPlayer from "./hub/HubPlayer";
import RainSystem from "./RainSystem";
import SkyLanterns from "./SkyLanterns";
import World from "./World";

// Lower, closer water-level helm camera looking slightly upward so towering cliffs feel massive
const HELM_CAM_Y = 2.02;
const HELM_CAM_Z = 5.45;
const HELM_LOOK_Y = 1.92;
const HELM_LOOK_Z = -6.5;

function CameraRig() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const photoMode = useBoatStore((state) => state.photoMode);
  const editorActive = useForestMapStore((state) => state.editorActive);
  const isDriving = useBoatStore(
    (state) => state.gamePhase === "RIVER_VOYAGE" && state.playerMode === "DRIVING"
  );
  const isDraggingWindow = useBuilderToolStore((state) => state.isDraggingWindow);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const swayRef = useRef(0);
  const camYawRef = useRef(carPhysics.rotY);
  const camDistRef = useRef(6.8);
  const camFovRef = useRef(46);
  const camModeRef = useRef<0 | 1 | 2>(0); // 0 = Close Chase, 1 = Far Chase, 2 = RHD Cockpit Interior
  const wasInCarRef = useRef(false);
  const apexYawRef = useRef(0);
  const headLeanRef = useRef(0);
  const glanceYawRef = useRef(0);
  const glanceTargetRef = useRef(0);
  const glanceIdleRef = useRef(0);
  const glanceKeysRef = useRef({ left: false, right: false });
  const { camera, gl } = useThree();
  const desiredPosRef = useRef(new THREE.Vector3());
  const desiredLookRef = useRef(new THREE.Vector3());
  const lookTargetRef = useRef(new THREE.Vector3(0, 1.35, -0.3));

  // Cycle Forza Horizon & RHD Cockpit camera views with [C] key; Q/E glance left/right in cockpit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable)
      ) {
        return;
      }
      if (!e.repeat && (e.code === "KeyC" || e.key === "c" || e.key === "C")) {
        const st = useBoatStore.getState();
        if (st.gamePhase === "HUB_FOREST" && st.hubMode !== "ROAMING") {
          camModeRef.current = ((camModeRef.current + 1) % 3) as 0 | 1 | 2;
        }
      } else if (e.code === "KeyQ") {
        glanceKeysRef.current.left = true;
      } else if (e.code === "KeyE") {
        glanceKeysRef.current.right = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "KeyQ") glanceKeysRef.current.left = false;
      else if (e.code === "KeyE") glanceKeysRef.current.right = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  // Smooth click/touch drag-to-orbit (on-foot) OR ±45° free cabin glance (RHD cockpit interior cam)
  useEffect(() => {
    const dom = gl.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      const store = useBoatStore.getState();
      if (useForestMapStore.getState().editorActive || store.photoMode || store.gamePhase !== "HUB_FOREST") return;
      if (store.hubMode === "ROAMING" || camModeRef.current === 2) {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
      }
    };

    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const store = useBoatStore.getState();
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (store.hubMode !== "ROAMING" && camModeRef.current === 2) {
        glanceTargetRef.current = THREE.MathUtils.clamp(
          glanceTargetRef.current - dx * 0.006,
          -0.785,
          0.785
        );
        glanceIdleRef.current = 0;
        return;
      }
      hubPlayerState.camYaw -= dx * 0.0065;
      hubPlayerState.camPitch = Math.max(
        0.22,
        Math.min(0.95, hubPlayerState.camPitch + dy * 0.005)
      );
    };

    const onUp = () => {
      dragging = false;
    };

    dom.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      dom.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [gl]);

  useEffect(() => {
    if (photoMode && controlsRef.current) {
      if (gamePhase === "HUB_FOREST") {
        const inCar = useBoatStore.getState().hubMode !== "ROAMING";
        const tx = inCar ? carPhysics.x : hubPlayerState.x;
        const tz = inCar ? carPhysics.z : hubPlayerState.z;
        controlsRef.current.target.set(tx, 1.3, tz);
      } else {
        controlsRef.current.target.set(0, 1.6, 0);
      }
      controlsRef.current.update();
      return;
    }
    if (gamePhase !== "HUB_FOREST" && !isDriving && controlsRef.current) {
      swayRef.current = 0;
      const targetY = gamePhase === "BOAT_BUILDER" ? 1.8 : 1.35;
      controlsRef.current.target.set(0, targetY, 0);
      if (gamePhase === "BOAT_BUILDER") {
        camera.position.set(7.6, 5.6, 8.8);
      }
      controlsRef.current.update();
    }
  }, [photoMode, isDriving, gamePhase, camera]);

  useFrame((state, delta) => {
    const store = useBoatStore.getState();
    if (store.photoMode || useForestMapStore.getState().editorActive) return;
    const dt = Math.min(delta, 0.05);
    const cam = state.camera;
    const desiredPos = desiredPosRef.current;
    const desiredLook = desiredLookRef.current;
    const lookTarget = lookTargetRef.current;

    if (store.gamePhase === "HUB_FOREST") {
      const inCar = store.hubMode !== "ROAMING";
      const mapData = useForestMapStore.getState().mapData;
      const persp = cam as THREE.PerspectiveCamera;

      if (inCar) {
        if (!wasInCarRef.current) {
          camYawRef.current = carPhysics.rotY;
          wasInCarRef.current = true;
        }

        const speedAbs = Math.abs(carPhysics.speed);
        const speedNorm = Math.min(1, speedAbs / 14.5);
        const mode = camModeRef.current;

        // Calm, paced Forza Horizon spring-lagged heading yaw (silky cornering!)
        const yawRate = mode === 2 ? 12.0 : mode === 0 ? 4.2 : 3.6;
        camYawRef.current = dampAngle(camYawRef.current, carPhysics.rotY, yawRate, dt);
        const sinC = Math.sin(camYawRef.current);
        const cosC = Math.cos(camYawRef.current);
        const sinCar = Math.sin(carPhysics.rotY);
        const cosCar = Math.cos(carPhysics.rotY);

        // Relaxed, gradual speed pullback for cinematic exploration
        const baseDist = mode === 0 ? 5.45 : 7.9;
        const targetDist = baseDist + speedNorm * (mode === 0 ? 0.95 : 1.25);
        camDistRef.current += (targetDist - camDistRef.current) * (1 - Math.exp(-3.4 * dt));

        // Wide, calm Forza Horizon FOV sweep with subtle speed-linked breathing in chase views
        const fovBreath = Math.sin(state.clock.elapsedTime * 1.4) * 0.52 * speedNorm;
        const targetFov =
          mode === 2
            ? 58
            : mode === 0
              ? 54 + speedNorm * 7 + fovBreath
              : 52 + speedNorm * 6 + fovBreath * 0.8;
        camFovRef.current += (targetFov - camFovRef.current) * (1 - Math.exp(-3.2 * dt));
        if (persp.isPerspectiveCamera && Math.abs(persp.fov - camFovRef.current) > 0.04) {
          persp.fov = camFovRef.current;
          persp.updateProjectionMatrix();
        }

        if (mode === 2) {
          // Compute smooth look-to-apex & glance offsets ONLY here; HubCar applies camera position &
          // quaternion in the EXACT SAME tick right after moving chassisRef -> ZERO 1-frame jitter!
          carPhysics.interiorCamActive = true;

          const steerNorm = THREE.MathUtils.clamp(carPhysics.steerAngle / 0.42, -1, 1);
          const apexScale = Math.min(1, 0.42 + speedNorm * 0.72);
          const targetApex =
            steerNorm >= 0
              ? steerNorm * 0.34 * apexScale // +19.5° left turn look-in
              : steerNorm * 0.24 * apexScale; // -13.8° right turn look-in
          apexYawRef.current = THREE.MathUtils.damp(apexYawRef.current, targetApex, 3.8, dt);

          const targetLean = steerNorm >= 0 ? -steerNorm * 0.06 * apexScale : -steerNorm * 0.03 * apexScale;
          headLeanRef.current = THREE.MathUtils.damp(headLeanRef.current, targetLean, 4.0, dt);

          if (glanceKeysRef.current.left || glanceKeysRef.current.right) {
            const gDir = (glanceKeysRef.current.left ? 1 : 0) - (glanceKeysRef.current.right ? 1 : 0);
            glanceTargetRef.current = THREE.MathUtils.clamp(
              glanceTargetRef.current + gDir * 1.35 * dt,
              -0.785,
              0.785
            );
            glanceIdleRef.current = 0;
          } else {
            glanceIdleRef.current += dt;
            if (glanceIdleRef.current > 1.5) {
              glanceTargetRef.current = THREE.MathUtils.damp(glanceTargetRef.current, 0, 2.8, dt);
            }
          }
          glanceYawRef.current = THREE.MathUtils.damp(glanceYawRef.current, glanceTargetRef.current, 6.0, dt);

          carPhysics.cockpitApexYaw = apexYawRef.current;
          carPhysics.cockpitGlanceYaw = glanceYawRef.current;
          carPhysics.cockpitHeadLean = headLeanRef.current;
          return;
        }

        carPhysics.interiorCamActive = false;
        carPhysics.cockpitApexYaw = 0;
        carPhysics.cockpitGlanceYaw = 0;
        carPhysics.cockpitHeadLean = 0;
        apexYawRef.current = 0;
        glanceTargetRef.current = 0;
        glanceYawRef.current = 0;

        {
          // Signature low, wide-stance Forza Horizon chase angle (bumper/plate + sweeping road ahead!)
          const camH = mode === 0 ? 1.92 : 2.75;
          const dist = camDistRef.current;
          const lookAhead = mode === 0 ? 14.5 : 13.0;
          desiredPos.set(
            carPhysics.x + sinC * dist,
            carPhysics.y + camH + Math.sin(-carPhysics.pitch) * 1.15,
            carPhysics.z + cosC * dist
          );
          desiredLook.set(
            carPhysics.x - sinCar * lookAhead,
            carPhysics.y + (mode === 0 ? 1.35 : 1.52) + Math.sin(carPhysics.pitch) * 4.5,
            carPhysics.z - cosCar * lookAhead
          );
        }

        const minDesiredY = getSurfaceHeight(desiredPos.x, desiredPos.z, mapData) + 1.15;
        if (desiredPos.y < minDesiredY) desiredPos.y = minDesiredY;

        // Slow, weighty chase-cam pacing so you can soak in every bend & vista
        const lerpRate = 1 - Math.exp(-6.2 * dt);
        cam.position.lerp(desiredPos, lerpRate);
        const minLiveY = getSurfaceHeight(cam.position.x, cam.position.z, mapData) + 1.05;
        if (cam.position.y < minLiveY) cam.position.y = minLiveY;
        lookTarget.lerp(desiredLook, 1 - Math.exp(-7.8 * dt));
        cam.lookAt(lookTarget);
        return;
      }

      carPhysics.interiorCamActive = false;
      wasInCarRef.current = false;
      if (persp.isPerspectiveCamera && Math.abs(persp.fov - 46) > 0.1) {
        camFovRef.current += (46 - camFovRef.current) * (1 - Math.exp(-5 * dt));
        persp.fov = camFovRef.current;
        persp.updateProjectionMatrix();
      }

      const t = 1 - Math.exp(-7.5 * dt);
      const dist = 8.2;
      const horiz = Math.cos(hubPlayerState.camPitch) * dist;
      const height = hubPlayerState.y + 1.3 + Math.sin(hubPlayerState.camPitch) * dist;
      const sinY = Math.sin(hubPlayerState.camYaw);
      const cosY = Math.cos(hubPlayerState.camYaw);
      desiredPos.set(
        hubPlayerState.x + sinY * horiz,
        height,
        hubPlayerState.z + cosY * horiz
      );
      desiredLook.set(hubPlayerState.x, hubPlayerState.y + 1.3, hubPlayerState.z);

      const minDesiredY = getSurfaceHeight(desiredPos.x, desiredPos.z, mapData) + 1.8;
      if (desiredPos.y < minDesiredY) desiredPos.y = minDesiredY;

      cam.position.lerp(desiredPos, t);
      const minLiveY = getSurfaceHeight(cam.position.x, cam.position.z, mapData) + 1.5;
      if (cam.position.y < minLiveY) cam.position.y = minLiveY;
      lookTarget.lerp(desiredLook, t);
      cam.lookAt(lookTarget);
      return;
    }

    if (store.gamePhase !== "RIVER_VOYAGE" || store.playerMode !== "DRIVING") {
      return;
    }

    const targetSway = -boatPhysics.rudderAngle * 0.35;
    swayRef.current += (targetSway - swayRef.current) * (1 - Math.exp(-4 * dt));
    const sway = swayRef.current;

    const sinY = Math.sin(boatPhysics.yaw);
    const cosY = Math.cos(boatPhysics.yaw);

    desiredPos.set(
      sway * cosY + HELM_CAM_Z * sinY,
      HELM_CAM_Y,
      -sway * sinY + HELM_CAM_Z * cosY
    );
    desiredLook.set(
      sway * 0.3 * cosY + HELM_LOOK_Z * sinY,
      HELM_LOOK_Y,
      -sway * 0.3 * sinY + HELM_LOOK_Z * cosY
    );

    const t = 1 - Math.exp(-7 * dt);
    cam.position.lerp(desiredPos, t);
    lookTarget.lerp(desiredLook, t);
    cam.lookAt(lookTarget);
  });

  const orbitEnabled =
    !editorActive && (photoMode || (gamePhase !== "HUB_FOREST" && !isDriving && !isDraggingWindow));

  return (
    <OrbitControls
      ref={controlsRef}
      enabled={orbitEnabled}
      target={[0, 1.35, -0.3]}
      maxPolarAngle={Math.PI / 2 - 0.04}
      minDistance={2.5}
      maxDistance={40}
    />
  );
}

function ActiveSceneContent() {
  const gamePhase = useBoatStore((state) => state.gamePhase);

  return (
    <>
      <World />
      {gamePhase === "HUB_FOREST" ? (
        <>
          <ForestHub />
          <HubCar />
          <HubPlayer />
        </>
      ) : (
        <Boat />
      )}
      <RainSystem />
      <SkyLanterns />
    </>
  );
}

export default function Scene() {
  const quality = useBoatStore((state) => state.graphicsQuality);
  return (
    <Canvas
      shadows
      dpr={quality === "lite" ? [1, 1.25] : [1, 1.5]}
      gl={{
        antialias: true,
        preserveDrawingBuffer: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.06,
        outputColorSpace: THREE.SRGBColorSpace,
      }}
      onCreated={({ gl }) => {
        gl.shadowMap.enabled = true;
        gl.shadowMap.type = THREE.PCFSoftShadowMap;
      }}
      camera={{ position: [0, 4.6, 32], fov: 46, near: 0.25, far: 1800 }}
    >
      <Suspense fallback={null}>
        <ActiveSceneContent />
      </Suspense>
      <CameraRig />
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={0.96} intensity={0.18} />
        <HueSaturation saturation={0.04} />
        <BrightnessContrast brightness={0.01} contrast={0.08} />
      </EffectComposer>
    </Canvas>
  );
}
