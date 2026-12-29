import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { IS_MOBILE_GPU } from "../../utils/device";

export const TREE_PINE_PATH = "/models/tree_pine.glb";
export const TREE_SAKURA_PATH = "/models/tree_sakura.glb";
export const BUSH_MODEL_PATH = "/models/bush_stylized.glb";
export const ROCK_MODEL_PATH = "/models/rock_mossy.glb";
export const GRASS_PLAIN_PATH = "/models/grass_plain.glb";
export const GRASS_CLUMP_PATH = "/models/grass_clump.glb";

export interface TreeInstanceItem {
  x: number;
  y?: number;
  z: number;
  scale: number;
  rotY: number;
  tint?: number;
}

class ModelErrorBoundary extends Component<
  { fallback?: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}

interface ExtractedSubMesh {
  key: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  isFoliage: boolean;
}

function isFoliageMaterial(mat: THREE.Material, meshName: string): boolean {
  const std = mat as THREE.MeshStandardMaterial;
  const label = `${mat.name || ""} ${meshName || ""}`.toLowerCase();
  if (
    label.includes("leaf") ||
    label.includes("leaves") ||
    label.includes("needle") ||
    label.includes("foliage") ||
    label.includes("branch") ||
    label.includes("blossom") ||
    label.includes("petal") ||
    label.includes("bush") ||
    label.includes("grass")
  ) {
    return true;
  }
  return Boolean(
    std.transparent || std.alphaMap || std.alphaTest > 0 || std.opacity < 0.99
  );
}

const SHARED_WIND_TIME = { value: 0 };

function cloneAndFixMaterial(
  src: THREE.Material,
  meshName: string,
  enableWindSway: boolean
): { mat: THREE.Material; isFoliage: boolean } {
  const cloned = src.clone();
  const foliage = isFoliageMaterial(cloned, meshName);
  const std = cloned as THREE.MeshStandardMaterial;

  if (std.isMeshStandardMaterial) {
    if (foliage) {
      if (std.map || std.alphaMap || std.transparent || std.alphaTest > 0) {
        std.alphaTest = 0.48;
        std.transparent = false;
        std.depthWrite = true;
      }
      std.side = THREE.DoubleSide;
      std.roughness = Math.max(0.8, std.roughness ?? 0.85);
      std.envMapIntensity = 0.6;
    } else {
      std.roughness = Math.max(0.85, std.roughness ?? 0.9);
      std.envMapIntensity = 0.5;
    }

    if (enableWindSway) {
      std.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = SHARED_WIND_TIME;
        shader.vertexShader =
          `uniform float uWindTime;\n` +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            float hMask = clamp(position.y * 2.2, 0.0, 1.0);
            float phase = uWindTime * 2.1 + instanceMatrix[3][0] * 0.23 + instanceMatrix[3][2] * 0.19;
            transformed.x += sin(phase) * 0.08 * hMask;
            transformed.z += cos(phase * 0.85) * 0.05 * hMask;`
          );
      };
    }
    std.needsUpdate = true;
  }

  return { mat: cloned, isFoliage: foliage };
}

function InstancedGLBInner({
  instances,
  modelPath,
  targetHeight,
  castShadow = !IS_MOBILE_GPU,
  receiveShadow = true,
  baseScale = 1,
  windSway = false,
}: {
  instances: TreeInstanceItem[];
  modelPath: string;
  targetHeight?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  baseScale?: number;
  windSway?: boolean;
}) {
  const gltf = useGLTF(modelPath, true);
  const meshRefs = useRef<(THREE.InstancedMesh | null)[]>([]);

  // Extract EVERY child mesh primitive once, baking local-to-root world transform + optional height normalization
  const parts = useMemo<ExtractedSubMesh[]>(() => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    bounds.getSize(size);
    bounds.getCenter(center);

    const height = Math.max(0.01, size.y);
    const normScale = targetHeight ? targetHeight / height : 1;

    const normMatrix = new THREE.Matrix4().compose(
      new THREE.Vector3(
        -center.x * normScale,
        -bounds.min.y * normScale,
        -center.z * normScale
      ),
      new THREE.Quaternion(),
      new THREE.Vector3(normScale, normScale, normScale)
    );

    const extracted: ExtractedSubMesh[] = [];
    let idx = 0;

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const baseMat = rawMats[0];
      if (!baseMat) return;

      const bakedGeom = obj.geometry.clone();
      const combined = new THREE.Matrix4().multiplyMatrices(
        normMatrix,
        obj.matrixWorld
      );
      bakedGeom.applyMatrix4(combined);
      bakedGeom.computeBoundingSphere();

      const { mat, isFoliage } = cloneAndFixMaterial(
        baseMat,
        obj.name,
        windSway
      );
      extracted.push({
        key: `${obj.uuid}-${idx++}`,
        geometry: bakedGeom,
        material: mat,
        isFoliage,
      });
    });

    return extracted;
  }, [gltf.scene, targetHeight, windSway]);

  useEffect(() => {
    return () => {
      for (const p of parts) {
        p.geometry.dispose();
        p.material.dispose();
      }
    };
  }, [parts]);

  useFrame((state) => {
    if (windSway) {
      SHARED_WIND_TIME.value = state.clock.elapsedTime;
    }
  });

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const count = instances.length;

    parts.forEach((_, pi) => {
      const im = meshRefs.current[pi];
      if (!im) return;

      for (let i = 0; i < count; i++) {
        const it = instances[i];
        const s = it.scale * baseScale;
        dummy.position.set(it.x, it.y ?? 0, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      }

      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
    });
  }, [parts, instances, baseScale]);

  if (instances.length === 0 || parts.length === 0) return null;

  return (
    <group>
      {parts.map((part, i) => (
        <instancedMesh
          key={part.key}
          ref={(el) => {
            meshRefs.current[i] = el;
          }}
          args={[part.geometry, part.material, instances.length]}
          castShadow={part.isFoliage ? castShadow && !IS_MOBILE_GPU : castShadow}
          receiveShadow={part.isFoliage ? false : receiveShadow}
          frustumCulled={false}
        />
      ))}
    </group>
  );
}

/**
 * Shared multi-material InstancedMesh renderer for Draco-compressed Ghibli GLBs
 * (trees, bushes, rocks, and wind-swaying grass).
 */
export default function InstancedGLBForest({
  instances,
  modelPath = TREE_PINE_PATH,
  targetHeight,
  castShadow = !IS_MOBILE_GPU,
  receiveShadow = true,
  baseScale = 1,
  windSway = false,
}: {
  instances: TreeInstanceItem[];
  modelPath?: string;
  targetHeight?: number;
  palette?: "pine" | "sakura";
  castShadow?: boolean;
  receiveShadow?: boolean;
  baseScale?: number;
  windSway?: boolean;
}) {
  return (
    <ModelErrorBoundary>
      <Suspense fallback={null}>
        <InstancedGLBInner
          instances={instances}
          modelPath={modelPath}
          targetHeight={targetHeight}
          castShadow={castShadow}
          receiveShadow={receiveShadow}
          baseScale={baseScale}
          windSway={windSway}
        />
      </Suspense>
    </ModelErrorBoundary>
  );
}

useGLTF.preload(TREE_PINE_PATH, true);
useGLTF.preload(TREE_SAKURA_PATH, true);
useGLTF.preload(BUSH_MODEL_PATH, true);
useGLTF.preload(ROCK_MODEL_PATH, true);
useGLTF.preload(GRASS_PLAIN_PATH, true);
useGLTF.preload(GRASS_CLUMP_PATH, true);
