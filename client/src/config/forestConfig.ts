/**
 * Single source of truth for the HUB_FOREST valley map:
 * landmarks, road waypoints, trees, collision radii, and trigger zones.
 */

export const FOREST_BOUNDS = {
  minX: -48,
  maxX: 48,
  minZ: -37.5, // river bank shoreline edge
  maxZ: 42,
  riverWaterY: -0.35,
  riverStartZ: -38,
};

export const LANDMARKS = {
  dropZone: {
    x: 0,
    z: 26,
    radius: 7.5,
    playerSpawn: { x: -1.8, z: 27.5 },
    carSpawn: { x: 0, z: 20.5, rotY: 0 },
  },
  boatYard: {
    cabinPos: [18.5, 0, -4] as [number, number, number],
    deskPos: { x: 13.8, z: -4 },
    deskRadius: 3.4,
    parkingPos: { x: 9.8, z: -4, rotY: -Math.PI / 2 },
    returnPlayerPos: { x: 12.6, z: -1.8 },
  },
  riverDock: {
    parkingPos: { x: -4, z: -32 },
    pierX: -4,
    pierZStart: -37.5,
    pierZEnd: -52.5,
    pierWidth: 4.8,
    pierY: 0.32,
    boardPos: { x: -1.6, z: -47.5 },
    boardRadius: 6.2,
    mooredBoatPos: [2.6, -0.35, -49.2] as [number, number, number],
  },
} as const;

export interface TreeObstacle {
  id: string;
  x: number;
  z: number;
  scale: number;
  radius: number;
  rotY: number;
}

export interface RoadSegment {
  x: number;
  z: number;
  width: number;
  length: number;
  rotY: number;
}

// Clear winding road segments linking Drop Zone -> Boat Yard -> River Launch Dock
export const ROAD_SEGMENTS: RoadSegment[] = [
  // Drop Zone north toward junction
  { x: 0, z: 14, width: 5.4, length: 20, rotY: 0 },
  // Junction curve slightly east toward Boat Yard
  { x: 3.2, z: 1.5, width: 5.4, length: 12, rotY: -0.48 },
  // Spur into Boat Yard parking pad
  { x: 8.6, z: -4, width: 5.2, length: 10.5, rotY: Math.PI / 2 },
  // Main curve north-west toward River Launch Dock
  { x: 1.2, z: -13.5, width: 5.4, length: 19, rotY: 0.42 },
  // Final straight approach to River Launch Dock
  { x: -4, z: -28.5, width: 5.4, length: 16, rotY: 0 },
];

export const SIGNPOSTS: Array<{
  id: string;
  x: number;
  z: number;
  rotY: number;
  label: string;
}> = [
  { id: "sp-start", x: -4.2, z: 16.5, rotY: 0.25, label: "BOAT YARD ↑" },
  { id: "sp-junction", x: 1.2, z: -1.5, rotY: -0.35, label: "BOAT YARD →" },
  { id: "sp-dock-turn", x: -0.8, z: -8.5, rotY: 0.3, label: "← RIVER DOCK" },
  { id: "sp-dock", x: -8.4, z: -34.2, rotY: 0.2, label: "LAUNCH DOCK ↑" },
];

function buildForestTrees(): TreeObstacle[] {
  const candidates: Array<[number, number, number, number]> = [
    // West forest border
    [-14, 30, 1.2, 0.3], [-21, 24, 1.35, 1.1], [-16, 16, 1.1, 2.2],
    [-25, 10, 1.4, 0.7], [-14, 4, 1.25, 1.8], [-22, -4, 1.3, 2.9],
    [-15, -14, 1.15, 0.5], [-24, -22, 1.45, 1.4], [-18, -30, 1.2, 2.5],
    [-30, 20, 1.5, 0.2], [-32, -8, 1.35, 1.9], [-30, -28, 1.25, 2.7],
    // East forest border
    [13, 28, 1.18, 0.8], [20, 22, 1.4, 1.6], [15, 13, 1.22, 2.4],
    [24, 8, 1.35, 0.4], [28, -2, 1.45, 1.2], [28, -12, 1.25, 2.1],
    [16, -18, 1.18, 0.9], [23, -24, 1.38, 1.7], [14, -30, 1.2, 2.8],
    [32, 18, 1.4, 0.6], [35, -18, 1.5, 2.3], [26, -32, 1.28, 1.1],
    // South behind drop zone
    [-8, 36, 1.3, 0.5], [0, 38, 1.4, 1.8], [8, 36, 1.2, 2.6],
    [-18, 37, 1.35, 1.3], [18, 36, 1.3, 0.2],
    // North lakeside framing trees (well clear of pier)
    [-26, -35, 1.2, 1.5], [10, -35, 1.15, 0.4], [22, -35, 1.35, 2.2],
    // Mid-valley accents away from road
    [-9, 8, 1.05, 1.2], [-9, -8, 1.1, 2.0], [11, 6, 1.12, 0.6],
  ];

  return candidates.map(([x, z, scale, rotY], i) => ({
    id: `ft-${i}`,
    x,
    z,
    scale,
    radius: 0.75 * scale,
    rotY,
  }));
}

export const FOREST_TREES: TreeObstacle[] = buildForestTrees();

// Simple solid building obstacle box for the Boat Yard cabin
export const BOAT_YARD_CABIN_BOX = {
  minX: 15.6,
  maxX: 21.4,
  minZ: -6.8,
  maxZ: -1.2,
};
