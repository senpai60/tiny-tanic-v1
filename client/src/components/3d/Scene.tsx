import { useEffect, useMemo, useRef } from "react";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { ComponentRef } from "react";
import * as THREE from "three";
import { boatPhysics } from "../../store/boatInput";
import { useBuilderToolStore } from "../../store/builderToolState";
import { useBoatStore } from "../../store/useBoatStore";
import Boat from "./Boat";
import World from "./World";

// Exact stern-to-cabin helm perspective scaled for the 3.6m x 6.4m boat
const HELM_CAM_Y = 2.38;
const HELM_CAM_Z = 5.75;
const HELM_LOOK_Y = 1.62;
const HELM_LOOK_Z = -4.5;

function CameraRig() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const isDriving = useBoatStore(
    (state) => state.gamePhase === "RIVER_VOYAGE" && state.playerMode === "DRIVING"
  );
  const isDraggingWindow = useBuilderToolStore((state) => state.isDraggingWindow);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const swayRef = useRef(0);
  const { camera } = useThree();
  const desiredPos = useMemo(() => new THREE.Vector3(), []);
  const desiredLook = useMemo(() => new THREE.Vector3(), []);
  const lookTarget = useMemo(() => new THREE.Vector3(0, 1.35, -0.3), []);

  // Re-center OrbitControls on the boat when leaving helm or switching into Builder
  useEffect(() => {
    if (!isDriving && controlsRef.current) {
      swayRef.current = 0;
      const targetY = gamePhase === "BOAT_BUILDER" ? 1.8 : 1.35;
      controlsRef.current.target.set(0, targetY, 0);
      if (gamePhase === "BOAT_BUILDER") {
        camera.position.set(7.6, 5.6, 8.8);
      }
      controlsRef.current.update();
    }
  }, [isDriving, gamePhase, camera]);

  useFrame((_, delta) => {
    const store = useBoatStore.getState();
    if (store.gamePhase !== "RIVER_VOYAGE" || store.playerMode !== "DRIVING") {
      return;
    }
    const dt = Math.min(delta, 0.05);

    // Subtle damped left-right camera sway while keeping the exact helm framing
    const targetSway = -boatPhysics.rudderAngle * 0.35;
    swayRef.current += (targetSway - swayRef.current) * (1 - Math.exp(-4 * dt));
    const sway = swayRef.current;

    const sinY = Math.sin(boatPhysics.yaw);
    const cosY = Math.cos(boatPhysics.yaw);

    // Rotate local helm camera offset around Y by the boat's 360° yaw heading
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
    camera.position.lerp(desiredPos, t);
    lookTarget.lerp(desiredLook, t);
    camera.lookAt(lookTarget);
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enabled={!isDriving && !isDraggingWindow}
      target={[0, 1.35, -0.3]}
      maxPolarAngle={Math.PI / 2 - 0.05}
      minDistance={3.0}
      maxDistance={30}
    />
  );
}

export default function Scene() {
  return (
    <Canvas camera={{ position: [6.2, 4.2, 7.8], fov: 50 }}>
      <World />
      <Boat />
      <CameraRig />
    </Canvas>
  );
}
