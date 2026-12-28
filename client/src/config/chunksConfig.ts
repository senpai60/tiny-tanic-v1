/**
 * Pure JSON-serializable multi-route river chunk config.
 * Supports: "pine_canyon" and "moonlight_falls".
 */

import type { SelectedRoute, TimeOfDay } from "../store/useBoatStore";

export type InventoryItemId = "raw_chicken" | "spices" | "camp_gear";

export interface InventoryItemMeta {
  id: InventoryItemId;
  label: string;
  shortLabel: string;
  color: string;
}

export const INVENTORY_ITEMS: Record<InventoryItemId, InventoryItemMeta> = {
  raw_chicken: {
    id: "raw_chicken",
    label: "Fresh Chicken Pack",
    shortLabel: "Chicken",
    color: "#fb923c",
  },
  spices: {
    id: "spices",
    label: "Special Masala & Oil",
    shortLabel: "Masala & Oil",
    color: "#facc15",
  },
  camp_gear: {
    id: "camp_gear",
    label: "Camp Lantern & Music Tape",
    shortLabel: "Camp Gear",
    color: "#a78bfa",
  },
};

export const INVENTORY_ORDER: InventoryItemId[] = [
  "raw_chicken",
  "spices",
  "camp_gear",
];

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

export interface SupplyDropConfig {
  id: string;
  itemId: InventoryItemId;
  label: string;
  position: [number, number, number];
  beaconColor: string;
}

export interface DockZoneConfig {
  name: string;
  center: [number, number]; // world [x, z]
  radius: number;
}

export interface BuoyConfig {
  id: string;
  position: [number, number];
  color: string;
}

export interface RiverChunkConfig {
  index: number;
  id: string;
  name: string;
  milestone: string;
  zStart: number;
  zEnd: number;
  riverHalfWidth: number;
  rocks: ChunkRock[];
  trees: ChunkTree[];
  dock?: ChunkDock;
  waterfall?: ChunkWaterfall;
  twinWaterfalls?: ChunkWaterfall[];
  buoys?: BuoyConfig[];
  hasFireflies?: boolean;
  supplyDrop?: SupplyDropConfig;
  dockZone?: DockZoneConfig;
}

export interface RouteMeta {
  id: SelectedRoute;
  title: string;
  description: string;
  defaultTimeOfDay: TimeOfDay;
  accent: string;
}

export const ROUTE_META: Record<SelectedRoute, RouteMeta> = {
  pine_canyon: {
    id: "pine_canyon",
    title: "Pine Canyon Route",
    description:
      "Golden sunset cliffs, winding canyon bends, Night Camp Island, Hidden Waterfall.",
    defaultTimeOfDay: "sunset",
    accent: "#d97706",
  },
  moonlight_falls: {
    id: "moonlight_falls",
    title: "Moonlight Falls Route",
    description:
      "Deep twilight/starry sky, glowing buoy markers, Fireflies Cove, Twin Waterfalls.",
    defaultTimeOfDay: "night",
    accent: "#6366f1",
  },
};

export const ROUTE_CHUNKS: Record<SelectedRoute, RiverChunkConfig[]> = {
  pine_canyon: [
    // Chunk 0: Launch Canyon
    {
      index: 0,
      id: "pc-launch-canyon",
      name: "Launch Canyon",
      milestone: "Chunk 1 · Launch Canyon",
      zStart: 16,
      zEnd: -40,
      riverHalfWidth: 12.5,
      supplyDrop: {
        id: "pc-drop-chicken",
        itemId: "raw_chicken",
        label: "Fresh Chicken Pack",
        position: [-4.2, 0.28, -22],
        beaconColor: "#fb923c",
      },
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
    // Chunk 1: Pine Narrows
    {
      index: 1,
      id: "pc-pine-narrows",
      name: "Pine Narrows",
      milestone: "Chunk 2 · Pine Narrows",
      zStart: -40,
      zEnd: -96,
      riverHalfWidth: 9.8,
      supplyDrop: {
        id: "pc-drop-spices",
        itemId: "spices",
        label: "Special Masala & Oil",
        position: [3.6, 0.28, -68],
        beaconColor: "#facc15",
      },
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
    // Chunk 2: Night Camp Island
    {
      index: 2,
      id: "pc-night-camp-island",
      name: "Night Camp Island",
      milestone: "Chunk 3 · Night Camp Island",
      zStart: -96,
      zEnd: -152,
      riverHalfWidth: 13.5,
      supplyDrop: {
        id: "pc-drop-gear",
        itemId: "camp_gear",
        label: "Camp Lantern & Music Tape",
        position: [3.2, 0.28, -112],
        beaconColor: "#a78bfa",
      },
      dockZone: {
        name: "Night Camp Island",
        center: [-5.5, -124],
        radius: 8.5,
      },
      dock: {
        position: [-10.5, 0.35, -124],
        width: 5.2,
        length: 3.4,
        side: "left",
        hasCamp: true,
      },
      rocks: [
        { id: "c2-island", position: [-18.2, 0.4, -124], scale: [9.0, 2.2, 11.0], rotation: [0, 0.12, 0], color: "#57483d", seed: 51, detail: 1 },
        { id: "c2-island-peak", position: [-23.5, 2.4, -129], scale: [6.0, 6.8, 7.2], rotation: [0, -0.3, 0], color: "#423a37", seed: 52, detail: 1 },
        { id: "c2-l-far", position: [-20.0, 1.5, -142], scale: [5.6, 5.8, 6.4], rotation: [0, 0.4, 0], color: "#4e443e", seed: 53, detail: 1 },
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
    // Chunk 3: Hidden Waterfall Cove
    {
      index: 3,
      id: "pc-hidden-waterfall-cove",
      name: "Hidden Waterfall Cove",
      milestone: "Chunk 4 · Hidden Waterfall Cove",
      zStart: -152,
      zEnd: -208,
      riverHalfWidth: 14.5,
      dockZone: {
        name: "Hidden Waterfall Cove",
        center: [0, -182],
        radius: 10,
      },
      waterfall: {
        position: [0, 8.2, -198],
        width: 9.5,
        height: 16.4,
      },
      rocks: [
        { id: "c3-l1", position: [-21.0, 2.4, -166], scale: [7.0, 8.6, 9.0], rotation: [0, 0.25, 0], color: "#433b38", seed: 71, detail: 1 },
        { id: "c3-l2", position: [-18.0, 3.6, -189], scale: [8.8, 11.2, 8.4], rotation: [0, 0.45, 0], color: "#3b3533", seed: 72, detail: 1 },
        { id: "c3-r1", position: [21.0, 2.6, -168], scale: [7.2, 9.0, 9.2], rotation: [0, -0.3, 0], color: "#473e3a", seed: 81, detail: 1 },
        { id: "c3-r2", position: [18.0, 3.8, -190], scale: [8.8, 11.5, 8.6], rotation: [0, -0.4, 0], color: "#3c3634", seed: 82, detail: 1 },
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
  ],

  moonlight_falls: [
    // Chunk 0: Twilight Entry (glowing channel buoys!)
    {
      index: 0,
      id: "mf-twilight-entry",
      name: "Twilight Entry",
      milestone: "Chunk 1 · Twilight Entry",
      zStart: 16,
      zEnd: -40,
      riverHalfWidth: 13.0,
      supplyDrop: {
        id: "mf-drop-chicken",
        itemId: "raw_chicken",
        label: "Fresh Chicken Pack",
        position: [4.2, 0.28, -24],
        beaconColor: "#fb923c",
      },
      buoys: [
        { id: "mf-b1", position: [-7.5, -10], color: "#38bdf8" },
        { id: "mf-b2", position: [7.5, -10], color: "#f472b6" },
        { id: "mf-b3", position: [-7.5, -28], color: "#38bdf8" },
        { id: "mf-b4", position: [7.5, -28], color: "#f472b6" },
      ],
      rocks: [
        { id: "m0-l1", position: [-20.0, 1.5, -12], scale: [6.0, 6.8, 8.2], rotation: [0, 0.2, 0], color: "#2b3348", seed: 101, detail: 1 },
        { id: "m0-l2", position: [-21.5, 2.8, -30], scale: [7.0, 8.8, 7.6], rotation: [0, -0.3, 0], color: "#22293b", seed: 102, detail: 1 },
        { id: "m0-r1", position: [20.5, 1.8, -14], scale: [6.4, 7.2, 8.5], rotation: [0, -0.25, 0], color: "#31394f", seed: 103, detail: 1 },
        { id: "m0-r2", position: [21.8, 3.0, -32], scale: [7.2, 9.2, 7.8], rotation: [0, 0.35, 0], color: "#252c40", seed: 104, detail: 1 },
      ],
      trees: [
        { id: "m0-tl1", position: [-19.4, 5.9, -11], scale: 1.15, rotationY: 0.4 },
        { id: "m0-tl2", position: [-20.8, 8.5, -29], scale: 1.25, rotationY: 1.9 },
        { id: "m0-tr1", position: [19.8, 6.6, -13], scale: 1.2, rotationY: 2.3 },
        { id: "m0-tr2", position: [21.0, 9.0, -31], scale: 1.3, rotationY: 0.9 },
      ],
    },
    // Chunk 1: Firefly Narrows
    {
      index: 1,
      id: "mf-firefly-narrows",
      name: "Firefly Narrows",
      milestone: "Chunk 2 · Firefly Narrows",
      zStart: -40,
      zEnd: -96,
      riverHalfWidth: 10.5,
      hasFireflies: true,
      supplyDrop: {
        id: "mf-drop-spices",
        itemId: "spices",
        label: "Special Masala & Oil",
        position: [-3.8, 0.28, -70],
        beaconColor: "#facc15",
      },
      buoys: [
        { id: "mf-b5", position: [-6.5, -52], color: "#a78bfa" },
        { id: "mf-b6", position: [6.5, -52], color: "#38bdf8" },
        { id: "mf-b7", position: [-6.5, -80], color: "#a78bfa" },
        { id: "mf-b8", position: [6.5, -80], color: "#38bdf8" },
      ],
      rocks: [
        { id: "m1-l1", position: [-17.5, 2.5, -54], scale: [6.4, 8.2, 8.0], rotation: [0, 0.25, 0], color: "#283044", seed: 111, detail: 1 },
        { id: "m1-l2", position: [-17.2, 2.8, -78], scale: [6.8, 8.8, 8.6], rotation: [0, -0.35, 0], color: "#1f2738", seed: 112, detail: 1 },
        { id: "m1-r1", position: [17.8, 2.4, -56], scale: [6.5, 8.0, 8.2], rotation: [0, -0.2, 0], color: "#2f384e", seed: 113, detail: 1 },
        { id: "m1-r2", position: [17.5, 3.0, -82], scale: [6.8, 9.0, 8.2], rotation: [0, 0.3, 0], color: "#242b3e", seed: 114, detail: 1 },
      ],
      trees: [
        { id: "m1-tl1", position: [-16.8, 7.8, -53], scale: 1.25, rotationY: 1.1 },
        { id: "m1-tl2", position: [-16.4, 8.5, -77], scale: 1.32, rotationY: 2.6 },
        { id: "m1-tr1", position: [17.0, 7.6, -55], scale: 1.22, rotationY: 0.7 },
        { id: "m1-tr2", position: [16.8, 8.8, -81], scale: 1.3, rotationY: 2.1 },
      ],
    },
    // Chunk 2: Fireflies Cove
    {
      index: 2,
      id: "mf-fireflies-cove",
      name: "Fireflies Cove",
      milestone: "Chunk 3 · Fireflies Cove",
      zStart: -96,
      zEnd: -152,
      riverHalfWidth: 14.0,
      hasFireflies: true,
      supplyDrop: {
        id: "mf-drop-gear",
        itemId: "camp_gear",
        label: "Camp Lantern & Music Tape",
        position: [-3.5, 0.28, -110],
        beaconColor: "#a78bfa",
      },
      dockZone: {
        name: "Fireflies Cove",
        center: [5.5, -124],
        radius: 8.5,
      },
      dock: {
        position: [10.5, 0.35, -124],
        width: 5.2,
        length: 3.4,
        side: "right",
        hasCamp: true,
      },
      rocks: [
        { id: "m2-island", position: [18.5, 0.4, -124], scale: [9.0, 2.2, 11.0], rotation: [0, -0.15, 0], color: "#2d3548", seed: 121, detail: 1 },
        { id: "m2-r-peak", position: [24.0, 2.6, -130], scale: [6.2, 7.2, 7.5], rotation: [0, 0.3, 0], color: "#22293b", seed: 122, detail: 1 },
        { id: "m2-l1", position: [-20.5, 2.2, -114], scale: [6.8, 8.0, 8.4], rotation: [0, 0.2, 0], color: "#283044", seed: 123, detail: 1 },
        { id: "m2-l2", position: [-21.5, 2.6, -136], scale: [7.0, 8.6, 8.8], rotation: [0, -0.25, 0], color: "#202738", seed: 124, detail: 1 },
      ],
      trees: [
        { id: "m2-tr1", position: [20.5, 1.9, -119], scale: 1.15, rotationY: 0.4 },
        { id: "m2-tr2", position: [22.8, 7.5, -129], scale: 1.25, rotationY: 2.2 },
        { id: "m2-tl1", position: [-19.8, 7.4, -113], scale: 1.2, rotationY: 1.5 },
        { id: "m2-tl2", position: [-20.8, 8.2, -135], scale: 1.3, rotationY: 0.9 },
      ],
    },
    // Chunk 3: Twin Waterfalls Finale
    {
      index: 3,
      id: "mf-twin-waterfalls",
      name: "Twin Waterfalls",
      milestone: "Chunk 4 · Twin Waterfalls",
      zStart: -152,
      zEnd: -208,
      riverHalfWidth: 15.0,
      hasFireflies: true,
      dockZone: {
        name: "Twin Waterfalls",
        center: [0, -182],
        radius: 10,
      },
      twinWaterfalls: [
        { position: [-7.5, 8.2, -197], width: 6.2, height: 16.4 },
        { position: [7.5, 8.2, -197], width: 6.2, height: 16.4 },
      ],
      rocks: [
        { id: "m3-l1", position: [-21.5, 2.6, -168], scale: [7.2, 9.0, 9.2], rotation: [0, 0.25, 0], color: "#242b3e", seed: 131, detail: 1 },
        { id: "m3-r1", position: [21.5, 2.6, -168], scale: [7.2, 9.0, 9.2], rotation: [0, -0.25, 0], color: "#242b3e", seed: 132, detail: 1 },
        { id: "m3-back", position: [0, 6.2, -206], scale: [20.0, 15.8, 7.2], rotation: [0, 0, 0], color: "#1f2738", seed: 133, detail: 1 },
        { id: "m3-mid", position: [0, 4.0, -196], scale: [3.2, 9.0, 3.6], rotation: [0, 0.4, 0], color: "#2a3347", seed: 134, detail: 1 },
      ],
      trees: [
        { id: "m3-tl1", position: [-20.5, 8.8, -167], scale: 1.25, rotationY: 0.6 },
        { id: "m3-tr1", position: [20.5, 8.8, -167], scale: 1.25, rotationY: 2.1 },
        { id: "m3-tb1", position: [-12.0, 16.4, -205], scale: 1.25, rotationY: 1.1 },
        { id: "m3-tb2", position: [12.0, 16.4, -205], scale: 1.25, rotationY: 2.7 },
      ],
    },
  ],
};

export const CHUNKS_CONFIG = ROUTE_CHUNKS.pine_canyon;

export function getChunksForRoute(route: SelectedRoute): RiverChunkConfig[] {
  return ROUTE_CHUNKS[route] ?? ROUTE_CHUNKS.pine_canyon;
}
