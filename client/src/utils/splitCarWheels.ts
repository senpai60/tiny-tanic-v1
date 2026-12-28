import * as THREE from "three";

export interface ExtractedWheel {
  key: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  hub: [number, number, number];
  radius: number;
  isFront: boolean;
}

export interface ExtractedCarParts {
  bodyMeshes: Array<{
    key: string;
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    castShadow: boolean;
  }>;
  wheels: ExtractedWheel[];
}

function buildSubGeometry(
  nonIndexedPos: Float32Array,
  nonIndexedNor: Float32Array | null,
  nonIndexedUv: Float32Array | null,
  triIndices: number[],
  originX = 0,
  originY = 0,
  originZ = 0
): THREE.BufferGeometry {
  const n = triIndices.length;
  const pos = new Float32Array(n * 9);
  const nor = nonIndexedNor ? new Float32Array(n * 9) : null;
  const uv = nonIndexedUv ? new Float32Array(n * 6) : null;

  for (let i = 0; i < n; i++) {
    const t = triIndices[i];
    const s9 = t * 9;
    const d9 = i * 9;
    for (let k = 0; k < 3; k++) {
      pos[d9 + k * 3] = nonIndexedPos[s9 + k * 3] - originX;
      pos[d9 + k * 3 + 1] = nonIndexedPos[s9 + k * 3 + 1] - originY;
      pos[d9 + k * 3 + 2] = nonIndexedPos[s9 + k * 3 + 2] - originZ;
      if (nor && nonIndexedNor) {
        nor[d9 + k * 3] = nonIndexedNor[s9 + k * 3];
        nor[d9 + k * 3 + 1] = nonIndexedNor[s9 + k * 3 + 1];
        nor[d9 + k * 3 + 2] = nonIndexedNor[s9 + k * 3 + 2];
      }
    }
    if (uv && nonIndexedUv) {
      const s6 = t * 6;
      const d6 = i * 6;
      for (let j = 0; j < 6; j++) uv[d6 + j] = nonIndexedUv[s6 + j];
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  if (nor) g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  else g.computeVertexNormals();
  if (uv) g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

/**
 * Splits a merged single-mesh car GLB (like Sketchfab's Jeep Renegade) into:
 *   - bodyMeshes (static normalized chassis/glass)
 *   - wheels (4 true connected-component tire+rim meshes centered at their exact axle hubs!)
 * Allows full 4-wheel rolling rotation AND front-wheel steering pivot with zero body artifacts.
 */
export function extractNormalizedCarParts(
  root: THREE.Object3D,
  targetLength: number,
  rotY: number
): ExtractedCarParts {
  root.updateMatrixWorld(true);

  const rawBounds = new THREE.Box3().setFromObject(root);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBounds.getSize(rawSize);
  rawBounds.getCenter(rawCenter);

  const longest = Math.max(0.01, rawSize.x, rawSize.z);
  const normScale = targetLength / longest;

  const rotMatrix = new THREE.Matrix4().makeRotationY(rotY);
  const normMatrix = new THREE.Matrix4()
    .compose(
      new THREE.Vector3(
        -rawCenter.x * normScale,
        -rawBounds.min.y * normScale,
        -rawCenter.z * normScale
      ),
      new THREE.Quaternion(),
      new THREE.Vector3(normScale, normScale, normScale)
    )
    .premultiply(rotMatrix);

  const bodyMeshes: ExtractedCarParts["bodyMeshes"] = [];
  const wheels: ExtractedWheel[] = [];
  let keyCounter = 0;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const baseMat = rawMats[0];
    if (!baseMat) return;

    const mat = baseMat.clone();
    const std = mat as THREE.MeshStandardMaterial;
    const matName = (mat.name || "").toLowerCase();
    const isGlass =
      matName.includes("glass") ||
      matName.includes("window") ||
      matName.includes("windshield") ||
      (std.transparent && std.opacity < 0.9);
    if (std.isMeshStandardMaterial) {
      std.envMapIntensity = 0.8;
      std.needsUpdate = true;
    }

    const combined = new THREE.Matrix4().multiplyMatrices(
      normMatrix,
      obj.matrixWorld
    );
    const cloned = obj.geometry.clone();
    cloned.applyMatrix4(combined);
    const nonIdx = cloned.index ? cloned.toNonIndexed() : cloned;
    if (nonIdx !== cloned) cloned.dispose();

    const posAttr = nonIdx.attributes.position as THREE.BufferAttribute;
    const norAttr = nonIdx.attributes.normal as THREE.BufferAttribute | undefined;
    const uvAttr = nonIdx.attributes.uv as THREE.BufferAttribute | undefined;
    const posArr = posAttr.array as Float32Array;
    const norArr = norAttr ? (norAttr.array as Float32Array) : null;
    const uvArr = uvAttr ? (uvAttr.array as Float32Array) : null;
    const nTris = Math.floor(posAttr.count / 3);

    // Quick Union-Find on quantized vertex positions to isolate true wheel components
    const parent = new Int32Array(nTris);
    for (let i = 0; i < nTris; i++) parent[i] = i;
    const find = (a: number): number => {
      let x = a;
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const union = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };

    const vMap = new Map<string, number>();
    for (let t = 0; t < nTris; t++) {
      const base = t * 9;
      for (let k = 0; k < 3; k++) {
        const vx = posArr[base + k * 3];
        const vy = posArr[base + k * 3 + 1];
        const vz = posArr[base + k * 3 + 2];
        const key = `${Math.round(vx * 500)},${Math.round(vy * 500)},${Math.round(vz * 500)}`;
        const prev = vMap.get(key);
        if (prev !== undefined) union(t, prev);
        else vMap.set(key, t);
      }
    }

    const comps = new Map<
      number,
      { tris: number[]; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
    >();
    for (let t = 0; t < nTris; t++) {
      const r = find(t);
      let c = comps.get(r);
      if (!c) {
        c = {
          tris: [],
          minX: Infinity,
          maxX: -Infinity,
          minY: Infinity,
          maxY: -Infinity,
          minZ: Infinity,
          maxZ: -Infinity,
        };
        comps.set(r, c);
      }
      c.tris.push(t);
      const base = t * 9;
      for (let k = 0; k < 3; k++) {
        const vx = posArr[base + k * 3];
        const vy = posArr[base + k * 3 + 1];
        const vz = posArr[base + k * 3 + 2];
        if (vx < c.minX) c.minX = vx;
        if (vx > c.maxX) c.maxX = vx;
        if (vy < c.minY) c.minY = vy;
        if (vy > c.maxY) c.maxY = vy;
        if (vz < c.minZ) c.minZ = vz;
        if (vz > c.maxZ) c.maxZ = vz;
      }
    }

    const wheelCompIds = new Set<number>();
    const bodyTris: number[] = [];

    if (!isGlass && nTris >= 400) {
      for (const [cid, c] of comps.entries()) {
        const h = c.maxY - c.minY;
        const d = c.maxZ - c.minZ;
        const cx = (c.minX + c.maxX) / 2;
        const isWheel =
          c.minY < 0.18 &&
          c.maxY < 1.15 &&
          h > 0.35 &&
          d > 0.35 &&
          Math.abs(cx) > 0.45 &&
          c.tris.length >= 100 &&
          c.tris.length <= 900;
        if (isWheel) {
          wheelCompIds.add(cid);
          const hubX = cx;
          const hubY = (c.minY + c.maxY) / 2;
          const hubZ = (c.minZ + c.maxZ) / 2;
          wheels.push({
            key: `wheel-${keyCounter++}`,
            geometry: buildSubGeometry(
              posArr,
              norArr,
              uvArr,
              c.tris,
              hubX,
              hubY,
              hubZ
            ),
            material: mat,
            hub: [hubX, hubY, hubZ],
            radius: Math.max(0.25, h / 2),
            isFront: hubZ < 0,
          });
        }
      }
    }

    if (wheelCompIds.size === 0) {
      nonIdx.computeBoundingSphere();
      bodyMeshes.push({
        key: `body-${keyCounter++}`,
        geometry: nonIdx,
        material: mat,
        castShadow: !isGlass,
      });
    } else {
      for (const [cid, c] of comps.entries()) {
        if (!wheelCompIds.has(cid)) {
          for (let i = 0; i < c.tris.length; i++) bodyTris.push(c.tris[i]);
        }
      }
      nonIdx.dispose();
      bodyMeshes.push({
        key: `body-${keyCounter++}`,
        geometry: buildSubGeometry(posArr, norArr, uvArr, bodyTris),
        material: mat,
        castShadow: !isGlass,
      });
    }
  });

  return { bodyMeshes, wheels };
}
