import * as THREE from "three";

/**
 * Grand ~2,500-unit peninsula road trip inspired by The Forest island map:
 *   - 0%   South-West Coastal Drop Zone (green circle spawn + offshore islets)
 *   - ~32% Geese Lake scenic shoreline & campfire dock
 *   - ~48% Giant Central Sinkhole overlook
 *   - ~64% Boat Yard / Event Planner hub
 *   - ~78% Eastern Snowy Mountain Pass
 *   - ~90% Timber Bridge over forest stream + Lookout bench
 *   - 100% River Launch Dock (custom boat awaits!)
 *
 * Includes spatial grid bucketing (140x140m cells) for fast distance/fog occlusion culling.
 */

export const ROAD_WIDTH = 10.0;
export const ROAD_SAMPLE_COUNT = 520;
export const FOREST_WATER_Y = -0.35;
export const RIVER_SHORE_Z = -410;
export const CELL_SIZE = 140;
export const CULL_RADIUS = 205;

export const FOREST_BOUNDS = {
  minX: -520,
  maxX: 520,
  minZ: RIVER_SHORE_Z - 24,
  maxZ: 460,
  riverWaterY: FOREST_WATER_Y,
  riverStartZ: RIVER_SHORE_Z,
};

// Carefully spaced sweeping road (~2,500u total length) -> ~5-6 min scenic drive!
const ROAD_CONTROL_POINTS: THREE.Vector3[] = [
  new THREE.Vector3(-255, 0, 310),   // 0%   SW Coastal Drop Zone (green circle!)
  new THREE.Vector3(-295, 0, 235),   // West beach climb
  new THREE.Vector3(-335, 0, 120),   // West forest switchback
  new THREE.Vector3(-290, 0, -5),    // Winding north past cliffs
  new THREE.Vector3(-215, 0, -105),  // Approaching Geese Lake
  new THREE.Vector3(-120, 0, -135),  // ~32% Geese Lake southern bend
  new THREE.Vector3(-35, 0, -75),    // Turning south toward Sinkhole
  new THREE.Vector3(-60, 0, 45),     // ~48% Central Sinkhole western rim
  new THREE.Vector3(35, 0, 115),     // Southern Sinkhole loop
  new THREE.Vector3(145, 0, 85),     // Heading east toward Boat Yard
  new THREE.Vector3(185, 0, -10),    // ~64% Boat Yard / Event Planner clearing
  new THREE.Vector3(245, 0, -125),   // Entering Snowy Mountain Pass
  new THREE.Vector3(295, 0, -240),   // ~78% High alpine eastern ridge
  new THREE.Vector3(215, 0, -320),   // Sweeping north-west descent
  new THREE.Vector3(95, 0, -345),    // ~90% Timber Bridge over forest stream
  new THREE.Vector3(10, 0, -365),    // Final coastal approach
  new THREE.Vector3(-12, 0, -402),   // 100% River Launch Dock clearing
];

export const HUB_ROAD_CURVE = new THREE.CatmullRomCurve3(
  ROAD_CONTROL_POINTS,
  false,
  "catmullrom",
  0.5
);

export const HUB_ROAD_LENGTH = HUB_ROAD_CURVE.getLength();

export interface RoadSample {
  i: number;
  t: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  rotY: number;
}

export const ROAD_SAMPLES: RoadSample[] = (() => {
  const out: RoadSample[] = [];
  for (let i = 0; i <= ROAD_SAMPLE_COUNT; i++) {
    const t = i / ROAD_SAMPLE_COUNT;
    const p = HUB_ROAD_CURVE.getPointAt(t);
    const tan = HUB_ROAD_CURVE.getTangentAt(t);
    const len = Math.hypot(tan.x, tan.z) || 1;
    const tx = tan.x / len;
    const tz = tan.z / len;
    const nx = -tz;
    const nz = tx;
    out.push({
      i,
      t,
      x: p.x,
      z: p.z,
      tx,
      tz,
      nx,
      nz,
      rotY: Math.atan2(tx, tz),
    });
  }
  return out;
})();

function sampleAt(t: number): RoadSample {
  const idx = Math.max(
    0,
    Math.min(ROAD_SAMPLE_COUNT, Math.round(t * ROAD_SAMPLE_COUNT))
  );
  return ROAD_SAMPLES[idx];
}

// Compute exact landmark positions snapped to spline anchors
const DZ = sampleAt(0.0);
const LAKE_S = sampleAt(0.32);
const SINKHOLE_S = sampleAt(0.47);
export const BOAT_YARD_T = 0.625;
const YARD_S = sampleAt(BOAT_YARD_T);
const BRIDGE_S = sampleAt(0.9);
const DOCK_S = sampleAt(1.0);

export const BRIDGE_INFO = {
  x: BRIDGE_S.x,
  z: BRIDGE_S.z,
  rotY: Math.atan2(BRIDGE_S.tx, BRIDGE_S.tz),
  length: 20,
  width: ROAD_WIDTH + 1.0,
  tx: BRIDGE_S.tx,
  tz: BRIDGE_S.tz,
};

export const LANDMARKS = {
  dropZone: {
    x: DZ.x,
    z: DZ.z,
    radius: 13.0,
    playerSpawn: { x: DZ.x - 2.6, z: DZ.z + 2.0 },
    carSpawn: { x: DZ.x, z: DZ.z - 6.0, rotY: 0.45 },
  },
  geeseLake: {
    x: LAKE_S.x - 28,
    z: LAKE_S.z - 28,
    radius: 34,
    campfirePos: [LAKE_S.x - 4, 0, LAKE_S.z - 12] as [number, number, number],
  },
  sinkhole: {
    x: SINKHOLE_S.x + 56,
    z: SINKHOLE_S.z - 12,
    radius: 44,
    depth: 30,
  },
  boatYard: {
    cabinPos: [YARD_S.x + 15.5, 0, YARD_S.z] as [number, number, number],
    deskPos: { x: YARD_S.x + 10.6, z: YARD_S.z },
    deskRadius: 4.2,
    parkingPos: { x: YARD_S.x, z: YARD_S.z, rotY: 0 },
    returnPlayerPos: { x: YARD_S.x + 4.8, z: YARD_S.z + 3.6 },
    returnCamYaw: 0.25,
    padX: YARD_S.x + 4.5,
    padZ: YARD_S.z,
    padRadius: 15.0,
  },
  riverDock: {
    parkingPos: { x: DOCK_S.x, z: DOCK_S.z },
    padRadius: 13.5,
    pierX: DOCK_S.x,
    pierZStart: RIVER_SHORE_Z,
    pierZEnd: RIVER_SHORE_Z - 18,
    pierWidth: 5.2,
    pierY: 0.34,
    boardPos: { x: DOCK_S.x + 2.6, z: RIVER_SHORE_Z - 12.0 },
    boardRadius: 6.6,
    mooredBoatPos: [DOCK_S.x + 7.2, FOREST_WATER_Y, RIVER_SHORE_Z - 13.5] as [
      number,
      number,
      number,
    ],
  },
} as const;

export const BOAT_YARD_CABIN_BOX = {
  minX: LANDMARKS.boatYard.cabinPos[0] - 3.0,
  maxX: LANDMARKS.boatYard.cabinPos[0] + 3.0,
  minZ: LANDMARKS.boatYard.cabinPos[2] - 3.0,
  maxZ: LANDMARKS.boatYard.cabinPos[2] + 3.0,
};

export interface ClearingZone {
  x: number;
  z: number;
  radius: number;
}

export const HUB_CLEARINGS: ClearingZone[] = [
  { x: LANDMARKS.dropZone.x, z: LANDMARKS.dropZone.z, radius: LANDMARKS.dropZone.radius },
  { x: LANDMARKS.boatYard.padX, z: LANDMARKS.boatYard.padZ, radius: LANDMARKS.boatYard.padRadius },
  { x: LANDMARKS.riverDock.parkingPos.x, z: LANDMARKS.riverDock.parkingPos.z, radius: LANDMARKS.riverDock.padRadius },
];

export interface SignpostSpec {
  id: string;
  x: number;
  z: number;
  rotY: number;
  label: string;
  arrowDir: "left" | "right" | "forward";
}

export const SIGNPOSTS: SignpostSpec[] = [
  { id: "sp-0", x: DZ.x - 8, z: DZ.z - 16, rotY: 0.35, label: "GEESE LAKE", arrowDir: "forward" },
  { id: "sp-1", x: LAKE_S.x + 12, z: LAKE_S.z + 9, rotY: 1.0, label: "SINKHOLE", arrowDir: "right" },
  { id: "sp-2", x: SINKHOLE_S.x + 8, z: SINKHOLE_S.z + 18, rotY: 0.7, label: "BOAT YARD", arrowDir: "right" },
  { id: "sp-3", x: YARD_S.x - 10, z: YARD_S.z - 14, rotY: 0.1, label: "SNOW PASS", arrowDir: "forward" },
  { id: "sp-4", x: BRIDGE_S.x + 14, z: BRIDGE_S.z + 12, rotY: -0.9, label: "LAUNCH DOCK", arrowDir: "left" },
];

export interface HubLampSpec {
  id: string;
  x: number;
  z: number;
  tint: string;
}

export const HUB_LAMPS: HubLampSpec[] = (() => {
  const out: HubLampSpec[] = [];
  for (let i = 4; i < ROAD_SAMPLE_COUNT; i += 24) {
    const s = ROAD_SAMPLES[i];
    const side = i % 48 === 4 ? -1 : 1;
    const offset = ROAD_WIDTH / 2 + 1.8;
    const isNearDock = s.t > 0.94;
    const isNearYard = Math.abs(s.t - BOAT_YARD_T) < 0.04;
    out.push({
      id: `hl-${i}`,
      x: s.x + s.nx * offset * side,
      z: s.z + s.nz * offset * side,
      tint: isNearDock ? "#a7f3d0" : isNearYard ? "#ffc971" : "#ffd28a",
    });
  }
  return out;
})();

export interface FenceRun {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  posts: number;
}

export const ROAD_FENCES: FenceRun[] = (() => {
  const runs: FenceRun[] = [];
  const offset = ROAD_WIDTH / 2 + 1.25;
  for (let i = 8; i < ROAD_SAMPLE_COUNT - 10; i += 32) {
    const side = i % 64 === 8 ? -1 : 1;
    const a = ROAD_SAMPLES[i];
    const b = ROAD_SAMPLES[Math.min(ROAD_SAMPLE_COUNT, i + 10)];
    runs.push({
      id: `fr-${i}`,
      x1: a.x + a.nx * offset * side,
      z1: a.z + a.nz * offset * side,
      x2: b.x + b.nx * offset * side,
      z2: b.z + b.nz * offset * side,
      posts: 4,
    });
  }
  return runs;
})();

export function getNearestRoadInfo(
  x: number,
  z: number
): { sample: RoadSample; dist: number } {
  let best = ROAD_SAMPLES[0];
  let bestDistSq = Infinity;
  // Coarse stride 4 then refine locally (super fast 60 FPS lookup!)
  let bestIdx = 0;
  for (let i = 0; i < ROAD_SAMPLES.length; i += 4) {
    const s = ROAD_SAMPLES[i];
    const dx = x - s.x;
    const dz = z - s.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  const start = Math.max(0, bestIdx - 6);
  const end = Math.min(ROAD_SAMPLES.length - 1, bestIdx + 6);
  for (let i = start; i <= end; i++) {
    const s = ROAD_SAMPLES[i];
    const dx = x - s.x;
    const dz = z - s.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = s;
    }
  }
  return { sample: best, dist: Math.sqrt(bestDistSq) };
}

export function clampToHubRoad(
  x: number,
  z: number,
  extraMargin = 0
): { x: number; z: number; clamped: boolean } {
  for (const c of HUB_CLEARINGS) {
    if (Math.hypot(x - c.x, z - c.z) <= c.radius - extraMargin) {
      return { x, z, clamped: false };
    }
  }

  const maxOffset = ROAD_WIDTH / 2 + 3.2 - extraMargin;
  const { sample, dist } = getNearestRoadInfo(x, z);
  if (dist <= maxOffset) {
    return { x, z, clamped: false };
  }

  const dx = x - sample.x;
  const dz = z - sample.z;
  const scale = maxOffset / (dist || 1);
  return {
    x: sample.x + dx * scale,
    z: sample.z + dz * scale,
    clamped: true,
  };
}

function seededRand(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export interface InstancedProp {
  x: number;
  z: number;
  scale: number;
  rotY: number;
  tint: number;
}

export interface TreeCell {
  key: string;
  cx: number;
  cz: number;
  items: InstancedProp[];
}

export interface ValleyHill {
  id: string;
  x: number;
  z: number;
  scale: [number, number, number];
  rotY: number;
  color: string;
  snowy?: boolean;
}

// Dramatic eastern Snowy Mountain Range (just like The Forest map!) + rolling valley ridges
export const VALLEY_HILLS: ValleyHill[] = [
  // Towering snow-capped eastern mountain massif
  { id: "sm-1", x: 385, z: -230, scale: [95, 115, 95], rotY: 0.4, color: "#4b5563", snowy: true },
  { id: "sm-2", x: 375, z: -110, scale: [88, 96, 85], rotY: -0.2, color: "#525c6b", snowy: true },
  { id: "sm-3", x: 345, z: -325, scale: [84, 88, 80], rotY: 0.6, color: "#475161", snowy: true },
  { id: "sm-4", x: 325, z: 25, scale: [75, 72, 72], rotY: 0.1, color: "#4d565e", snowy: true },
  // Sightline-blocking forested ridges between bends
  { id: "vh-1", x: -165, z: 120, scale: [55, 36, 52], rotY: 0.3, color: "#3d5443" },
  { id: "vh-2", x: -195, z: 220, scale: [46, 28, 42], rotY: -0.4, color: "#434d47" },
  { id: "vh-3", x: -395, z: 15, scale: [54, 42, 62], rotY: 0.2, color: "#3b4942" },
  { id: "vh-4", x: -120, z: -245, scale: [64, 44, 54], rotY: 0.5, color: "#3f4f43" },
  { id: "vh-5", x: 85, z: -215, scale: [58, 48, 52], rotY: -0.3, color: "#424b47" },
  { id: "vh-6", x: 10, z: 245, scale: [72, 42, 54], rotY: 0.1, color: "#3d5041" },
  // Small offshore islets by the SW green circle spawn!
  { id: "isle-1", x: -345, z: 365, scale: [24, 9, 20], rotY: 0.5, color: "#575a52" },
  { id: "isle-2", x: -245, z: 398, scale: [18, 7, 15], rotY: -0.3, color: "#5d5e54" },
];

// Spatial grid bucketed pine trees (800+ trees!) for fast distance/fog occlusion culling
export const TREE_CELLS: TreeCell[] = (() => {
  const buckets = new Map<string, TreeCell>();
  const add = (x: number, z: number, scale: number, rotY: number, tint: number) => {
    const gx = Math.floor(x / CELL_SIZE);
    const gz = Math.floor(z / CELL_SIZE);
    const key = `${gx},${gz}`;
    let cell = buckets.get(key);
    if (!cell) {
      cell = {
        key,
        cx: (gx + 0.5) * CELL_SIZE,
        cz: (gz + 0.5) * CELL_SIZE,
        items: [],
      };
      buckets.set(key, cell);
    }
    cell.items.push({ x, z, scale, rotY, tint });
  };

  const isClear = (x: number, z: number, minDist: number): boolean => {
    if (z < RIVER_SHORE_Z + 4) return false;
    if (Math.hypot(x - LANDMARKS.geeseLake.x, z - LANDMARKS.geeseLake.z) < LANDMARKS.geeseLake.radius + 3) {
      return false;
    }
    if (Math.hypot(x - LANDMARKS.sinkhole.x, z - LANDMARKS.sinkhole.z) < LANDMARKS.sinkhole.radius + 4) {
      return false;
    }
    for (const c of HUB_CLEARINGS) {
      if (Math.hypot(x - c.x, z - c.z) < c.radius + 2.5) return false;
    }
    if (
      x > BOAT_YARD_CABIN_BOX.minX - 4 &&
      x < BOAT_YARD_CABIN_BOX.maxX + 4 &&
      z > BOAT_YARD_CABIN_BOX.minZ - 4 &&
      z < BOAT_YARD_CABIN_BOX.maxZ + 4
    ) {
      return false;
    }
    return getNearestRoadInfo(x, z).dist >= minDist;
  };

  // Dense pine corridor lining BOTH sides of the full ~2,500u winding road!
  for (let i = 0; i < ROAD_SAMPLE_COUNT; i += 2) {
    const s = ROAD_SAMPLES[i];
    for (const side of [-1, 1] as const) {
      const r1 = seededRand(i * 13 + side * 7 + 1);
      const r2 = seededRand(i * 17 + side * 11 + 3);
      const offset = ROAD_WIDTH / 2 + 5.8 + r1 * 18;
      const x = s.x + s.nx * offset * side;
      const z = s.z + s.nz * offset * side;
      if (!isClear(x, z, ROAD_WIDTH / 2 + 4.4)) continue;
      add(x, z, 0.85 + r2 * 0.7, r1 * Math.PI * 2, r2);
    }
  }

  // Secondary deeper forest scatter across the peninsula
  for (let i = 0; i < 650; i++) {
    const rx = seededRand(i * 23 + 91);
    const rz = seededRand(i * 29 + 47);
    const rs = seededRand(i * 37 + 19);
    const x = -380 + rx * 720;
    const z = -395 + rz * 760;
    if (Math.hypot(x, z) > 410) continue;
    if (!isClear(x, z, ROAD_WIDTH / 2 + 6.5)) continue;
    add(x, z, 0.9 + rs * 0.9, rx * Math.PI * 2, rs);
  }

  return Array.from(buckets.values());
})();

export const INSTANCED_BOULDERS: InstancedProp[] = (() => {
  const list: InstancedProp[] = [];
  for (let i = 0; i < 220; i++) {
    const r1 = seededRand(i * 53 + 11);
    const r2 = seededRand(i * 59 + 27);
    const r3 = seededRand(i * 61 + 33);
    const s = ROAD_SAMPLES[Math.floor(r1 * ROAD_SAMPLE_COUNT)];
    const side = i % 2 === 0 ? -1 : 1;
    const offset = ROAD_WIDTH / 2 + 4.2 + r2 * 18;
    const x = s.x + s.nx * offset * side;
    const z = s.z + s.nz * offset * side;
    if (getNearestRoadInfo(x, z).dist < ROAD_WIDTH / 2 + 3.5) continue;
    list.push({ x, z, scale: 0.8 + r3 * 2.1, rotY: r1 * Math.PI * 2, tint: r3 });
  }
  return list;
})();

export const INSTANCED_TREES: InstancedProp[] = TREE_CELLS.flatMap((c) => c.items);
