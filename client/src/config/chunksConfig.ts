/**
 * Pure JSON-serializable river chunk progression config.
 * Keep free of functions/class instances so an in-game map builder can
 * directly edit, save, and export this structure via JSON.stringify().
 *
 * Coordinate convention: boat spawns at (0, 0) facing -Z.
 * Forward progression goes strictly in the -Z direction (zStart -> zEnd).
 */

export interface ChunkRock {
  id: string;
  position: [number, number, number];
  scale: [number, number, number];
  rotation: [number, number, number];
  color: string;
  seed: number;
  detail: number;
}

export interface ChunkTree {
  id: string;
  position: [number, number, number];
  scale: number;
  rotationY: number;
}

export interface ChunkDock {
  position: [number, number, number];
  width: number;
  length: number;
  side: "left" | "right";
  hasCamp?: boolean;
}

export interface ChunkWaterfall {
  position: [number, number, number];
  width: number;
  height: number;
}

export interface RiverChunkConfig {
  index: number;
  id: string;
  name: string;
  milestone: string;
  zStart: number; // rear edge (+Z)
  zEnd: number; // forward edge (-Z)
  riverHalfWidth: number; // safe navigable width ±X before gentle auto-turn
  rocks: ChunkRock[];
  trees: ChunkTree[];
  dock?: ChunkDock;
  waterfall?: ChunkWaterfall;
}

export const CHUNKS_CONFIG: RiverChunkConfig[] = [
  // Chunk 0: Launch Canyon (z: +16 -> -40)
  {
    index: 0,
    id: "launch-canyon",
    name: "Launch Canyon",
    milestone: "Chunk 1 · Launch Canyon",
    zStart: 16,
    zEnd: -40,
    riverHalfWidth: 12.5,
    rocks: [
      { id: "c0-l1", position: [-19.2, 0.6, -5.5], scale: [5.0, 5.2, 6.2], rotation: [0, -0.25, -0.05], color: "#5e4c41", seed: 2, detail: 1 },
      { id: "c0-l1b", position: [-15.0, -0.2, -4.2], scale: [2.1, 1.5, 2.4], rotation: [0, 0.7, 0], color: "#534843", seed: 5, detail: 0 },
      { id: "c0-l2", position: [-20.8, 2.0, -17.5], scale: [6.2, 7.6, 8.2], rotation: [0, 0.18, 0.04], color: "#4e433e", seed: 1, detail: 1 },
      { id: "c0-l2b", position: [-16.5, 0.0, -13.3], scale: [3.2, 2.5, 3.8], rotation: [0.05, 0.4, 0], color: "#3d3735", seed: 4, detail: 0 },
      { id: "c0-l3", position: [-19.5, 3.3, -31.5], scale: [7.4, 9.6, 7.2], rotation: [0, 0.35, 0], color: "#413b39", seed: 3, detail: 1 },
      { id: "c0-l3b", position: [-15.2, 0.2, -28.2], scale: [3.8, 3.2, 4.0], rotation: [0, -0.5, 0], color: "#5c4d44", seed: 6, detail: 0 },

      { id: "c0-r1", position: [19.4, -0.7, -6.8], scale: [5.1, 5.6, 6.0], rotation: [0, 0.3, 0.05], color: "#5b4a3f", seed: 12, detail: 1 },
      { id: "c0-r1b", position: [15.6, -0.2, -5.0], scale: [2.2, 1.6, 2.5], rotation: [0, 0.5, 0], color: "#5d4f46", seed: 15, detail: 0 },
      { id: "c0-r2", position: [21.6, 1.1, -20.0], scale: [6.8, 8.8, 9.0], rotation: [0, -0.22, -0.04], color: "#473f3b", seed: 11, detail: 1 },
      { id: "c0-r2b", position: [17.0, 0.1, -15.7], scale: [3.4, 2.7, 3.6], rotation: [0, -0.6, 0.05], color: "#4f4642", seed: 14, detail: 0 },
      { id: "c0-r3", position: [20.5, 2.3, -33.5], scale: [7.5, 10.4, 7.5], rotation: [0, -0.4, 0], color: "#3c3735", seed: 13, detail: 1 },
      { id: "c0-r3b", position: [16.2, -0.2, -30.0], scale: [3.6, 3.4, 4.2], rotation: [0, 0.28, 0], color: "#443d3a", seed: 16, detail: 0 },
    ],
    trees: [
      { id: "c0-tl1", position: [-18.6, 4.1, -4.8], scale: 0.95, rotationY: 2.3 },
      { id: "c0-tl2", position: [-20.2, 4.0, -7.2], scale: 0.85, rotationY: 0.9 },
      { id: "c0-tl3", position: [-20.5, 7.2, -16.5], scale: 1.15, rotationY: 0.4 },
      { id: "c0-tl4", position: [-18.9, 6.9, -19.1], scale: 0.95, rotationY: 1.7 },
      { id: "c0-tl5", position: [-19.4, 9.7, -30.8], scale: 1.25, rotationY: 1.2 },
      { id: "c0-tl6", position: [-17.4, 9.2, -32.6], scale: 1.0, rotationY: 2.8 },

      { id: "c0-tr1", position: [19.0, 3.1, -6.2], scale: 0.95, rotationY: 1.4 },
      { id: "c0-tr2", position: [20.6, 2.9, -8.4], scale: 0.82, rotationY: 3.0 },
      { id: "c0-tr3", position: [20.8, 6.9, -18.7], scale: 1.2, rotationY: 0.7 },
      { id: "c0-tr4", position: [23.0, 6.6, -21.5], scale: 0.95, rotationY: 2.1 },
      { id: "c0-tr5", position: [19.8, 9.2, -32.8], scale: 1.3, rotationY: 0.2 },
      { id: "c0-tr6", position: [21.8, 8.6, -34.8], scale: 1.05, rotationY: 1.9 },
    ],
  },

  // Chunk 1: Pine Narrows (z: -40 -> -96) — tighter channel, towering pine ridges
  {
    index: 1,
    id: "pine-narrows",
    name: "Pine Narrows",
    milestone: "Chunk 2 · Pine Narrows",
    zStart: -40,
    zEnd: -96,
    riverHalfWidth: 9.8,
    rocks: [
      { id: "c1-l1", position: [-16.2, 1.8, -50], scale: [5.8, 7.2, 7.4], rotation: [0, 0.2, 0.03], color: "#4a403a", seed: 31, detail: 1 },
      { id: "c1-l1b", position: [-12.2, 0.0, -47], scale: [2.4, 2.0, 2.8], rotation: [0, 0.6, 0], color: "#3d3735", seed: 32, detail: 0 },
      { id: "c1-l2", position: [-15.8, 2.6, -68], scale: [6.4, 8.6, 8.0], rotation: [0, -0.3, 0], color: "#433c39", seed: 33, detail: 1 },
      { id: "c1-l3", position: [-16.6, 2.1, -85], scale: [6.0, 7.6, 7.2], rotation: [0, 0.4, -0.02], color: "#524640", seed: 34, detail: 1 },

      { id: "c1-r1", position: [16.4, 2.0, -52], scale: [6.0, 7.6, 7.8], rotation: [0, -0.25, -0.04], color: "#4b413c", seed: 41, detail: 1 },
      { id: "c1-r1b", position: [12.4, -0.1, -55], scale: [2.3, 1.8, 2.6], rotation: [0, -0.5, 0], color: "#5a4b41", seed: 42, detail: 0 },
      { id: "c1-r2", position: [15.8, 2.9, -71], scale: [6.4, 9.0, 8.2], rotation: [0, 0.3, 0], color: "#3c3634", seed: 43, detail: 1 },
      { id: "c1-r3", position: [16.8, 1.9, -87], scale: [6.2, 7.4, 7.2], rotation: [0, -0.45, 0], color: "#4e443e", seed: 44, detail: 1 },
    ],
    trees: [
      { id: "c1-tl1", position: [-15.5, 6.7, -48.5], scale: 1.25, rotationY: 0.5 },
      { id: "c1-tl2", position: [-17.2, 6.5, -51.8], scale: 1.05, rotationY: 1.9 },
      { id: "c1-tl3", position: [-14.8, 8.4, -66.5], scale: 1.35, rotationY: 2.5 },
      { id: "c1-tl4", position: [-16.6, 8.0, -70.0], scale: 1.1, rotationY: 0.9 },
      { id: "c1-tl5", position: [-15.8, 7.2, -83.8], scale: 1.2, rotationY: 1.3 },
      { id: "c1-tl6", position: [-17.5, 6.9, -86.6], scale: 0.95, rotationY: 2.8 },

      { id: "c1-tr1", position: [15.8, 7.1, -50.2], scale: 1.3, rotationY: 1.1 },
      { id: "c1-tr2", position: [17.4, 6.8, -53.8], scale: 1.0, rotationY: 2.4 },
      { id: "c1-tr3", position: [15.0, 8.9, -69.5], scale: 1.35, rotationY: 0.4 },
      { id: "c1-tr4", position: [16.8, 8.4, -73.0], scale: 1.12, rotationY: 2.9 },
      { id: "c1-tr5", position: [16.0, 6.9, -85.5], scale: 1.18, rotationY: 1.6 },
      { id: "c1-tr6", position: [17.8, 6.5, -88.5], scale: 0.92, rotationY: 0.7 },
    ],
  },

  // Chunk 2: Night Camp Island (z: -96 -> -152) — cozy wooden dock, campfire & tent
  {
    index: 2,
    id: "night-camp-island",
    name: "Night Camp Island",
    milestone: "Chunk 3 · Night Camp Island",
    zStart: -96,
    zEnd: -152,
    riverHalfWidth: 13.5,
    dock: {
      position: [-10.5, 0.35, -124],
      width: 5.2,
      length: 3.4,
      side: "left",
      hasCamp: true,
    },
    rocks: [
      // Camp Island on the left bank with a flat sandy-rock shelf
      { id: "c2-island", position: [-18.2, 0.4, -124], scale: [9.0, 2.2, 11.0], rotation: [0, 0.12, 0], color: "#57483d", seed: 51, detail: 1 },
      { id: "c2-island-peak", position: [-23.5, 2.4, -129], scale: [6.0, 6.8, 7.2], rotation: [0, -0.3, 0], color: "#423a37", seed: 52, detail: 1 },
      { id: "c2-l-far", position: [-20.0, 1.5, -142], scale: [5.6, 5.8, 6.4], rotation: [0, 0.4, 0], color: "#4e443e", seed: 53, detail: 1 },

      // Right canyon wall framing the camp cove
      { id: "c2-r1", position: [20.5, 2.0, -110], scale: [6.6, 7.8, 8.2], rotation: [0, -0.2, 0], color: "#463e3a", seed: 61, detail: 1 },
      { id: "c2-r2", position: [22.0, 2.5, -130], scale: [7.0, 8.8, 9.2], rotation: [0, 0.25, 0], color: "#3d3735", seed: 62, detail: 1 },
      { id: "c2-r3", position: [20.2, 1.6, -146], scale: [6.0, 6.6, 7.0], rotation: [0, -0.4, 0], color: "#55473e", seed: 63, detail: 1 },
    ],
    trees: [
      { id: "c2-tl1", position: [-19.8, 1.9, -118.5], scale: 1.1, rotationY: 0.6 },
      { id: "c2-tl2", position: [-21.5, 1.9, -126.5], scale: 1.25, rotationY: 2.1 },
      { id: "c2-tl3", position: [-22.8, 7.0, -128.5], scale: 1.15, rotationY: 1.3 },
      { id: "c2-tl4", position: [-19.6, 5.2, -141.5], scale: 1.0, rotationY: 2.7 },

      { id: "c2-tr1", position: [19.8, 7.3, -108.5], scale: 1.2, rotationY: 0.8 },
      { id: "c2-tr2", position: [21.5, 8.4, -128.5], scale: 1.3, rotationY: 2.0 },
      { id: "c2-tr3", position: [19.8, 6.0, -145.2], scale: 1.05, rotationY: 1.5 },
    ],
  },

  // Chunk 3: Hidden Waterfall Cove (z: -152 -> -208) — scenic waterfall finale
  {
    index: 3,
    id: "hidden-waterfall-cove",
    name: "Hidden Waterfall Cove",
    milestone: "Chunk 4 · Hidden Waterfall Cove",
    zStart: -152,
    zEnd: -208,
    riverHalfWidth: 14.5,
    waterfall: {
      position: [0, 8.2, -198],
      width: 9.5,
      height: 16.4,
    },
    rocks: [
      // Cove left & right amphitheater cliffs
      { id: "c3-l1", position: [-21.0, 2.4, -166], scale: [7.0, 8.6, 9.0], rotation: [0, 0.25, 0], color: "#433b38", seed: 71, detail: 1 },
      { id: "c3-l2", position: [-18.0, 3.6, -189], scale: [8.8, 11.2, 8.4], rotation: [0, 0.45, 0], color: "#3b3533", seed: 72, detail: 1 },
      { id: "c3-r1", position: [21.0, 2.6, -168], scale: [7.2, 9.0, 9.2], rotation: [0, -0.3, 0], color: "#473e3a", seed: 81, detail: 1 },
      { id: "c3-r2", position: [18.0, 3.8, -190], scale: [8.8, 11.5, 8.6], rotation: [0, -0.4, 0], color: "#3c3634", seed: 82, detail: 1 },
      // Giant back waterfall cliff wall
      { id: "c3-back", position: [0, 6.2, -206], scale: [18.0, 15.5, 7.0], rotation: [0, 0.05, 0], color: "#413d3c", seed: 85, detail: 1 },
    ],
    trees: [
      { id: "c3-tl1", position: [-20.2, 8.2, -165], scale: 1.25, rotationY: 0.7 },
      { id: "c3-tl2", position: [-17.4, 11.0, -188], scale: 1.35, rotationY: 2.2 },
      { id: "c3-tr1", position: [20.4, 8.6, -167], scale: 1.25, rotationY: 1.4 },
      { id: "c3-tr2", position: [17.4, 11.3, -189], scale: 1.35, rotationY: 2.9 },
      { id: "c3-tb1", position: [-8.5, 16.4, -205], scale: 1.2, rotationY: 0.3 },
      { id: "c3-tb2", position: [9.0, 16.2, -205], scale: 1.25, rotationY: 1.8 },
    ],
  },
];

export function getChunkIndexForZ(worldZ: number): number {
  for (let i = 0; i < CHUNKS_CONFIG.length; i++) {
    if (worldZ > CHUNKS_CONFIG[i].zEnd) return i;
  }
  return CHUNKS_CONFIG.length - 1;
}
