import { Suspense, useEffect, useRef, useState } from "react";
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

function CameraRig({ onCursorUnlockChange }: { onCursorUnlockChange: (unlocked: boolean) => void }) {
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
  const chaseLookYawRef = useRef(0);
  const chaseLookPitchRef = useRef(0);
  const chaseLookIdleRef = useRef(0);
  const cursorUnlockedRef = useRef(false);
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
      if (!e.repeat && (e.code === "Backquote" || e.key === "`")) {
        e.preventDefault();
        const st = useBoatStore.getState();
        if (st.gamePhase !== "HUB_FOREST" || st.worldMapOpen || st.photoMode || useForestMapStore.getState().editorActive) {
          return;
        }
        const nextUnlocked = !cursorUnlockedRef.current;
        cursorUnlockedRef.current = nextUnlocked;
        onCursorUnlockChange(nextUnlocked);
        if (nextUnlocked) {
          if (document.pointerLockElement) document.exitPointerLock?.();
        } else {
          try {
            gl.domElement.requestPointerLock?.();
          } catch {
            // Browser may block lock without mouse gesture; hover-look fallback keeps working!
          }
        }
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
  }, [gl, onCursorUnlockChange]);

  // Automatic zero-click mouse look in HUB_FOREST (works with Pointer Lock AND seamless hover fallback!)
  // Toggle cursor lock/unlock anytime with Backtick (`) key.
  useEffect(() => {
    const dom = gl.domElement;
    let hasLast = false;
    let lastX = 0;
    let lastY = 0;

    const applyLookDelta = (dx: number, dy: number) => {
      if (Math.abs(dx) > 120 || Math.abs(dy) > 120) return;
      const store = useBoatStore.getState();
      if (
        cursorUnlockedRef.current ||
        store.worldMapOpen ||
        store.photoMode ||
        store.gamePhase !== "HUB_FOREST" ||
        useForestMapStore.getState().editorActive
      ) {
        return;
      }
      if (store.hubMode !== "ROAMING") {
        if (camModeRef.current === 2) {
          glanceTargetRef.current = THREE.MathUtils.clamp(
            glanceTargetRef.current - dx * 0.0042,
            -0.785,
            0.785
          );
          glanceIdleRef.current = 0;
        } else {
          chaseLookYawRef.current = THREE.MathUtils.clamp(
            chaseLookYawRef.current - dx * 0.0038,
            -1.45,
            1.45
          );
          chaseLookPitchRef.current = THREE.MathUtils.clamp(
            chaseLookPitchRef.current + dy * 0.0028,
            -0.18,
            0.62
          );
          chaseLookIdleRef.current = 0;
        }
        return;
      }
      hubPlayerState.camYaw -= dx * 0.0045;
      hubPlayerState.camPitch = Math.max(
        0.18,
        Math.min(0.95, hubPlayerState.camPitch + dy * 0.0038)
      );
    };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === dom) {
        applyLookDelta(e.movementX, e.movementY);
        hasLast = false;
        return;
      }
      if (!hasLast) {
        lastX = e.clientX;
        lastY = e.clientY;
        hasLast = true;
        return;
      }
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      applyLookDelta(dx, dy);
    };

    const onMouseLeave = () => {
      hasLast = false;
    };

    const onPointerDown = () => {
      const store = useBoatStore.getState();
      if (
        cursorUnlockedRef.current ||
        store.worldMapOpen ||
        store.photoMode ||
        store.gamePhase !== "HUB_FOREST" ||
        useForestMapStore.getState().editorActive
      ) {
        return;
      }
      if (document.pointerLockElement !== dom) {
        try {
          dom.requestPointerLock?.();
        } catch {
          // Graceful fallback if browser blocks pointer lock
        }
      }
    };

    const onPointerLockChange = () => {
      hasLast = false;
      // If user hit Escape natively while locked, mark cursor unlocked so UI feels natural
      if (!document.pointerLockElement && !cursorUnlockedRef.current) {
        cursorUnlockedRef.current = true;
        onCursorUnlockChange(true);
      } else if (document.pointerLockElement === dom && cursorUnlockedRef.current) {
        cursorUnlockedRef.current = false;
        onCursorUnlockChange(false);
      }
    };

    dom.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseleave", onMouseLeave);
    document.addEventListener("pointerlockchange", onPointerLockChange);
    return () => {
      dom.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseleave", onMouseLeave);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
    };
  }, [gl, onCursorUnlockChange]);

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

        // Calm, paced Forza Horizon spring-lagged heading yaw + gentle mouse free-look offset!
        const yawRate = mode === 2 ? 12.0 : mode === 0 ? 4.2 : 3.6;
        camYawRef.current = dampAngle(camYawRef.current, carPhysics.rotY, yawRate, dt);
        chaseLookIdleRef.current += dt;
        if (chaseLookIdleRef.current > 2.2 && Math.abs(carPhysics.speed) > 1.2) {
          chaseLookYawRef.current = THREE.MathUtils.damp(chaseLookYawRef.current, 0, 2.2, dt);
          chaseLookPitchRef.current = THREE.MathUtils.damp(chaseLookPitchRef.current, 0, 2.2, dt);
        }
        const effYaw = camYawRef.current + (mode === 2 ? 0 : chaseLookYawRef.current);
        const sinC = Math.sin(effYaw);
        const cosC = Math.cos(effYaw);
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
          const camH = (mode === 0 ? 1.92 : 2.75) + chaseLookPitchRef.current * 3.8;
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
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const [cursorUnlocked, setCursorUnlocked] = useState(false);

  return (
    <>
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
        <CameraRig onCursorUnlockChange={setCursorUnlocked} />
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur luminanceThreshold={0.96} intensity={0.18} />
          <HueSaturation saturation={0.04} />
          <BrightnessContrast brightness={0.01} contrast={0.08} />
        </EffectComposer>
      </Canvas>
      {cursorUnlocked && gamePhase === "HUB_FOREST" && (
        <div
          style={{
            position: "fixed",
            bottom: 44,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 40,
            padding: "5px 12px",
            borderRadius: 999,
            background: "rgba(9, 17, 30, 0.78)",
            border: "1px solid rgba(148, 163, 184, 0.35)",
            color: "#e2e8f0",
            fontSize: 11,
            fontWeight: 600,
            pointerEvents: "none",
            userSelect: "none",
            backdropFilter: "blur(8px)",
            whiteSpace: "nowrap",
          }}
        >
          Cursor unlocked — press <kbd style={{ padding: "1px 5px", borderRadius: 4, background: "rgba(255,255,255,0.14)" }}>`</kbd> to rotate camera
        </div>
      )}
    </>
  );
}
