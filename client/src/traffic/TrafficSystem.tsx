import { Component, Suspense, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { carPhysics, hubPlayerState } from "../store/hubState";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { TRAFFIC_POOL_HIGH, TrafficEngine } from "./trafficEngine";
import type { DynamicTrafficObstacle } from "./trafficEngine";

const MINT_CAR_PATH = "/models/traffic_car_mint.glb";
const RUST_CAR_PATH = "/models/traffic_car_rust.glb";

// Max instances per variant pool (accommodates HIGH=36 total cleanly even if all cluster in one color)
const SLOT_CAPACITY_PER_VARIANT = TRAFFIC_POOL_HIGH;

class TrafficBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

interface SubMeshPart {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  isPaint: boolean;
}

function extractVariantParts(scene: THREE.Object3D): {
  parts: SubMeshPart[];
  headMats: THREE.MeshStandardMaterial[];
  tailMats: THREE.MeshStandardMaterial[];
  disposables: THREE.Material[];
} {
  const parts: SubMeshPart[] = [];
  const headMats: THREE.MeshStandardMaterial[] = [];
  const tailMats: THREE.MeshStandardMaterial[] = [];
  const disposables: THREE.Material[] = [];

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const raw = obj.material as THREE.MeshStandardMaterial;
    const m = raw.clone();
    const nm = (m.name || "").toLowerCase();
    const isHead = nm.includes("head");
    const isTail = nm.includes("tail");
    const isPaint = nm.includes("mint") || nm.includes("rust");

    if (m.isMeshStandardMaterial) {
      if (isHead) {
        m.emissive.set("#ffe8a6");
        m.emissiveIntensity = 0.2;
        m.toneMapped = false;
        headMats.push(m);
      } else if (isTail) {
        m.emissive.set("#ff2e22");
        m.emissiveIntensity = 0.2;
        m.toneMapped = false;
        tailMats.push(m);
      } else if (isPaint) {
        m.roughness = 0.58;
        m.metalness = 0.06;
        m.envMapIntensity = 0.45;
      }
    }
    disposables.push(m);
    parts.push({ geo: obj.geometry, mat: m, isPaint });
  });

  return { parts, headMats, tailMats, disposables };
}

function createTrafficInkMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uThickness: { value: 0.032 },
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

function TrafficSystemInner() {
  const gMint = useGLTF(MINT_CAR_PATH, true);
  const gRust = useGLTF(RUST_CAR_PATH, true);
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  const engineRef = useRef<TrafficEngine | null>(null);
  const mintMeshRefs = useRef<Array<THREE.InstancedMesh | null>>([]);
  const rustMeshRefs = useRef<Array<THREE.InstancedMesh | null>>([]);
  const obstaclesRef = useRef<DynamicTrafficObstacle[]>([
    { x: 0, z: 0, radius: 2.35 },
    { x: 0, z: 0, radius: 0.7 },
  ]);

  const assets = useMemo(() => {
    const mint = extractVariantParts(gMint.scene);
    const rust = extractVariantParts(gRust.scene);
    const inkMat = createTrafficInkMaterial();
    return {
      mint,
      rust,
      inkMat,
      disposables: [...mint.disposables, ...rust.disposables, inkMat],
    };
  }, [gMint.scene, gRust.scene]);

  useEffect(() => {
    const engine = new TrafficEngine();
    engine.setMapData(mapData);
    engine.setTrafficMeshes([
      {
        meshes: mintMeshRefs.current,
        headMats: assets.mint.headMats,
        tailMats: assets.mint.tailMats,
      },
      {
        meshes: rustMeshRefs.current,
        headMats: assets.rust.headMats,
        tailMats: assets.rust.tailMats,
      },
    ]);
    engineRef.current = engine;

    return () => {
      engineRef.current = null;
      for (const d of assets.disposables) d.dispose();
    };
  }, [assets, mapData, terrainVersion]);

  useFrame((state, delta) => {
    const eng = engineRef.current;
    if (!eng) return;
    const { graphicsQuality, timeOfDay, hubMode } = useBoatStore.getState();
    const obs = obstaclesRef.current;
    // Slot 0 = Hero SUV (always active anchor), Slot 1 = Walking Player when outside car
    obs[0].x = carPhysics.x;
    obs[0].z = carPhysics.z;
    obs[0].radius = 2.35;
    if (hubMode === "ROAMING") {
      obs[1].x = hubPlayerState.x;
      obs[1].z = hubPlayerState.z;
      obs[1].radius = 0.7;
    } else {
      // Park slot 1 safely far outside the road window when player is seated inside the SUV
      obs[1].x = 99999;
      obs[1].z = 99999;
      obs[1].radius = 0.0;
    }
    eng.step(
      Math.min(delta, 0.05),
      state.camera,
      graphicsQuality === "lite",
      timeOfDay,
      obs
    );
  });

  // Render painted sub-meshes + matching thin BackSide Ghibli ink hull on paint sub-meshes
  const mintSlots = assets.mint.parts.flatMap((p, idx) =>
    p.isPaint
      ? [
          { key: `mp-${idx}`, geo: p.geo, mat: p.mat },
          { key: `mo-${idx}`, geo: p.geo, mat: assets.inkMat },
        ]
      : [{ key: `mp-${idx}`, geo: p.geo, mat: p.mat }]
  );
  const rustSlots = assets.rust.parts.flatMap((p, idx) =>
    p.isPaint
      ? [
          { key: `rp-${idx}`, geo: p.geo, mat: p.mat },
          { key: `ro-${idx}`, geo: p.geo, mat: assets.inkMat },
        ]
      : [{ key: `rp-${idx}`, geo: p.geo, mat: p.mat }]
  );

  return (
    <group name="Pinehaven_SlidingWindow_Traffic">
      {mintSlots.map((slot, i) => (
        <instancedMesh
          key={slot.key}
          ref={(el) => {
            mintMeshRefs.current[i] = el;
          }}
          args={[slot.geo, slot.mat, SLOT_CAPACITY_PER_VARIANT]}
          frustumCulled={false}
          receiveShadow
        />
      ))}
      {rustSlots.map((slot, i) => (
        <instancedMesh
          key={slot.key}
          ref={(el) => {
            rustMeshRefs.current[i] = el;
          }}
          args={[slot.geo, slot.mat, SLOT_CAPACITY_PER_VARIANT]}
          frustumCulled={false}
          receiveShadow
        />
      ))}
    </group>
  );
}

/**
 * Thin R3F adapter mounting `TrafficEngine` (decoupled camera-relative sliding-window
 * behavior layer: HIGH=36, LITE=16, [-45m..+140m] active road corridor window).
 */
export default function TrafficSystem() {
  return (
    <TrafficBoundary>
      <Suspense fallback={null}>
        <TrafficSystemInner />
      </Suspense>
    </TrafficBoundary>
  );
}

useGLTF.preload(MINT_CAR_PATH, true);
useGLTF.preload(RUST_CAR_PATH, true);
