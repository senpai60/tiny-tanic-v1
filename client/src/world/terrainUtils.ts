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

export type POIKind =
  | "coffee"
  | "grocery"
  | "gas"
  | "picnic"
  | "waterfall"
  | "overlook"
  | "boatYard"
  | "riverDock";

export interface MapPOI {
  id: string;
  name: string;
  tagline: string;
  kind: POIKind;
  x: number;
  z: number;
  rotY: number;
  zone: string;
}

export interface MapZoneLabel {
  name: string;
  x: number;
  z: number;
}

export interface TownBuilding {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  wallColor: string;
  roofColor: string;
  style: "house" | "shop" | "cabin";
}

export interface SidewalkRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface ForestMapData {
  terrain: {
    size: number;
    segments: number;
    sizeX?: number;
    sizeZ?: number;
    segmentsX?: number;
    segmentsZ?: number;
    heights: number[];
  };
  roads: RoadDef[];
  props: {
    trees: PropEntry[];
    sakuraTrees?: PropEntry[];
    saplings?: PropEntry[];
    rocks: PropEntry[];
    bushes: PropEntry[];
  };
  landmarks: {
    spawn: LandmarkPose;
    boatYard: LandmarkPose;
    riverDock: LandmarkPose;
    overlooks: OverlookMarker[];
  };
  pois?: MapPOI[];
  zones?: MapZoneLabel[];
  buildings?: TownBuilding[];
  streetlamps?: Array<{ x: number; z: number }>;
  sidewalks?: SidewalkRect[];
}

export function getTerrainDims(mapData: ForestMapData) {
  const sizeX = mapData.terrain.sizeX ?? mapData.terrain.size;
  const sizeZ = mapData.terrain.sizeZ ?? mapData.terrain.size;
  const segmentsX = mapData.terrain.segmentsX ?? mapData.terrain.segments;
  const segmentsZ = mapData.terrain.segmentsZ ?? mapData.terrain.segments;
  return {
    sizeX,
    sizeZ,
    segmentsX,
    segmentsZ,
    halfX: sizeX / 2,
    halfZ: sizeZ / 2,
    stride: segmentsX + 1,
    stepX: sizeX / segmentsX,
    stepZ: sizeZ / segmentsZ,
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
 * Fast O(1) bilinear terrain height lookup for rectangular (sizeX x sizeZ) or square worlds.
 */
export function getTerrainHeight(
  x: number,
  z: number,
  mapData: ForestMapData
): number {
  const { heights } = mapData.terrain;
  const { sizeX, sizeZ, segmentsX, segmentsZ, halfX, halfZ, stride } = getTerrainDims(mapData);
  const gx = Math.max(0, Math.min(segmentsX - 0.0001, ((x + halfX) / sizeX) * segmentsX));
  const gz = Math.max(0, Math.min(segmentsZ - 0.0001, ((z + halfZ) / sizeZ) * segmentsZ));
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
  const { stepX, stepZ } = getTerrainDims(mapData);
  const hL = getTerrainHeight(x - stepX, z, mapData);
  const hR = getTerrainHeight(x + stepX, z, mapData);
  const hD = getTerrainHeight(x, z - stepZ, mapData);
  const hU = getTerrainHeight(x, z + stepZ, mapData);
  return out.set((hL - hR) / (2 * stepX), 1, (hD - hU) / (2 * stepZ)).normalize();
}

interface RoadHeightSegment {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  hw: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

let cachedRoadSegs: RoadHeightSegment[] = [];
let cachedRoadsRef: RoadDef[] | null = null;
let cachedHeightsRef: number[] | null = null;

function getRoadHeightSegments(mapData: ForestMapData): RoadHeightSegment[] {
  if (
    cachedRoadsRef === mapData.roads &&
    cachedHeightsRef === mapData.terrain.heights
  ) {
    return cachedRoadSegs;
  }
  const segs: RoadHeightSegment[] = [];
  for (const road of mapData.roads) {
    const pts = sampleRoadSpline(road, 3.0);
    const hw = road.width / 2 + 0.35;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ay = Math.max(a.y, getTerrainHeight(a.x, a.z, mapData)) + 0.16;
      const by = Math.max(b.y, getTerrainHeight(b.x, b.z, mapData)) + 0.16;
      segs.push({
        ax: a.x,
        az: a.z,
        ay,
        bx: b.x,
        bz: b.z,
        by,
        hw,
        minX: Math.min(a.x, b.x) - hw,
        maxX: Math.max(a.x, b.x) + hw,
        minZ: Math.min(a.z, b.z) - hw,
        maxZ: Math.max(a.z, b.z) + hw,
      });
    }
  }
  cachedRoadsRef = mapData.roads;
  cachedHeightsRef = mapData.terrain.heights;
  cachedRoadSegs = segs;
  return segs;
}

/**
 * Exact drivable / walkable surface height matching BOTH the heightmap terrain
 * AND the exact rendered RoadSystem ribbon height (prevents Jeep/players from ever
 * sinking beneath curved roads or canyon trails!).
 */
export function getSurfaceHeight(
  x: number,
  z: number,
  mapData: ForestMapData
): number {
  let y = getTerrainHeight(x, z, mapData);
  const segs = getRoadHeightSegments(mapData);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const lenSq = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / lenSq));
    const px = s.ax + dx * t;
    const pz = s.az + dz * t;
    if (Math.hypot(x - px, z - pz) <= s.hw) {
      const roadY = s.ay + (s.by - s.ay) * t;
      if (roadY > y) y = roadY;
    }
  }
  return y;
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
  const heights = mapData.terrain.heights.slice();
  const { segmentsX, segmentsZ, halfX, halfZ, stride, stepX, stepZ } = getTerrainDims(mapData);

  const minIx = Math.max(0, Math.floor((cx - radius + halfX) / stepX));
  const maxIx = Math.min(segmentsX, Math.ceil((cx + radius + halfX) / stepX));
  const minIz = Math.max(0, Math.floor((cz - radius + halfZ) / stepZ));
  const maxIz = Math.min(segmentsZ, Math.ceil((cz + radius + halfZ) / stepZ));

  for (let iz = minIz; iz <= maxIz; iz++) {
    const wz = -halfZ + iz * stepZ;
    for (let ix = minIx; ix <= maxIx; ix++) {
      const wx = -halfX + ix * stepX;
      const dist = Math.hypot(wx - cx, wz - cz);
      if (dist > radius) continue;
      const falloff = Math.pow(1 - dist / radius, 1.8);
      const idx = iz * stride + ix;
      const h = heights[idx];

      if (mode === "raise") {
        heights[idx] = round2(Math.min(180, h + strength * falloff * 1.4));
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
          if (nx >= 0 && nx <= segmentsX && nz >= 0 && nz <= segmentsZ) {
            sum += mapData.terrain.heights[nz * stride + nx];
            cnt++;
          }
        }
        const avg = sum / cnt;
        heights[idx] = round2(h + (avg - h) * Math.min(1, falloff * strength * 0.7));
      } else if (mode === "ridge") {
        const n = fbmRidge(wx * 0.022 + 3.1, wz * 0.022 + 7.4);
        heights[idx] = round2(Math.min(180, h + n * strength * falloff * 2.6));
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
  const heights = mapData.terrain.heights.slice();
  const { segmentsX, segmentsZ, halfX, halfZ, stride, stepX, stepZ } = getTerrainDims(mapData);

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

  for (let iz = 0; iz <= segmentsZ; iz++) {
    const wz = -halfZ + iz * stepZ;
    for (let ix = 0; ix <= segmentsX; ix++) {
      const wx = -halfX + ix * stepX;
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

export interface RoadRouteResult {
  points: [number, number][];
  distanceM: number;
  estMinutes: number;
}

/**
 * Computes shortest path across the interconnected road network using Dijkstra
 * on sampled road spline vertices (stitching nearby intersections automatically).
 */
export function findShortestRoadPath(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  roads: RoadDef[]
): RoadRouteResult {
  if (roads.length === 0) {
    const d = Math.hypot(endX - startX, endZ - startZ);
    return {
      points: [
        [startX, startZ],
        [endX, endZ],
      ],
      distanceM: d,
      estMinutes: Math.max(0.2, d / 780),
    };
  }

  interface GNode {
    x: number;
    z: number;
    edges: Array<{ to: number; w: number }>;
  }
  const nodes: GNode[] = [];
  const roadNodeGroups: number[][] = [];

  for (const road of roads) {
    const pts = sampleRoadSpline(road, 16);
    const group: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const id = nodes.length;
      nodes.push({ x: pts[i].x, z: pts[i].z, edges: [] });
      group.push(id);
      if (i > 0) {
        const prev = group[i - 1];
        const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        nodes[id].edges.push({ to: prev, w: d });
        nodes[prev].edges.push({ to: id, w: d });
      }
    }
    roadNodeGroups.push(group);
  }

  // Stitch road intersections & nearby highway merge points
  const INTERSECT_DIST = 26;
  for (let a = 0; a < roadNodeGroups.length; a++) {
    for (let b = a + 1; b < roadNodeGroups.length; b++) {
      const ga = roadNodeGroups[a];
      const gb = roadNodeGroups[b];
      for (const ia of ga) {
        for (const ib of gb) {
          const d = Math.hypot(nodes[ia].x - nodes[ib].x, nodes[ia].z - nodes[ib].z);
          if (d <= INTERSECT_DIST) {
            nodes[ia].edges.push({ to: ib, w: d });
            nodes[ib].edges.push({ to: ia, w: d });
          }
        }
      }
    }
  }

  // Attach start & end to their nearest road node
  const nearest = (x: number, z: number): number => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const d = Math.hypot(nodes[i].x - x, nodes[i].z - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

  const sNode = nearest(startX, startZ);
  const eNode = nearest(endX, endZ);

  const n = nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n);
  dist[sNode] = 0;

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u === -1 || u === eNode) break;
    visited[u] = 1;
    for (const e of nodes[u].edges) {
      const nd = dist[u] + e.w;
      if (nd < dist[e.to]) {
        dist[e.to] = nd;
        prev[e.to] = u;
      }
    }
  }

  const pts: [number, number][] = [];
  if (prev[eNode] !== -1 || sNode === eNode) {
    let cur = eNode;
    while (cur !== -1) {
      pts.push([nodes[cur].x, nodes[cur].z]);
      cur = prev[cur];
    }
    pts.reverse();
  }
  const routePts: [number, number][] = [
    [startX, startZ],
    ...pts,
    [endX, endZ],
  ];
  let total = 0;
  for (let i = 1; i < routePts.length; i++) {
    total += Math.hypot(routePts[i][0] - routePts[i - 1][0], routePts[i][1] - routePts[i - 1][1]);
  }
  // Display scaled friendly distance (1 world unit ≈ 1.4 scenic meters; Jeep ~14.5 u/s)
  const distanceM = Math.round(total * 1.4);
  const estMinutes = Math.max(0.2, Math.round((total / (14.5 * 60)) * 10) / 10);
  return { points: routePts, distanceM, estMinutes };
}
