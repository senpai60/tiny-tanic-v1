import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { IS_MOBILE_GPU } from "../../utils/device";

const TREE_MODEL_PATH = "/models/pine_tree.glb";
const TARGET_TREE_HEIGHT = 12.0;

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
    label.includes("pine") ||
    label.includes("frond")
  ) {
    return true;
  }
  return Boolean(
    std.transparent || std.alphaMap || std.alphaTest > 0 || std.opacity < 0.99
  );
}

function cloneAndFixMaterial(
  src: THREE.Material,
  meshName: string
): { mat: THREE.Material; isFoliage: boolean } {
  const cloned = src.clone();
  const foliage = isFoliageMaterial(cloned, meshName);
  const std = cloned as THREE.MeshStandardMaterial;

  if (std.isMeshStandardMaterial) {
    if (foliage) {
      std.alphaTest = 0.5;
      std.transparent = false;
      std.depthWrite = true;
      std.side = THREE.DoubleSide;
      std.roughness = 0.9;
      std.envMapIntensity = 0.6;
    } else {
      std.roughness = Math.max(0.85, std.roughness ?? 0.9);
      std.envMapIntensity = 0.45;
    }
    std.needsUpdate = true;
  }

  return { mat: cloned, isFoliage: foliage };
}

function InstancedPineInner({
  instances,
  castShadow = !IS_MOBILE_GPU,
  receiveShadow = true,
  baseScale = 1,
}: {
  instances: TreeInstanceItem[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  baseScale?: number;
}) {
  const gltf = useGLTF(TREE_MODEL_PATH, true);
  const meshRefs = useRef<(THREE.InstancedMesh | null)[]>([]);

  // Extract all sub-meshes once, baking local-to-root world transform + height normalization
  const parts = useMemo<ExtractedSubMesh[]>(() => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    bounds.getSize(size);
    bounds.getCenter(center);

    const height = Math.max(0.01, size.y);
    const normScale = TARGET_TREE_HEIGHT / height;

    // Ground trunk bottom strictly at y = 0, centered on X/Z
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

      const { mat, isFoliage } = cloneAndFixMaterial(baseMat, obj.name);
      extracted.push({
        key: `${obj.uuid}-${idx++}`,
        geometry: bakedGeom,
        material: mat,
        isFoliage,
      });
    });

    return extracted;
  }, [gltf.scene]);

  useEffect(() => {
    return () => {
      for (const p of parts) {
        p.geometry.dispose();
        p.material.dispose();
      }
    };
  }, [parts]);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const count = instances.length;

    parts.forEach((part, pi) => {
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

        const t = it.tint ?? (Math.sin(i * 17.3) * 0.5 + 0.5);
        if (part.isFoliage) {
          // Subtle natural pine green shade variance so trees don't look copy-pasted
          color.setHSL(0.32 + (t - 0.5) * 0.04, 0.08 + t * 0.08, 0.86 + (t - 0.5) * 0.22);
        } else {
          // Subtle bark tone variance
          color.setHSL(0.07, 0.06, 0.88 + (t - 0.5) * 0.16);
        }
        im.setColorAt(i, color);
      }

      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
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
          castShadow={castShadow}
          receiveShadow={receiveShadow}
          frustumCulled={false}
        />
      ))}
    </group>
  );
}

/**
 * Ultra-optimized shared InstancedMesh forest renderer for /models/pine_tree.glb.
 * Renders only ~2 draw calls total regardless of tree count!
 */
export default function InstancedGLBForest({
  instances,
  castShadow = !IS_MOBILE_GPU,
  receiveShadow = true,
  baseScale = 1,
}: {
  instances: TreeInstanceItem[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  baseScale?: number;
}) {
  return (
    <ModelErrorBoundary>
      <Suspense fallback={null}>
        <InstancedPineInner
          instances={instances}
          castShadow={castShadow}
          receiveShadow={receiveShadow}
          baseScale={baseScale}
        />
      </Suspense>
    </ModelErrorBoundary>
  );
}

useGLTF.preload(TREE_MODEL_PATH, true);
