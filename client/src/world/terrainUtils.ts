import * as THREE from "three";

export type RoadSurface = "asphalt_yellow" | "alpine_tarmac" | "gravel";
export type RoadEdge = "none" | "guardrail" | "stone_wall";

export interface RoadDef {
  id: string;
  points: [number, number, number][];
  width: number;
  surface: RoadSurface;
  leftEdge: RoadEdge;
  rightEdge: RoadEdge;
  chevrons: boolean;
}

export interface PropEntry {
  x: number;
  z: number;
  scale: number;
  rotY: number;
}

export interface LandmarkPose {
  x: number;
  z: number;
  rotY: number;
}

export interface OverlookMarker extends LandmarkPose {
  name: string;
}

export interface ForestMapData {
  terrain: {
    size: number;
    segments: number;
    heights: number[];
  };
  roads: RoadDef[];
  props: {
    trees: PropEntry[];
    rocks: PropEntry[];
    bushes: PropEntry[];
  };
  landmarks: {
    spawn: LandmarkPose;
    boatYard: LandmarkPose;
    riverDock: LandmarkPose;
    overlooks: OverlookMarker[];
  };
}

export type TerrainBrushMode = "raise" | "lower" | "smooth" | "flatten" | "ridge";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function hash2(ix: number, iz: number): number {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbmRidge(x: number, z: number): number {
  let val = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    const n = smoothNoise(x * freq, z * freq);
    const ridge = 1 - Math.abs(n * 2 - 1);
    val += ridge * ridge * amp;
    freq *= 2.04;
    amp *= 0.48;
  }
  return val;
}

/**
 * Fast O(1) bilinear terrain height lookup for any world (x, z).
 */
export function getTerrainHeight(
  x: number,
  z: number,
  mapData: ForestMapData
): number {
  const { size, segments, heights } = mapData.terrain;
  const half = size / 2;
  const stride = segments + 1;
  const gx = Math.max(0, Math.min(segments - 0.0001, ((x + half) / size) * segments));
  const gz = Math.max(0, Math.min(segments - 0.0001, ((z + half) / size) * segments));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;

  const h00 = heights[iz * stride + ix] ?? 0;
  const h10 = heights[iz * stride + ix + 1] ?? h00;
  const h01 = heights[(iz + 1) * stride + ix] ?? h00;
  const h11 = heights[(iz + 1) * stride + ix + 1] ?? h00;

  const hx0 = h00 + (h10 - h00) * fx;
  const hx1 = h01 + (h11 - h01) * fx;
  return hx0 + (hx1 - hx0) * fz;
}

/**
 * Fast O(1) central-difference surface normal lookup.
 */
export function getTerrainNormal(
  x: number,
  z: number,
  mapData: ForestMapData,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const step = mapData.terrain.size / mapData.terrain.segments;
  const hL = getTerrainHeight(x - step, z, mapData);
  const hR = getTerrainHeight(x + step, z, mapData);
  const hD = getTerrainHeight(x, z - step, mapData);
  const hU = getTerrainHeight(x, z + step, mapData);
  return out.set(hL - hR, 2 * step, hD - hU).normalize();
}

export function applyTerrainBrush(
  mapData: ForestMapData,
  cx: number,
  cz: number,
  radius: number,
  strength: number,
  mode: TerrainBrushMode,
  flattenTargetY = 0
): number[] {
  const { size, segments } = mapData.terrain;
  const heights = mapData.terrain.heights.slice();
  const stride = segments + 1;
  const half = size / 2;
  const step = size / segments;

  const minIx = Math.max(0, Math.floor((cx - radius + half) / step));
  const maxIx = Math.min(segments, Math.ceil((cx + radius + half) / step));
  const minIz = Math.max(0, Math.floor((cz - radius + half) / step));
  const maxIz = Math.min(segments, Math.ceil((cz + radius + half) / step));

  for (let iz = minIz; iz <= maxIz; iz++) {
    const wz = -half + iz * step;
    for (let ix = minIx; ix <= maxIx; ix++) {
      const wx = -half + ix * step;
      const dist = Math.hypot(wx - cx, wz - cz);
      if (dist > radius) continue;
      const falloff = Math.pow(1 - dist / radius, 1.8);
      const idx = iz * stride + ix;
      const h = heights[idx];

      if (mode === "raise") {
        heights[idx] = round2(Math.min(110, h + strength * falloff * 1.4));
      } else if (mode === "lower") {
        heights[idx] = round2(Math.max(-18, h - strength * falloff * 1.4));
      } else if (mode === "flatten") {
        heights[idx] = round2(h + (flattenTargetY - h) * Math.min(1, falloff * strength * 0.6));
      } else if (mode === "smooth") {
        let sum = h;
        let cnt = 1;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = ix + dx;
          const nz = iz + dz;
          if (nx >= 0 && nx <= segments && nz >= 0 && nz <= segments) {
            sum += mapData.terrain.heights[nz * stride + nx];
            cnt++;
          }
        }
        const avg = sum / cnt;
        heights[idx] = round2(h + (avg - h) * Math.min(1, falloff * strength * 0.7));
      } else if (mode === "ridge") {
        const n = fbmRidge(wx * 0.022 + 3.1, wz * 0.022 + 7.4);
        heights[idx] = round2(Math.min(120, h + n * strength * falloff * 2.6));
      }
    }
  }

  return heights;
}

export interface SampledRoadPoint {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
}

export function sampleRoadSpline(road: RoadDef, sampleSpacing = 4): SampledRoadPoint[] {
  if (road.points.length < 2) return [];
  const curve = new THREE.CatmullRomCurve3(
    road.points.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    false,
    "catmullrom",
    0.5
  );
  const len = curve.getLength();
  const count = Math.max(8, Math.round(len / sampleSpacing));
  const out: SampledRoadPoint[] = [];

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const pt = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const tl = Math.hypot(tan.x, tan.z) || 1;
    const tx = tan.x / tl;
    const tz = tan.z / tl;
    out.push({
      x: pt.x,
      y: pt.y,
      z: pt.z,
      tx,
      tz,
      nx: -tz,
      nz: tx,
    });
  }
  return out;
}

export function isPointNearAnyRoad(
  x: number,
  z: number,
  roads: RoadDef[],
  padding = 2.0
): boolean {
  for (const r of roads) {
    const pts = sampleRoadSpline(r, 6);
    const threshold = r.width / 2 + padding;
    for (let i = 0; i < pts.length; i++) {
      if (Math.hypot(x - pts[i].x, z - pts[i].z) <= threshold) return true;
    }
  }
  return false;
}

/**
 * Smoothly grades terrain heightmap beneath ALL road ribbons (flat across road width
 * + smooth embankment falloff outward) so hairpins cut realistic cliffs into mountains!
 */
export function carveRoadsIntoTerrain(mapData: ForestMapData): number[] {
  const { size, segments } = mapData.terrain;
  const heights = mapData.terrain.heights.slice();
  const stride = segments + 1;
  const half = size / 2;
  const step = size / segments;

  const samples: Array<{ x: number; y: number; z: number; hw: number; blend: number }> = [];
  for (const road of mapData.roads) {
    const pts = sampleRoadSpline(road, 3.0);
    const hw = road.width * 0.56;
    const blend = hw + 14;
    for (const p of pts) {
      samples.push({ x: p.x, y: p.y, z: p.z, hw, blend });
    }
  }
  if (samples.length === 0) return heights;

  for (let iz = 0; iz <= segments; iz++) {
    const wz = -half + iz * step;
    for (let ix = 0; ix <= segments; ix++) {
      const wx = -half + ix * step;
      let bestDist = Infinity;
      let bestSample = samples[0];

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const dx = wx - s.x;
        if (Math.abs(dx) > s.blend) continue;
        const dz = wz - s.z;
        if (Math.abs(dz) > s.blend) continue;
        const d = Math.hypot(dx, dz);
        if (d < bestDist) {
          bestDist = d;
          bestSample = s;
        }
      }

      if (bestDist <= bestSample.blend) {
        const idx = iz * stride + ix;
        if (bestDist <= bestSample.hw) {
          heights[idx] = round2(bestSample.y);
        } else {
          const t = (bestDist - bestSample.hw) / (bestSample.blend - bestSample.hw);
          const smooth = t * t * (3 - 2 * t);
          heights[idx] = round2(bestSample.y + (heights[idx] - bestSample.y) * smooth);
        }
      }
    }
  }

  return heights;
}

export function createFlatMapData(): ForestMapData {
  const size = 600;
  const segments = 128;
  const heights = new Array<number>((segments + 1) * (segments + 1)).fill(0);
  return {
    terrain: { size, segments, heights },
    roads: [
      {
        id: "main-road",
        points: [
          [0, 0, 140],
          [0, 0, 50],
          [0, 0, -50],
          [0, 0, -160],
        ],
        width: 9.5,
        surface: "asphalt_yellow",
        leftEdge: "guardrail",
        rightEdge: "guardrail",
        chevrons: true,
      },
    ],
    props: { trees: [], rocks: [], bushes: [] },
    landmarks: {
      spawn: { x: 0, z: 132, rotY: 0 },
      boatYard: { x: 18, z: 0, rotY: Math.PI / 2 },
      riverDock: { x: 0, z: -175, rotY: 0 },
      overlooks: [{ x: -16, z: -60, rotY: 0.6, name: "Valley Overlook" }],
    },
  };
}

/**
 * Generates a scenic Alpine Mountain Valley starter layout with towering perimeter
 * peaks, hairpin switchback climb, forest-tunnel asphalt road, stone walls,
 * guardrails, Boat Yard plateau, overlook, and coastal River Launch Dock.
 */
export function createAlpineValleyMapData(): ForestMapData {
  const size = 600;
  const segments = 128;
  const stride = segments + 1;
  const half = size / 2;
  const step = size / segments;
  const heights = new Array<number>(stride * stride).fill(0);

  for (let iz = 0; iz <= segments; iz++) {
    const wz = -half + iz * step;
    for (let ix = 0; ix <= segments; ix++) {
      const wx = -half + ix * step;
      const distFromCenter = Math.hypot(wx * 0.9, wz * 0.85) / 280;
      const ridge = fbmRidge(wx * 0.011 + 2.4, wz * 0.011 + 5.7);
      const baseValley = Math.max(0, distFromCenter - 0.35);
      // Slope gently down toward north River Dock shoreline (z < -190)
      const dockFade = wz < -180 ? Math.max(0, 1 - (-180 - wz) / 65) : 1;
      const h = (baseValley * baseValley * 58 + ridge * 26 * Math.min(1, baseValley + 0.15)) * dockFade;
      heights[iz * stride + ix] = round2(wz < -235 ? -2.2 : h);
    }
  }

  const roads: RoadDef[] = [
    {
      id: "alpine-pass",
      points: [
        [-115, 3, 210],
        [-105, 5, 130],
        [-35, 12, 85],
        [65, 18, 55],
        [108, 22, -5],
        [45, 24, -68],
        [-35, 19, -92],
        [-85, 11, -135],
        [-32, 3, -178],
        [0, 0.5, -212],
      ],
      width: 9.8,
      surface: "asphalt_yellow",
      leftEdge: "guardrail",
      rightEdge: "stone_wall",
      chevrons: true,
    },
  ];

  const base: ForestMapData = {
    terrain: { size, segments, heights },
    roads,
    props: { trees: [], rocks: [], bushes: [] },
    landmarks: {
      spawn: { x: -115, z: 204, rotY: -0.1 },
      boatYard: { x: 108, z: -5, rotY: -0.7 },
      riverDock: { x: 0, z: -214, rotY: 0 },
      overlooks: [{ x: 45, z: -68, rotY: -0.4, name: "Alpine Overlook" }],
    },
  };

  base.terrain.heights = carveRoadsIntoTerrain(base);

  // Also flatten Boat Yard & Spawn plateaus cleanly
  base.terrain.heights = applyTerrainBrush(base, -115, 204, 18, 1.0, "flatten", 3);
  base.terrain.heights = applyTerrainBrush(base, 108, -5, 22, 1.0, "flatten", 22);
  base.terrain.heights = applyTerrainBrush(base, 0, -214, 22, 1.0, "flatten", 0.5);

  // Populate lush forest-tunnel pine trees, boulders & bushes strictly off roads
  const pts = sampleRoadSpline(roads[0], 5);
  const trees: PropEntry[] = [];
  const rocks: PropEntry[] = [];
  const bushes: PropEntry[] = [];

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    for (const side of [-1, 1] as const) {
      const r1 = hash2(i * 11 + side * 3, 7);
      const r2 = hash2(i * 19 + side * 5, 13);
      const tx = p.x + p.nx * side * (roads[0].width / 2 + 5.2 + r1 * 12);
      const tz = p.z + p.nz * side * (roads[0].width / 2 + 5.2 + r1 * 12);
      if (Math.hypot(tx - 108, tz + 5) < 16 || Math.hypot(tx + 115, tz - 204) < 14) continue;
      if (!isPointNearAnyRoad(tx, tz, roads, 3.8)) {
        trees.push({ x: round2(tx), z: round2(tz), scale: round2(0.85 + r2 * 0.65), rotY: round2(r1 * 6.28) });
      }
      if (i % 3 === 0) {
        const bx = p.x + p.nx * side * (roads[0].width / 2 + 3.1 + r2 * 3.8);
        const bz = p.z + p.nz * side * (roads[0].width / 2 + 3.1 + r2 * 3.8);
        if (!isPointNearAnyRoad(bx, bz, roads, 1.8)) {
          bushes.push({ x: round2(bx), z: round2(bz), scale: round2(0.6 + r1 * 0.7), rotY: round2(r2 * 6.28) });
        }
      }
      if (i % 4 === 0 && r2 > 0.35) {
        const rx = p.x + p.nx * side * (roads[0].width / 2 + 4.8 + r1 * 14);
        const rz = p.z + p.nz * side * (roads[0].width / 2 + 4.8 + r1 * 14);
        if (!isPointNearAnyRoad(rx, rz, roads, 3.2)) {
          rocks.push({ x: round2(rx), z: round2(rz), scale: round2(0.9 + r1 * 1.8), rotY: round2(r2 * 6.28) });
        }
      }
    }
  }

  // Background valley pines across distant slopes
  for (let i = 0; i < 180; i++) {
    const rx = hash2(i * 7 + 3, 21);
    const rz = hash2(i * 13 + 9, 41);
    const x = -265 + rx * 530;
    const z = -195 + rz * 440;
    if (Math.hypot(x - 108, z + 5) < 18 || isPointNearAnyRoad(x, z, roads, 6.5)) continue;
    trees.push({ x: round2(x), z: round2(z), scale: round2(0.9 + rx * 0.9), rotY: round2(rz * 6.28) });
  }

  base.props = { trees, rocks, bushes };
  return base;
}
