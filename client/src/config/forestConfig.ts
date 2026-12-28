import * as THREE from "three";

/**
 * Single source of truth for the expanded ~450-unit winding HUB_FOREST road trip:
 * CatmullRomCurve3 spline, landmarks, bridge, lookout pull-off, instanced forest,
 * rocky sightline-blocking hills, and soft roadside collision clamp.
 */

export const ROAD_WIDTH = 8.8;
export const ROAD_SAMPLE_COUNT = 180;
export const FOREST_WATER_Y = -0.35;
export const RIVER_SHORE_Z = -205;

export const FOREST_BOUNDS = {
  minX: -96,
  maxX: 96,
  minZ: RIVER_SHORE_Z + 0.5,
  maxZ: 170,
  riverWaterY: FOREST_WATER_Y,
  riverStartZ: RIVER_SHORE_Z,
};

// Carefully spaced winding S-curve (~450 units) so Drop Zone, Boat Yard, Bridge,
// and River Launch Dock are hidden from one another around bends & pine ridges.
const ROAD_CONTROL_POINTS: THREE.Vector3[] = [
  new THREE.Vector3(0, 0, 146),     // 0%   Drop Zone start
  new THREE.Vector3(0, 0, 118),     // straight gentle departure
  new THREE.Vector3(-34, 0, 88),    // bend west around Hill Ridge A
  new THREE.Vector3(-48, 0, 48),    // western valley stretch
  new THREE.Vector3(-18, 0, 18),    // sweeping S-curve back east
  new THREE.Vector3(28, 0, -2),     // approaching Boat Yard bend
  new THREE.Vector3(52, 0, -20),    // ~50% Boat Yard / Event Planner
  new THREE.Vector3(46, 0, -58),    // sweeping north behind Hill Ridge B
  new THREE.Vector3(14, 0, -82),    // curve west toward forest stream
  new THREE.Vector3(-18, 0, -98),   // ~75% Rustic wooden bridge crossing
  new THREE.Vector3(-46, 0, -110),  // bend toward scenic lookout pull-off
  new THREE.Vector3(-48, 0, -142),  // curve past campfire lookout
  new THREE.Vector3(-22, 0, -168),  // final bend north-east
  new THREE.Vector3(-4, 0, -196),   // 100% River Launch Dock clearing
];

export const HUB_ROAD_CURVE = new THREE.CatmullRomCurve3(
  ROAD_CONTROL_POINTS,
  false,
  "catmullrom",
  0.5
);

export const HUB_ROAD_LENGTH = HUB_ROAD_CURVE.getLength();

export interface RoadSample {
  t: number;
  x: number;
  z: number;
  tx: number; // unit tangent X
  tz: number; // unit tangent Z
  nx: number; // unit right normal X
  nz: number; // unit right normal Z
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

// Compute exact landmark coordinates synced directly to spline positions
const DZ = sampleAt(0.0);
const YARD_T = 0.51;
const YARD = sampleAt(YARD_T);
const BRIDGE_T = 0.725;
const BRIDGE = sampleAt(BRIDGE_T);
const LOOKOUT_T = 0.84;
const LOOKOUT = sampleAt(LOOKOUT_T);
const DOCK = sampleAt(1.0);

export const BRIDGE_INFO = {
  t: BRIDGE_T,
  x: BRIDGE.x,
  z: BRIDGE.z,
  rotY: Math.atan2(BRIDGE.tx, BRIDGE.tz),
  length: 16,
  width: ROAD_WIDTH + 0.8,
  tx: BRIDGE.tx,
  tz: BRIDGE.tz,
  nx: BRIDGE.nx,
  nz: BRIDGE.nz,
};

export const LANDMARKS = {
  dropZone: {
    x: DZ.x,
    z: DZ.z,
    radius: 10.5,
    playerSpawn: { x: DZ.x - 2.4, z: DZ.z + 1.5 },
    carSpawn: { x: DZ.x, z: DZ.z - 5.5, rotY: 0 },
  },
  boatYard: {
    cabinPos: [62.5, 0, -20] as [number, number, number],
    deskPos: { x: 57.6, z: -20 },
    deskRadius: 3.8,
    parkingPos: { x: YARD.x, z: YARD.z, rotY: Math.PI },
    returnPlayerPos: { x: 55.2, z: -16.5 },
    returnCamYaw: 0.45,
    padX: 54.0,
    padZ: -20.0,
    padRadius: 11.0,
  },
  lookout: {
    x: LOOKOUT.x - 10.5,
    z: LOOKOUT.z + 0.5,
    radius: 8.5,
    campfirePos: [LOOKOUT.x - 12.2, 0, LOOKOUT.z + 0.8] as [number, number, number],
    benchPos: [LOOKOUT.x - 9.4, 0, LOOKOUT.z + 2.8] as [number, number, number],
    benchRotY: -0.9,
  },
  riverDock: {
    parkingPos: { x: DOCK.x, z: DOCK.z },
    padRadius: 11.0,
    pierX: -4,
    pierZStart: RIVER_SHORE_Z,
    pierZEnd: RIVER_SHORE_Z - 16,
    pierWidth: 5.0,
    pierY: 0.34,
    boardPos: { x: -1.4, z: RIVER_SHORE_Z - 10.5 },
    boardRadius: 6.4,
    mooredBoatPos: [2.8, FOREST_WATER_Y, RIVER_SHORE_Z - 12.4] as [
      number,
      number,
      number,
    ],
  },
} as const;

// Solid Boat Yard cabin obstacle box (keeps player & car outside cabin walls)
export const BOAT_YARD_CABIN_BOX = {
  minX: 59.6,
  maxX: 65.4,
  minZ: -22.9,
  maxZ: -17.1,
};

export interface ClearingZone {
  x: number;
  z: number;
  radius: number;
}

export const HUB_CLEARINGS: ClearingZone[] = [
  { x: LANDMARKS.dropZone.x, z: LANDMARKS.dropZone.z, radius: LANDMARKS.dropZone.radius },
  { x: LANDMARKS.boatYard.padX, z: LANDMARKS.boatYard.padZ, radius: LANDMARKS.boatYard.padRadius },
  { x: LANDMARKS.lookout.x, z: LANDMARKS.lookout.z, radius: LANDMARKS.lookout.radius },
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
  { id: "sp-start", x: -6.2, z: 132, rotY: 0.15, label: "BOAT YARD", arrowDir: "forward" },
  { id: "sp-mid1", x: -38.5, z: 38, rotY: 0.9, label: "BOAT YARD", arrowDir: "right" },
  { id: "sp-yard", x: 42.5, z: -8, rotY: 0.4, label: "BOAT YARD", arrowDir: "right" },
  { id: "sp-bridge", x: 35.5, z: -64, rotY: -0.65, label: "LOOKOUT", arrowDir: "left" },
  { id: "sp-lookout", x: -37.8, z: -130, rotY: -0.2, label: "LAUNCH DOCK", arrowDir: "forward" },
  { id: "sp-dock", x: -10.8, z: -192, rotY: 0.35, label: "LAUNCH DOCK", arrowDir: "forward" },
];

export interface HubLampSpec {
  id: string;
  x: number;
  z: number;
  tint: string;
}

export const HUB_LAMPS: HubLampSpec[] = (() => {
  const out: HubLampSpec[] = [];
  const tList: Array<{ t: number; side: number; tint: string }> = [
    { t: 0.03, side: -1, tint: "#ffd28a" },
    { t: 0.03, side: 1, tint: "#ffd28a" },
    { t: 0.16, side: 1, tint: "#ffcb77" },
    { t: 0.28, side: -1, tint: "#ffcb77" },
    { t: 0.40, side: 1, tint: "#ffbe63" },
    { t: 0.48, side: -1, tint: "#ffc971" },
    { t: 0.55, side: -1, tint: "#ffc971" },
    { t: 0.65, side: 1, tint: "#ffd28a" },
    { t: 0.71, side: -1, tint: "#ffe0a3" },
    { t: 0.74, side: 1, tint: "#ffe0a3" },
    { t: 0.84, side: -1, tint: "#ffae5c" },
    { t: 0.93, side: 1, tint: "#ffe0a3" },
    { t: 0.985, side: -1, tint: "#a7f3d0" },
    { t: 0.985, side: 1, tint: "#a7f3d0" },
  ];
  tList.forEach((item, i) => {
    const s = sampleAt(item.t);
    const offset = ROAD_WIDTH / 2 + 1.5;
    out.push({
      id: `hl-${i}`,
      x: s.x + s.nx * offset * item.side,
      z: s.z + s.nz * offset * item.side,
      tint: item.tint,
    });
  });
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
  const ranges: Array<{ t0: number; t1: number; side: number; steps: number }> = [
    { t0: 0.04, t1: 0.14, side: -1, steps: 2 },
    { t0: 0.04, t1: 0.14, side: 1, steps: 2 },
    { t0: 0.22, t1: 0.34, side: -1, steps: 2 },
    { t0: 0.44, t1: 0.56, side: -1, steps: 2 },
    { t0: 0.62, t1: 0.69, side: 1, steps: 2 },
    { t0: 0.89, t1: 0.97, side: -1, steps: 2 },
    { t0: 0.89, t1: 0.97, side: 1, steps: 2 },
  ];
  const offset = ROAD_WIDTH / 2 + 1.1;
  ranges.forEach((r, ri) => {
    for (let k = 0; k < r.steps; k++) {
      const a = sampleAt(r.t0 + ((r.t1 - r.t0) * k) / r.steps);
      const b = sampleAt(r.t0 + ((r.t1 - r.t0) * (k + 1)) / r.steps);
      runs.push({
        id: `fr-${ri}-${k}`,
        x1: a.x + a.nx * offset * r.side,
        z1: a.z + a.nz * offset * r.side,
        x2: b.x + b.nx * offset * r.side,
        z2: b.z + b.nz * offset * r.side,
        posts: 4,
      });
    }
  });
  return runs;
})();

// Stream centerline crosses straight perpendicular under the Wooden Bridge
export function distToStream(x: number, z: number): number {
  const dx = x - BRIDGE_INFO.x;
  const dz = z - BRIDGE_INFO.z;
  // Local coordinate along bridge tangent (stream runs along bridge normal!)
  return Math.abs(dx * BRIDGE_INFO.tx + dz * BRIDGE_INFO.tz);
}

/**
 * Returns the nearest point on the road spline + distance (fast polyline lookup, zero GC).
 */
export function getNearestRoadInfo(
  x: number,
  z: number
): { sample: RoadSample; dist: number } {
  let best = ROAD_SAMPLES[0];
  let bestDistSq = Infinity;
  for (let i = 0; i < ROAD_SAMPLES.length; i++) {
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

/**
 * Soft roadside boundary clamp: lets cars & players roam freely across the road
 * and every landmark clearing (Drop Zone, Boat Yard, Lookout, River Dock),
 * while gently blocking driving straight into dense pine ridges or off the valley.
 */
export function clampToHubRoad(
  x: number,
  z: number,
  extraMargin = 0
): { x: number; z: number; clamped: boolean } {
  // Check landmark clearings first (generous open pads)
  for (const c of HUB_CLEARINGS) {
    const dx = x - c.x;
    const dz = z - c.z;
    const d = Math.hypot(dx, dz);
    if (d <= c.radius - extraMargin) {
      return { x, z, clamped: false };
    }
  }

  const maxOffset = ROAD_WIDTH / 2 + 2.6 - extraMargin;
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

// Deterministic hash for stable forest layout across clients (zero sync bandwidth!)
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

export interface ValleyHill {
  id: string;
  x: number;
  z: number;
  scale: [number, number, number];
  rotY: number;
  color: string;
}

// Strategic rocky valley ridges tucked INSIDE the road S-bends to block distant sightlines!
export const VALLEY_HILLS: ValleyHill[] = [
  // Blocks Drop Zone -> Boat Yard & River Dock
  { id: "vh-1", x: 18, z: 72, scale: [24, 15, 22], rotY: 0.3, color: "#3d5542" },
  { id: "vh-2", x: 46, z: 42, scale: [26, 17, 24], rotY: -0.4, color: "#434c46" },
  { id: "vh-3", x: -4, z: 62, scale: [18, 12, 16], rotY: 0.8, color: "#3a5040" },
  // Outer west ridge framing the valley
  { id: "vh-4", x: -78, z: 68, scale: [26, 20, 32], rotY: 0.2, color: "#414746" },
  { id: "vh-5", x: -74, z: 4, scale: [24, 18, 28], rotY: -0.3, color: "#3c4b41" },
  // Blocks Boat Yard -> Bridge & River Dock
  { id: "vh-6", x: 8, z: -42, scale: [22, 15, 20], rotY: 0.6, color: "#3f4f43" },
  { id: "vh-7", x: -12, z: -58, scale: [20, 14, 18], rotY: -0.2, color: "#464947" },
  { id: "vh-8", x: 82, z: -38, scale: [26, 21, 30], rotY: 0.5, color: "#404547" },
  // Blocks Bridge/Lookout -> Drop Zone & flanks launch vista
  { id: "vh-9", x: 38, z: -126, scale: [26, 16, 24], rotY: -0.35, color: "#3d5243" },
  { id: "vh-10", x: 18, z: -158, scale: [20, 13, 18], rotY: 0.2, color: "#454b49" },
  { id: "vh-11", x: -82, z: -124, scale: [24, 19, 28], rotY: 0.4, color: "#3c4445" },
  { id: "vh-12", x: -68, z: -176, scale: [24, 14, 22], rotY: -0.5, color: "#424a46" },
  // South backdrop ridge behind Drop Zone
  { id: "vh-13", x: -24, z: 174, scale: [28, 16, 18], rotY: 0.1, color: "#3c4b42" },
  { id: "vh-14", x: 26, z: 172, scale: [28, 17, 18], rotY: -0.2, color: "#434848" },
  // Far riverbanks across the water vista
  { id: "vh-15", x: -58, z: -275, scale: [38, 22, 26], rotY: 0.2, color: "#314247" },
  { id: "vh-16", x: 4, z: -288, scale: [42, 26, 28], rotY: -0.1, color: "#2b3942" },
  { id: "vh-17", x: 64, z: -272, scale: [38, 21, 24], rotY: 0.3, color: "#314045" },
];

function isClearOfRoadAndPads(x: number, z: number, minRoadDist: number): boolean {
  if (z < RIVER_SHORE_Z + 2.5) return false;
  if (distToStream(x, z) < 5.5) return false;
  for (const c of HUB_CLEARINGS) {
    if (Math.hypot(x - c.x, z - c.z) < c.radius + 1.8) return false;
  }
  if (
    x > BOAT_YARD_CABIN_BOX.minX - 2.5 &&
    x < BOAT_YARD_CABIN_BOX.maxX + 2.5 &&
    z > BOAT_YARD_CABIN_BOX.minZ - 2.5 &&
    z < BOAT_YARD_CABIN_BOX.maxZ + 2.5
  ) {
    return false;
  }
  const { dist } = getNearestRoadInfo(x, z);
  return dist >= minRoadDist;
}

export const INSTANCED_TREES: InstancedProp[] = (() => {
  const list: InstancedProp[] = [];
  // First pass: dense pine corridor lining both sides of the entire winding road!
  for (let i = 0; i < ROAD_SAMPLE_COUNT; i += 2) {
    const s = ROAD_SAMPLES[i];
    for (const side of [-1, 1] as const) {
      const r1 = seededRand(i * 13 + side * 7 + 1);
      const r2 = seededRand(i * 17 + side * 11 + 3);
      const offset = ROAD_WIDTH / 2 + 4.4 + r1 * 6.5;
      const x = s.x + s.nx * offset * side;
      const z = s.z + s.nz * offset * side;
      if (!isClearOfRoadAndPads(x, z, ROAD_WIDTH / 2 + 3.4)) continue;
      list.push({
        x,
        z,
        scale: 0.92 + r2 * 0.72,
        rotY: r1 * Math.PI * 2,
        tint: r2,
      });
    }
  }
  // Second pass: deeper background forest fill across the whole valley (300+ total!)
  for (let i = 0; i < 420 && list.length < 320; i++) {
    const rx = seededRand(i * 23 + 91);
    const rz = seededRand(i * 29 + 47);
    const rs = seededRand(i * 37 + 19);
    const x = -88 + rx * 176;
    const z = RIVER_SHORE_Z + 8 + rz * 355;
    if (!isClearOfRoadAndPads(x, z, ROAD_WIDTH / 2 + 4.8)) continue;
    list.push({
      x,
      z,
      scale: 0.95 + rs * 0.95,
      rotY: rx * Math.PI * 2,
      tint: rs,
    });
  }
  return list;
})();

export const INSTANCED_BUSHES: InstancedProp[] = (() => {
  const list: InstancedProp[] = [];
  for (let i = 0; i < ROAD_SAMPLE_COUNT; i += 2) {
    const s = ROAD_SAMPLES[i];
    const side = i % 4 === 0 ? -1 : 1;
    const r = seededRand(i * 41 + 5);
    const offset = ROAD_WIDTH / 2 + 2.3 + r * 3.8;
    const x = s.x + s.nx * offset * side;
    const z = s.z + s.nz * offset * side;
    if (!isClearOfRoadAndPads(x, z, ROAD_WIDTH / 2 + 1.8)) continue;
    list.push({
      x,
      z,
      scale: 0.65 + r * 0.75,
      rotY: r * Math.PI * 2,
      tint: r,
    });
  }
  return list;
})();

export const INSTANCED_BOULDERS: InstancedProp[] = (() => {
  const list: InstancedProp[] = [];
  for (let i = 0; i < 200 && list.length < 95; i++) {
    const r1 = seededRand(i * 53 + 11);
    const r2 = seededRand(i * 59 + 27);
    const r3 = seededRand(i * 61 + 33);
    const s = ROAD_SAMPLES[Math.floor(r1 * ROAD_SAMPLE_COUNT)];
    const side = i % 2 === 0 ? -1 : 1;
    const offset = ROAD_WIDTH / 2 + 3.2 + r2 * 14;
    const x = s.x + s.nx * offset * side;
    const z = s.z + s.nz * offset * side;
    if (!isClearOfRoadAndPads(x, z, ROAD_WIDTH / 2 + 2.8)) continue;
    list.push({
      x,
      z,
      scale: 0.55 + r3 * 1.35,
      rotY: r1 * Math.PI * 2,
      tint: r3,
    });
  }
  return list;
})();
