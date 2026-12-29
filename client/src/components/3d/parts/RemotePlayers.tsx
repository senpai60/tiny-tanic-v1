import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { floorTopY } from "../../../config/boatBlueprint";
import {
  chatBubblesRef,
  remotePlayersRef,
} from "../../../store/multiplayerState";
import type { PlayerSnapshot } from "../../../store/multiplayerState";
import { useBoatStore } from "../../../store/useBoatStore";
import { useMultiplayerStore } from "../../../store/useMultiplayerStore";
import { damp, dampAngle } from "../../../utils/math";
import { StylizedCharacterMesh } from "./Character";

function RemoteCharacter({ player }: { player: PlayerSnapshot }) {
  const photoMode = useBoatStore((state) => state.photoMode);
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const animModeRef = useRef<"idle" | "walk" | "run" | "drive" | "sit">("idle");
  const bubbleRef = useRef<HTMLDivElement>(null);

  const curRef = useRef({
    x: player.localX,
    y: player.localY ?? floorTopY(player.floorLevel ?? 0),
    z: player.localZ,
    yaw: player.rotY,
    walkPhase: 0,
  });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const target = remotePlayersRef.get(player.id);
    const cur = curRef.current;

    let moving = false;
    let isRemoteDriving = player.state === "DRIVING";
    let isRemoteChilling = player.state === "CHILLING";

    if (target) {
      const alpha = 1 - Math.exp(-12 * dt);
      const nextX = THREE.MathUtils.lerp(cur.x, target.localX, alpha);
      const nextY = THREE.MathUtils.lerp(cur.y, target.localY, alpha);
      const nextZ = THREE.MathUtils.lerp(cur.z, target.localZ, alpha);
      const movedDist = Math.hypot(nextX - cur.x, nextZ - cur.z);
      isRemoteDriving = target.state === "DRIVING";
      isRemoteChilling = target.state === "CHILLING";
      moving = movedDist > 0.002 && !isRemoteDriving && !isRemoteChilling;
      cur.x = nextX;
      cur.y = nextY;
      cur.z = nextZ;
      cur.yaw = dampAngle(cur.yaw, target.rotY, 12, dt);
    }

    if (rootRef.current) {
      rootRef.current.position.set(cur.x, cur.y, cur.z);
      rootRef.current.rotation.y = cur.yaw;
    }

    animModeRef.current = isRemoteDriving
      ? "drive"
      : isRemoteChilling
      ? "sit"
      : moving
      ? "walk"
      : "idle";
    if (moving) cur.walkPhase += dt * 11;
    const swing = moving ? Math.sin(cur.walkPhase) * 0.55 : 0;
    const bounce = moving
      ? Math.abs(Math.sin(cur.walkPhase)) * 0.045
      : Math.sin(state.clock.elapsedTime * 2.2) * 0.015;

    if (bodyRef.current) {
      bodyRef.current.position.y = 0;
      bodyRef.current.rotation.x = 0;
    }
    void bounce;
    if (leftLegRef.current && rightLegRef.current) {
      const targetLeg = isRemoteChilling ? Math.PI / 2.2 : swing;
      const targetLegR = isRemoteChilling ? Math.PI / 2.2 : -swing;
      leftLegRef.current.rotation.x = damp(leftLegRef.current.rotation.x, targetLeg, 12, dt);
      rightLegRef.current.rotation.x = damp(rightLegRef.current.rotation.x, targetLegR, 12, dt);
    }
    if (leftArmRef.current && rightArmRef.current) {
      const targetLeftArm = isRemoteDriving ? 0.08 : isRemoteChilling ? 0.25 : -swing * 0.85;
      const targetRightArm = isRemoteDriving ? 0.65 : isRemoteChilling ? 0.25 : swing * 0.85;
      leftArmRef.current.rotation.x = damp(leftArmRef.current.rotation.x, targetLeftArm, 10, dt);
      rightArmRef.current.rotation.x = damp(rightArmRef.current.rotation.x, targetRightArm, 10, dt);
    }

    // 5-second floating 3D speech bubble updated via DOM ref (zero re-renders)
    if (bubbleRef.current) {
      const bubble = chatBubblesRef.get(player.id);
      if (bubble && performance.now() < bubble.expiresAt) {
        bubbleRef.current.style.display = "block";
        bubbleRef.current.textContent = bubble.text;
      } else {
        bubbleRef.current.style.display = "none";
      }
    }
  });

  return (
    <group
      ref={rootRef}
      position={[
        player.localX,
        player.localY ?? floorTopY(player.floorLevel ?? 0),
        player.localZ,
      ]}
    >
      <StylizedCharacterMesh
        color={player.color}
        bodyRef={bodyRef}
        leftLegRef={leftLegRef}
        rightLegRef={rightLegRef}
        leftArmRef={leftArmRef}
        rightArmRef={rightArmRef}
        animModeRef={animModeRef}
      />

      {/* Floating name tag + temporary 5s chat speech bubble */}
      {!photoMode && (
        <Html
          position={[0, 1.76, 0]}
          center
          style={{
            pointerEvents: "none",
            userSelect: "none",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 6,
          }}
        >
          <div
            ref={bubbleRef}
            style={{
              display: "none",
              maxWidth: 180,
              padding: "6px 10px",
              borderRadius: 12,
              background: "rgba(255, 255, 255, 0.94)",
              color: "#0f172a",
              fontSize: 12,
              fontWeight: 500,
              lineHeight: 1.3,
              boxShadow: "0 6px 18px rgba(0, 0, 0, 0.25)",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              textAlign: "center",
            }}
          />
          <div
            style={{
              padding: "2px 8px",
              borderRadius: 999,
              background: "rgba(15, 23, 42, 0.72)",
              border: `1px solid ${player.color}`,
              color: "#f8fafc",
              fontSize: 11,
              fontWeight: 600,
              whiteSpace: "nowrap",
              boxShadow: "0 4px 12px rgba(0, 0, 0, 0.25)",
            }}
          >
            {player.name}
          </div>
        </Html>
      )}
    </group>
  );
}

/**
 * Renders all remote co-op players inside <Boat/>'s local group.
 * Subscribes only to the slow players roster; motion runs in useFrame().
 */
export default function RemotePlayers() {
  const players = useMultiplayerStore((state) => state.players);
  const selfId = useMultiplayerStore((state) => state.selfId);

  const remotes = Object.values(players).filter((p) => p.id !== selfId);

  return (
    <group>
      {remotes.map((p) => (
        <RemoteCharacter key={p.id} player={p} />
      ))}
    </group>
  );
}
