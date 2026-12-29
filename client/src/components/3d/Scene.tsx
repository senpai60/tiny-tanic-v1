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
  const camModeRef = useRef<0 | 1 | 2>(0); // 0 = Close Chase, 1 = Far Chase, 2 = Hood
  const wasInCarRef = useRef(false);
  const { camera, gl } = useThree();
  const desiredPosRef = useRef(new THREE.Vector3());
  const desiredLookRef = useRef(new THREE.Vector3());
  const lookTargetRef = useRef(new THREE.Vector3(0, 1.35, -0.3));

  // Cycle Forza Horizon camera views with [C] key while driving
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Smooth click/touch drag-to-orbit camera around the player in HUB_FOREST on-foot mode
  useEffect(() => {
    const dom = gl.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      const store = useBoatStore.getState();
      if (useForestMapStore.getState().editorActive || store.photoMode || store.gamePhase !== "HUB_FOREST" || store.hubMode !== "ROAMING") return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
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
        const speedNorm = Math.min(1, speedAbs / 22.0);
        const mode = camModeRef.current;

        // Forza Horizon spring-lagged heading yaw (reveals sexy 3/4 rear angle on turns!)
        const yawRate = mode === 2 ? 18 : 6.2;
        camYawRef.current = dampAngle(camYawRef.current, carPhysics.rotY, yawRate, dt);
        const sinC = Math.sin(camYawRef.current);
        const cosC = Math.cos(camYawRef.current);
        const sinCar = Math.sin(carPhysics.rotY);
        const cosCar = Math.cos(carPhysics.rotY);

        // Dynamic speed pullback + subtle throttle pushback
        const baseDist = mode === 0 ? 6.6 : 9.2;
        const targetDist = baseDist + speedNorm * (mode === 0 ? 1.45 : 1.9);
        camDistRef.current += (targetDist - camDistRef.current) * (1 - Math.exp(-5.0 * dt));

        // Subtle dynamic FOV warp for true Forza sense of speed!
        const targetFov = mode === 2 ? 62 + speedNorm * 10 : 48 + speedNorm * 11;
        camFovRef.current += (targetFov - camFovRef.current) * (1 - Math.exp(-4.5 * dt));
        if (persp.isPerspectiveCamera && Math.abs(persp.fov - camFovRef.current) > 0.04) {
          persp.fov = camFovRef.current;
          persp.updateProjectionMatrix();
        }

        if (mode === 2) {
          // Hood / Bonnet Cam (low & wide road vista!)
          desiredPos.set(
            carPhysics.x - sinCar * 0.45,
            carPhysics.y + 1.52,
            carPhysics.z - cosCar * 0.45
          );
          desiredLook.set(
            carPhysics.x - sinCar * 24,
            carPhysics.y + 1.4 + Math.sin(carPhysics.pitch) * 14,
            carPhysics.z - cosCar * 24
          );
        } else {
          // Low, dramatic Forza Horizon Chase Cam (eye-level with rear glass & horizon!)
          const camH = mode === 0 ? 2.28 : 3.25;
          const dist = camDistRef.current;
          desiredPos.set(
            carPhysics.x + sinC * dist,
            carPhysics.y + camH + Math.sin(-carPhysics.pitch) * 1.4,
            carPhysics.z + cosC * dist
          );
          desiredLook.set(
            carPhysics.x - sinCar * 9.0,
            carPhysics.y + (mode === 0 ? 1.45 : 1.65) + Math.sin(carPhysics.pitch) * 4.0,
            carPhysics.z - cosCar * 9.0
          );
        }

        const minDesiredY = getSurfaceHeight(desiredPos.x, desiredPos.z, mapData) + 1.15;
        if (desiredPos.y < minDesiredY) desiredPos.y = minDesiredY;

        const lerpRate = mode === 2 ? 1 - Math.exp(-22 * dt) : 1 - Math.exp(-9.5 * dt);
        cam.position.lerp(desiredPos, lerpRate);
        const minLiveY = getSurfaceHeight(cam.position.x, cam.position.z, mapData) + 1.05;
        if (cam.position.y < minLiveY) cam.position.y = minLiveY;
        lookTarget.lerp(desiredLook, 1 - Math.exp(-12 * dt));
        cam.lookAt(lookTarget);
        return;
      }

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
        <Bloom mipmapBlur luminanceThreshold={0.96} intensity={0.22} />
        <HueSaturation saturation={0.12} />
        <BrightnessContrast contrast={0.05} />
      </EffectComposer>
    </Canvas>
  );
}
