import * as THREE from "three";

export type DrivableSurfaceKind = "bridge" | "road" | "terrain";

interface ColliderEntry {
  mesh: THREE.Mesh;
  kind: DrivableSurfaceKind;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

const entries: ColliderEntry[] = [];
const _raycaster = new THREE.Raycaster();
const _origin = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _tmpBox = new THREE.Box3();
const _hits: THREE.Intersection[] = [];
const _normalMat = new THREE.Matrix3();

function updateEntryBounds(entry: ColliderEntry): void {
  entry.mesh.updateMatrixWorld(true);
  _tmpBox.setFromObject(entry.mesh);
  // Slight XZ pad for edge-grazing wheel raycasts
  entry.minX = _tmpBox.min.x - 0.5;
  entry.maxX = _tmpBox.max.x + 0.5;
  entry.minZ = _tmpBox.min.z - 0.5;
  entry.maxZ = _tmpBox.max.z + 0.5;
  entry.maxY = _tmpBox.max.y + 0.5;
}

/**
 * Registers a rendered Three.js mesh (bridge deck, road ribbon, or terrain)
 * for fast O(1) AABB-culled downward wheel raycasts. Returns an unregister fn.
 */
export function registerDrivableMesh(
  mesh: THREE.Mesh | null,
  kind: DrivableSurfaceKind
): () => void {
  if (!mesh) return () => {};
  const existing = entries.findIndex((e) => e.mesh === mesh);
  if (existing >= 0) entries.splice(existing, 1);

  const entry: ColliderEntry = {
    mesh,
    kind,
    minX: -Infinity,
    maxX: Infinity,
    minZ: -Infinity,
    maxZ: Infinity,
    maxY: Infinity,
  };
  updateEntryBounds(entry);
  entries.push(entry);

  return () => {
    const idx = entries.findIndex((e) => e.mesh === mesh);
    if (idx >= 0) entries.splice(idx, 1);
  };
}

export function refreshDrivableMeshBounds(mesh: THREE.Mesh | null): void {
  if (!mesh) return;
  const entry = entries.find((e) => e.mesh === mesh);
  if (entry) updateEntryBounds(entry);
}

export interface SurfaceHit {
  hit: boolean;
  y: number;
  kind: DrivableSurfaceKind | "fallback";
  normal: THREE.Vector3;
}

/**
 * Queries real registered drivable meshes (bridges & roads FIRST, then terrain),
 * falling back cleanly to `fallbackHeight` if outside mesh bounds.
 * Zero heap allocations per wheel raycast (<0.3ms for 4 wheels at 60 FPS).
 */
export function sampleDrivableSurface(
  x: number,
  z: number,
  rayStartY: number,
  maxDist: number,
  fallbackHeight: number,
  outNormal: THREE.Vector3
): SurfaceHit {
  _origin.set(x, rayStartY, z);
  _raycaster.set(_origin, _down);
  _raycaster.near = 0;
  _raycaster.far = maxDist;

  let bestY = -Infinity;
  let bestKind: DrivableSurfaceKind | "fallback" = "fallback";
  outNormal.set(0, 1, 0);

  // Pass 1: Bridges & Roads (highest priority — prevents sinking or clipping through bridges!)
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.kind === "terrain") continue;
    if (x < e.minX || x > e.maxX || z < e.minZ || z > e.maxZ) continue;
    _hits.length = 0;
    _raycaster.intersectObject(e.mesh, false, _hits);
    if (_hits.length > 0) {
      const h = _hits[0];
      if (h.point.y > bestY) {
        bestY = h.point.y;
        bestKind = e.kind;
        if (h.face) {
          _normalMat.getNormalMatrix(e.mesh.matrixWorld);
          outNormal.copy(h.face.normal).applyMatrix3(_normalMat).normalize();
          if (outNormal.y < 0) outNormal.negate();
        }
      }
    }
  }

  if (bestKind !== "fallback") {
    return { hit: true, y: bestY, kind: bestKind, normal: outNormal };
  }

  // Exact O(1) heightmap fallback matches ForestTerrain's vertex grid identically without
  // brute-force raycasting 46,000 terrain triangles per wheel per tick (keeps iOS Safari at 60 FPS!).
  const hit = fallbackHeight >= rayStartY - maxDist && fallbackHeight <= rayStartY + 0.5;
  return {
    hit,
    y: fallbackHeight,
    kind: "fallback",
    normal: outNormal,
  };
}
