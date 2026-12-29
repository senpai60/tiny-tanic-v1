export interface CircleObstacle {
  x: number;
  z: number;
  r: number;
}

export interface BoxObstacle {
  x: number;
  z: number;
  hx: number;
  hz: number;
  cosY: number;
  sinY: number;
}

const circleGroups = new Map<string, CircleObstacle[]>();
const boxGroups = new Map<string, BoxObstacle[]>();

/**
 * Registers a named group of circular XZ obstacle colliders (e.g., giant tree trunks ONLY,
 * never overhead canopies!). Returns an unregister callback.
 */
export function registerCircleObstacles(
  key: string,
  items: CircleObstacle[]
): () => void {
  circleGroups.set(key, items);
  return () => {
    circleGroups.delete(key);
  };
}

/**
 * Registers a named group of oriented rectangular XZ wall colliders (e.g., wall_town_jp).
 * Returns an unregister callback.
 */
export function registerBoxObstacles(
  key: string,
  items: BoxObstacle[]
): () => void {
  boxGroups.set(key, items);
  return () => {
    boxGroups.delete(key);
  };
}

/**
 * Fast zero-allocation circle-vs-obstacles pushback used by HubCar (front/rear axle probes)
 * and HubPlayer (walking capsule). Returns true if any collision pushed the entity out.
 */
export function resolveObstaclePush(
  x: number,
  z: number,
  radius: number,
  out: { x: number; z: number; hit: boolean; nx: number; nz: number }
): void {
  let px = x;
  let pz = z;
  let hit = false;
  let lnx = 0;
  let lnz = 0;

  for (const list of circleGroups.values()) {
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const dx = px - c.x;
      const dz = pz - c.z;
      const minD = c.r + radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minD * minD) {
        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dx / dist;
        const nz = dz / dist;
        const pen = minD - dist;
        px += nx * pen;
        pz += nz * pen;
        lnx = nx;
        lnz = nz;
        hit = true;
      }
    }
  }

  for (const list of boxGroups.values()) {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      // Fast coarse bounding-radius reject before rotating into box local frame
      const maxSpan = b.hx + b.hz + radius;
      const dx = px - b.x;
      const dz = pz - b.z;
      if (Math.abs(dx) > maxSpan || Math.abs(dz) > maxSpan) continue;

      // World -> Box local (matches Three.js rotation.y = rotY: localX = dx*cos - dz*sin, localZ = dx*sin + dz*cos)
      const lx = dx * b.cosY - dz * b.sinY;
      const lz = dx * b.sinY + dz * b.cosY;
      const clx = Math.max(-b.hx, Math.min(b.hx, lx));
      const clz = Math.max(-b.hz, Math.min(b.hz, lz));
      const ex = lx - clx;
      const ez = lz - clz;
      const distSq = ex * ex + ez * ez;

      if (distSq < radius * radius) {
        let nlx: number;
        let nlz: number;
        let pen: number;
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          nlx = ex / dist;
          nlz = ez / dist;
          pen = radius - dist;
        } else {
          // Inside box: push out along nearest thin face
          const ox = b.hx - Math.abs(lx);
          const oz = b.hz - Math.abs(lz);
          if (ox < oz) {
            nlx = lx >= 0 ? 1 : -1;
            nlz = 0;
            pen = ox + radius;
          } else {
            nlx = 0;
            nlz = lz >= 0 ? 1 : -1;
            pen = oz + radius;
          }
        }
        // Rotate normal back to world space
        const nx = nlx * b.cosY + nlz * b.sinY;
        const nz = -nlx * b.sinY + nlz * b.cosY;
        px += nx * pen;
        pz += nz * pen;
        lnx = nx;
        lnz = nz;
        hit = true;
      }
    }
  }

  out.x = px;
  out.z = pz;
  out.hit = hit;
  out.nx = lnx;
  out.nz = lnz;
}
