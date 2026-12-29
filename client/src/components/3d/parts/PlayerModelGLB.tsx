import { Component, Suspense, useEffect, useMemo, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { IS_MOBILE_GPU } from "../../../utils/device";

// Baked Mixamo animation clips inside player_mika.glb: Idle, Walk, Run, Drive, Sit
const PLAYER_MODEL_PATH = "/models/player_mika.glb";

type PlayerAnimMode = "idle" | "walk" | "run" | "drive" | "sit";

function matchClip(
  clips: THREE.AnimationClip[],
  mode: PlayerAnimMode
): THREE.AnimationClip | null {
  const exact = clips.find((c) => c.name.toLowerCase() === mode);
  if (exact) return exact;
  return clips.find((c) => c.name.toLowerCase().includes(mode)) ?? null;
}

interface RigBoneData {
  bone: THREE.Object3D;
  restLocalQ: THREE.Quaternion;
  localAxisX: THREE.Vector3; // Pitch axis (forward/back swing in character local frame)
  localAxisZ: THREE.Vector3; // Roll axis (lowering T-pose arms down cleanly!)
}

function buildRigBone(
  root: THREE.Object3D,
  name: string
): RigBoneData | null {
  const bone = root.getObjectByName(name);
  if (!bone) return null;
  const restWorldQ = new THREE.Quaternion();
  bone.getWorldQuaternion(restWorldQ);
  const invWorldQ = restWorldQ.clone().invert();
  return {
    bone,
    restLocalQ: bone.quaternion.clone(),
    localAxisX: new THREE.Vector3(1, 0, 0).applyQuaternion(invWorldQ).normalize(),
    localAxisZ: new THREE.Vector3(0, 0, 1).applyQuaternion(invWorldQ).normalize(),
  };
}

function applyBoneRot(
  b: RigBoneData | null,
  pitchX: number,
  rollZ: number,
  qTmpA: THREE.Quaternion,
  qTmpB: THREE.Quaternion
): void {
  if (!b) return;
  qTmpA.setFromAxisAngle(b.localAxisZ, rollZ);
  qTmpB.setFromAxisAngle(b.localAxisX, pitchX);
  b.bone.quaternion.copy(b.restLocalQ).multiply(qTmpA).multiply(qTmpB);
}

class ModelErrorBoundary extends Component<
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

function MikaRiggedInner({
  bodyRef,
  leftLegRef,
  rightLegRef,
  leftArmRef,
  rightArmRef,
  animModeRef,
  holdingCoffee = false,
}: {
  bodyRef: RefObject<THREE.Group | null>;
  leftLegRef: RefObject<THREE.Group | null>;
  rightLegRef: RefObject<THREE.Group | null>;
  leftArmRef: RefObject<THREE.Group | null>;
  rightArmRef: RefObject<THREE.Group | null>;
  animModeRef?: RefObject<PlayerAnimMode>;
  holdingCoffee?: boolean;
}) {
  const gltf = useGLTF(PLAYER_MODEL_PATH, true);
  const qTmpA = useRef(new THREE.Quaternion());
  const qTmpB = useRef(new THREE.Quaternion());
  const cupWorldPos = useRef(new THREE.Vector3());
  const cupRef = useRef<THREE.Group>(null);
  const wrapperRef = useRef<THREE.Group>(null);
  const activeModeRef = useRef<PlayerAnimMode | null>(null);

  const { cloned, bones, rightWrist, mixer, actions, hasClips, disposables } = useMemo(() => {
    const clone = SkeletonUtils.clone(gltf.scene) as THREE.Group;
    clone.updateMatrixWorld(true);

    const dispMats: THREE.Material[] = [];
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = !IS_MOBILE_GPU;
        obj.receiveShadow = true;
        obj.frustumCulled = true;
        const raw = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedList = raw.map((m) => {
          const std = m.clone() as THREE.MeshStandardMaterial;
          if (std.isMeshStandardMaterial) {
            std.roughness = 0.78;
            std.metalness = 0.0;
            std.envMapIntensity = 0.45;
          }
          dispMats.push(std);
          return std;
        });
        obj.material = Array.isArray(obj.material) ? clonedList : clonedList[0];
      }
    });

    // Exact bone names verified from new mika.fbx / player_mika.glb (71-bone skeleton)
    const rigged = {
      hips: buildRigBone(clone, "Hips"),
      spine: buildRigBone(clone, "Spine"),
      chest: buildRigBone(clone, "Chest"),
      head: buildRigBone(clone, "Head"),
      leftArm: buildRigBone(clone, "Left arm"),
      rightArm: buildRigBone(clone, "Right arm"),
      leftElbow: buildRigBone(clone, "Left elbow"),
      rightElbow: buildRigBone(clone, "Right elbow"),
      leftLeg: buildRigBone(clone, "Left Leg"),
      rightLeg: buildRigBone(clone, "Right Leg"),
      leftKnee: buildRigBone(clone, "Left knee"),
      rightKnee: buildRigBone(clone, "Right knee"),
    };

    const wrist = clone.getObjectByName("Right wrist") ?? null;

    // Build AnimationMixer & crossfade-ready actions for all baked Mixamo clips
    const mx = new THREE.AnimationMixer(clone);
    const clipList = gltf.animations ?? [];
    const actionMap: Partial<Record<PlayerAnimMode, THREE.AnimationAction>> = {};
    const modes: PlayerAnimMode[] = ["idle", "walk", "run", "drive", "sit"];
    for (const m of modes) {
      const clip = matchClip(clipList, m);
      if (clip) {
        const act = mx.clipAction(clip);
        act.setLoop(THREE.LoopRepeat, Infinity);
        act.enabled = true;
        if (m === "walk") act.timeScale = 1.1;
        if (m === "run") act.timeScale = 1.05;
        actionMap[m] = act;
      }
    }

    const startAct = actionMap.idle ?? Object.values(actionMap)[0];
    if (startAct) {
      startAct.play();
    }

    return {
      cloned: clone,
      bones: rigged,
      rightWrist: wrist,
      mixer: mx,
      actions: actionMap,
      hasClips: Boolean(startAct),
      disposables: dispMats,
    };
  }, [gltf]);

  useEffect(() => {
    activeModeRef.current = actions.idle ? "idle" : null;
    return () => {
      mixer.stopAllAction();
      for (const m of disposables) m.dispose();
    };
  }, [mixer, actions, disposables]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);

    // Derive current animation mode from explicit ref (zero re-renders) or legacy leg/arm drivers
    const lLegX = leftLegRef.current?.rotation.x ?? 0;
    const rLegX = rightLegRef.current?.rotation.x ?? 0;
    const lArmX = leftArmRef.current?.rotation.x ?? 0;
    const rArmX = rightArmRef.current?.rotation.x ?? 0;
    const isMoving = Math.abs(lLegX) > 0.05 || Math.abs(rLegX) > 0.05;
    const isSitting = lLegX > 1.0 && rLegX > 1.0;

    let desiredMode: PlayerAnimMode =
      animModeRef?.current ??
      (isSitting ? "sit" : isMoving ? "walk" : "idle");

    if (hasClips) {
      if (!actions[desiredMode]) {
        desiredMode = desiredMode === "run" && actions.walk ? "walk" : "idle";
      }
      const nextAct = actions[desiredMode] ?? actions.idle ?? Object.values(actions)[0];
      const prevMode = activeModeRef.current;

      if (nextAct && desiredMode !== prevMode) {
        const prevAct = prevMode ? actions[prevMode] : undefined;
        if (prevAct && prevAct !== nextAct) {
          prevAct.fadeOut(0.2);
        }
        nextAct.reset().setEffectiveWeight(1).fadeIn(0.2).play();
        activeModeRef.current = desiredMode;
      }

      mixer.update(dt);

      // Keep optional takeaway coffee cup locked smoothly near Mika's animated right hand
      if (holdingCoffee && cupRef.current && wrapperRef.current && rightWrist) {
        rightWrist.getWorldPosition(cupWorldPos.current);
        wrapperRef.current.worldToLocal(cupWorldPos.current);
        cupRef.current.position.copy(cupWorldPos.current);
        cupRef.current.position.y += 0.03;
      }
      return;
    }

    // Procedural fallback if model ever lacks baked clips
    const t = state.clock.elapsedTime;
    const qa = qTmpA.current;
    const qb = qTmpB.current;

    // Relax arms cleanly down from T-pose (GLTF model faces +Z, Left arm = +X, Right arm = -X)
    const idleSway = Math.sin(t * 2.1) * 0.032;
    const breath = Math.sin(t * 2.3) * 0.025;

    applyBoneRot(bones.spine, breath * 0.7, 0, qa, qb);
    applyBoneRot(bones.chest, breath * 0.5, Math.sin(t * 1.1) * 0.015, qa, qb);
    applyBoneRot(bones.head, -breath * 0.4 + Math.sin(t * 1.4) * 0.02, 0, qa, qb);

    // Lower arms gently to natural A-pose sides (~68°), swinging forward/back while walking!
    applyBoneRot(bones.leftArm, -lArmX * 0.85, -1.18 - idleSway, qa, qb);
    applyBoneRot(bones.rightArm, -rArmX * 0.85 - (holdingCoffee ? 0.52 : 0), 1.18 + idleSway, qa, qb);
    applyBoneRot(bones.leftElbow, isMoving ? -0.22 - Math.max(0, -lArmX) * 0.4 : -0.14, 0, qa, qb);
    applyBoneRot(bones.rightElbow, holdingCoffee ? -0.95 : isMoving ? -0.22 - Math.max(0, -rArmX) * 0.4 : -0.14, 0, qa, qb);

    // Legs & natural knee flexion during walk cycle / sitting
    if (isSitting) {
      applyBoneRot(bones.leftLeg, -1.42, 0.04, qa, qb);
      applyBoneRot(bones.rightLeg, -1.42, -0.04, qa, qb);
      applyBoneRot(bones.leftKnee, 1.38, 0, qa, qb);
      applyBoneRot(bones.rightKnee, 1.38, 0, qa, qb);
    } else {
      applyBoneRot(bones.leftLeg, -lLegX * 0.82, 0.02, qa, qb);
      applyBoneRot(bones.rightLeg, -rLegX * 0.82, -0.02, qa, qb);
      const lKnee = isMoving ? Math.max(0.05, lLegX * 0.72) : 0.04;
      const rKnee = isMoving ? Math.max(0.05, rLegX * 0.72) : 0.04;
      applyBoneRot(bones.leftKnee, lKnee, 0, qa, qb);
      applyBoneRot(bones.rightKnee, rKnee, 0, qa, qb);
    }

    void bodyRef;
  });

  return (
    <group ref={wrapperRef}>
      {/* Rotate Math.PI so GLB face (+Z) aligns with forward (-Z) in HubPlayer & Character */}
      <primitive object={cloned} rotation={[0, Math.PI, 0]} />
      {holdingCoffee && (
        <group ref={cupRef} position={[0.24, 0.96, -0.26]}>
          <mesh>
            <cylinderGeometry args={[0.048, 0.036, 0.13, 10]} />
            <meshStandardMaterial color="#fef3c7" roughness={0.7} />
          </mesh>
          <mesh position={[0, -0.01, 0]}>
            <cylinderGeometry args={[0.047, 0.041, 0.055, 10]} />
            <meshStandardMaterial color="#92400e" roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.07, 0]}>
            <cylinderGeometry args={[0.052, 0.052, 0.022, 10]} />
            <meshStandardMaterial color="#ffffff" roughness={0.4} />
          </mesh>
        </group>
      )}
    </group>
  );
}

export default function PlayerModelGLB(props: {
  fallback: ReactNode;
  bodyRef: RefObject<THREE.Group | null>;
  leftLegRef: RefObject<THREE.Group | null>;
  rightLegRef: RefObject<THREE.Group | null>;
  leftArmRef: RefObject<THREE.Group | null>;
  rightArmRef: RefObject<THREE.Group | null>;
  animModeRef?: RefObject<PlayerAnimMode>;
  holdingCoffee?: boolean;
}) {
  return (
    <ModelErrorBoundary fallback={props.fallback}>
      <Suspense fallback={props.fallback}>
        <MikaRiggedInner
          bodyRef={props.bodyRef}
          leftLegRef={props.leftLegRef}
          rightLegRef={props.rightLegRef}
          leftArmRef={props.leftArmRef}
          rightArmRef={props.rightArmRef}
          animModeRef={props.animModeRef}
          holdingCoffee={props.holdingCoffee}
        />
      </Suspense>
    </ModelErrorBoundary>
  );
}

useGLTF.preload(PLAYER_MODEL_PATH, true);
