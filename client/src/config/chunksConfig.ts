/**
 * Pure JSON-serializable multi-biome river expedition config (8 chunks per route!).
 * Routes: "pine_canyon" and "moonlight_falls".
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
  mossy?: boolean;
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
  mistCount?: number;
}

export interface ChunkBridge {
  z: number;
  height: number;
  span: number;
}

export interface ChunkRockArch {
  z: number;
  height: number;
  span: number;
  color: string;
}

export interface ChunkDriftwood {
  id: string;
  position: [number, number, number];
  length: number;
  rotY: number;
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
  center: [number, number];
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
  bridge?: ChunkBridge;
  rockArch?: ChunkRockArch;
  driftwood?: ChunkDriftwood[];
  waterfall?: ChunkWaterfall;
  twinWaterfalls?: ChunkWaterfall[];
  buoys?: BuoyConfig[];
  hasFireflies?: boolean;
  fireflyCount?: number;
  reedCount?: number;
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
      "Towering golden cliffs, old timber bridge, rock arch, Night Camp Cove & Giant Waterfall.",
    defaultTimeOfDay: "sunset",
    accent: "#d97706",
  },
  moonlight_falls: {
    id: "moonlight_falls",
    title: "Moonlight Falls Route",
    description:
      "Starry twilight gorge, glowing buoys, dense fireflies, rock arch & Twin Waterfalls.",
    defaultTimeOfDay: "night",
    accent: "#6366f1",
  },
};

function seeded(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

interface ZonePalette {
  cliffA: string;
  cliffB: string;
  shore: string;
  buoyA: string;
  buoyB: string;
  isMoonlight: boolean;
}

/**
 * Generates tall, layered, towering canyon walls (25–45 units high!),
 * mossy shorelines, and summit pine silhouettes for a chunk.
 */
function buildCanyonWalls(
  prefix: string,
  zStart: number,
  zEnd: number,
  halfWidth: number,
  minH: number,
  maxH: number,
  palette: ZonePalette,
  seedOffset: number,
  openSide?: "left" | "right"
): { rocks: ChunkRock[]; trees: ChunkTree[] } {
  const rocks: ChunkRock[] = [];
  const trees: ChunkTree[] = [];
  const segs = 5;
  const dz = (zEnd - zStart) / segs;

  for (let i = 0; i < segs; i++) {
    const z = zStart + (i + 0.5) * dz;
    for (const side of [-1, 1] as const) {
      const sideName = side === -1 ? "left" : "right";
      const r1 = seeded(seedOffset + i * 17 + side * 5);
      const r2 = seeded(seedOffset + i * 31 + side * 9);
      const r3 = seeded(seedOffset + i * 43 + side * 13);

      const isOpen = openSide === sideName && i >= 1 && i <= 3;
      const wallH = isOpen ? 3.2 + r1 * 2.5 : minH + r1 * (maxH - minH);
      const wallW = isOpen ? 10.5 : 10 + r2 * 6.5;
      const wallD = Math.abs(dz) * (0.72 + r3 * 0.25);
      const x = side * (halfWidth + wallW * 0.8 + (isOpen ? 4.5 : 0.8));

      // Towering main cliff monolith
      rocks.push({
        id: `${prefix}-w-${i}-${side}`,
        position: [x, wallH * 0.34, z],
        scale: [wallW, wallH * 0.64, wallD],
        rotation: [0, (r2 - 0.5) * 0.5, (r3 - 0.5) * 0.08],
        color: r1 > 0.45 ? palette.cliffA : palette.cliffB,
        seed: seedOffset + i * 7 + (side === -1 ? 1 : 2),
        detail: 1,
        mossy: true,
      });

      // Mossy shoreline ledge grounding the cliff deep into the water
      rocks.push({
        id: `${prefix}-sh-${i}-${side}`,
        position: [side * (halfWidth + 2.8 + r2 * 1.4), -0.4, z + (r1 - 0.5) * 4],
        scale: [3.6 + r3 * 2.2, 2.2 + r1 * 2.2, 5.2 + r2 * 3.0],
        rotation: [0, r1 * Math.PI, 0],
        color: palette.shore,
        seed: seedOffset + 500 + i * 11 + side,
        detail: 0,
        mossy: true,
      });

      // Summit & mid-ledge pine trees creating rich layered depth
      if (!isOpen) {
        trees.push({
          id: `${prefix}-t-${i}-${side}-a`,
          position: [x - side * (wallW * 0.25), wallH * 0.82, z - 2.5],
          scale: 1.55 + r2 * 0.8,
          rotationY: r1 * Math.PI * 2,
        });
        if (r3 > 0.35) {
          trees.push({
            id: `${prefix}-t-${i}-${side}-b`,
            position: [x + side * (wallW * 0.1), wallH * 0.88, z + 3.2],
            scale: 1.35 + r1 * 0.75,
            rotationY: r3 * Math.PI * 2,
          });
        }
      } else {
        // Low cozy meadow pines around bay/camp island
        trees.push({
          id: `${prefix}-t-${i}-${side}-camp`,
          position: [side * (halfWidth + 10 + r2 * 5), 1.6, z + (r1 - 0.5) * 5],
          scale: 1.5 + r3 * 0.65,
          rotationY: r2 * Math.PI * 2,
        });
      }
    }
  }

  return { rocks, trees };
}

function buildRoute(routeId: SelectedRoute, palette: ZonePalette): RiverChunkConfig[] {
  const len = 84; // 8 chunks × 84u ≈ 672u grand 6–8 min expedition at heavy cruise speed!
  const p = routeId === "moonlight_falls" ? "mf" : "pc";
  const baseSeed = routeId === "moonlight_falls" ? 2000 : 100;
  const campSide: "left" | "right" = routeId === "moonlight_falls" ? "right" : "left";
  const campSign = campSide === "left" ? -1 : 1;

  const zS = (idx: number) => 16 - idx * len;
  const zE = (idx: number) => 16 - (idx + 1) * len;

  const z0 = buildCanyonWalls(`${p}0`, zS(0), zE(0), 15.5, 22, 32, palette, baseSeed + 10);
  const z1 = buildCanyonWalls(`${p}1`, zS(1), zE(1), 10.5, 32, 44, palette, baseSeed + 110);
  const z2 = buildCanyonWalls(`${p}2`, zS(2), zE(2), 16.5, 20, 30, palette, baseSeed + 210);
  const z3 = buildCanyonWalls(`${p}3`, zS(3), zE(3), 13.5, 26, 38, palette, baseSeed + 310);
  const z4 = buildCanyonWalls(`${p}4`, zS(4), zE(4), 12.5, 28, 40, palette, baseSeed + 410);
  const z5 = buildCanyonWalls(`${p}5`, zS(5), zE(5), 11.8, 28, 42, palette, baseSeed + 510);
  const z6 = buildCanyonWalls(
    `${p}6`,
    zS(6),
    zE(6),
    17.5,
    22,
    34,
    palette,
    baseSeed + 610,
    campSide
  );
  const z7 = buildCanyonWalls(`${p}7`, zS(7), zE(7), 18.0, 32, 46, palette, baseSeed + 710);

  // Towering back wall closing the Giant Hidden Waterfall Finale
  const finaleBackZ = zE(7) + 6;
  z7.rocks.push({
    id: `${p}7-finale-back`,
    position: [0, 22, finaleBackZ],
    scale: [30, 34, 14],
    rotation: [0, 0.04, 0],
    color: palette.cliffB,
    seed: baseSeed + 999,
    detail: 1,
    mossy: true,
  });
  z7.trees.push(
    { id: `${p}7-tb1`, position: [-14, 38, finaleBackZ + 2], scale: 2.0, rotationY: 0.4 },
    { id: `${p}7-tb2`, position: [14, 39, finaleBackZ + 2], scale: 2.1, rotationY: 1.7 }
  );

  return [
    // 1. Launch Valley
    {
      index: 0,
      id: `${p}-launch-valley`,
      name: "Launch Valley",
      milestone: "Zone 1 · Launch Valley",
      zStart: zS(0),
      zEnd: zE(0),
      riverHalfWidth: 15.5,
      rocks: z0.rocks,
      trees: z0.trees,
      reedCount: 36,
      buoys: palette.isMoonlight
        ? [
            { id: `${p}-b0a`, position: [-8.5, zS(0) - 26], color: palette.buoyA },
            { id: `${p}-b0b`, position: [8.5, zS(0) - 26], color: palette.buoyB },
            { id: `${p}-b0c`, position: [-8.5, zS(0) - 58], color: palette.buoyA },
            { id: `${p}-b0d`, position: [8.5, zS(0) - 58], color: palette.buoyB },
          ]
        : undefined,
    },
    // 2. Misty Narrow Canyon (tall cliffs closing in!)
    {
      index: 1,
      id: `${p}-misty-narrow-canyon`,
      name: "Misty Narrow Canyon",
      milestone: "Zone 2 · Misty Narrow Canyon",
      zStart: zS(1),
      zEnd: zE(1),
      riverHalfWidth: 10.5,
      rocks: z1.rocks,
      trees: z1.trees,
      reedCount: 24,
      buoys: palette.isMoonlight
        ? [
            { id: `${p}-b1a`, position: [-6.5, zS(1) - 34], color: palette.buoyA },
            { id: `${p}-b1b`, position: [6.5, zS(1) - 34], color: palette.buoyB },
          ]
        : undefined,
    },
    // 3. Sunlit Pine Bend (wide open vista + Supply Drop 1)
    {
      index: 2,
      id: `${p}-sunlit-pine-bend`,
      name: "Sunlit Pine Bend",
      milestone: "Zone 3 · Sunlit Pine Bend",
      zStart: zS(2),
      zEnd: zE(2),
      riverHalfWidth: 16.5,
      rocks: z2.rocks,
      trees: z2.trees,
      reedCount: 44,
      supplyDrop: {
        id: `${p}-drop-chicken`,
        itemId: "raw_chicken",
        label: "Fresh Chicken Pack",
        position: [routeId === "moonlight_falls" ? 4.8 : -4.8, 0.28, zS(2) - 42],
        beaconColor: "#fb923c",
      },
    },
    // 4. Old Timber Bridge Crossing
    {
      index: 3,
      id: `${p}-old-timber-bridge`,
      name: "Old Timber Bridge",
      milestone: "Zone 4 · Old Timber Bridge Crossing",
      zStart: zS(3),
      zEnd: zE(3),
      riverHalfWidth: 13.5,
      rocks: z3.rocks,
      trees: z3.trees,
      reedCount: 28,
      bridge: {
        z: zS(3) - 42,
        height: 15.5,
        span: 32,
      },
    },
    // 5. Driftwood Rapids & Rock Arch (Supply Drop 2)
    {
      index: 4,
      id: `${p}-driftwood-arch`,
      name: "Driftwood Rapids & Arch",
      milestone: "Zone 5 · Driftwood Rapids & Rock Arch",
      zStart: zS(4),
      zEnd: zE(4),
      riverHalfWidth: 12.5,
      rocks: z4.rocks,
      trees: z4.trees,
      reedCount: 30,
      rockArch: {
        z: zS(4) - 46,
        height: 22,
        span: 29,
        color: palette.cliffA,
      },
      driftwood: [
        { id: `${p}-dw1`, position: [-7.2, 0.08, zS(4) - 20], length: 4.5, rotY: 0.4 },
        { id: `${p}-dw2`, position: [6.8, 0.08, zS(4) - 34], length: 5.2, rotY: -0.6 },
        { id: `${p}-dw3`, position: [-5.5, 0.08, zS(4) - 66], length: 4.1, rotY: 0.9 },
      ],
      supplyDrop: {
        id: `${p}-drop-spices`,
        itemId: "spices",
        label: "Special Masala & Oil",
        position: [routeId === "moonlight_falls" ? -3.6 : 3.6, 0.28, zS(4) - 26],
        beaconColor: "#facc15",
      },
    },
    // 6. Fireflies Gorge (dense glowing fireflies + Supply Drop 3)
    {
      index: 5,
      id: `${p}-fireflies-gorge`,
      name: "Fireflies Gorge",
      milestone: "Zone 6 · Fireflies Gorge",
      zStart: zS(5),
      zEnd: zE(5),
      riverHalfWidth: 11.8,
      rocks: z5.rocks,
      trees: z5.trees,
      reedCount: 38,
      hasFireflies: true,
      fireflyCount: 42,
      supplyDrop: {
        id: `${p}-drop-gear`,
        itemId: "camp_gear",
        label: "Camp Lantern & Music Tape",
        position: [routeId === "moonlight_falls" ? 3.5 : -3.5, 0.28, zS(5) - 44],
        beaconColor: "#a78bfa",
      },
    },
    // 7. Night Camp Cove (calm wide bay with shore campfire & wooden dock)
    {
      index: 6,
      id: `${p}-night-camp-cove`,
      name: "Night Camp Cove",
      milestone: "Zone 7 · Night Camp Cove",
      zStart: zS(6),
      zEnd: zE(6),
      riverHalfWidth: 17.5,
      rocks: z6.rocks,
      trees: z6.trees,
      reedCount: 48,
      hasFireflies: true,
      fireflyCount: 24,
      dockZone: {
        name: "Night Camp Cove",
        center: [campSign * 7.8, zS(6) - 42],
        radius: 10.5,
      },
      dock: {
        position: [campSign * 14.2, 0.36, zS(6) - 42],
        width: 5.8,
        length: 3.8,
        side: campSide,
        hasCamp: true,
      },
    },
    // 8. Giant Hidden Waterfall Finale
    {
      index: 7,
      id: `${p}-giant-waterfall-finale`,
      name: "Hidden Waterfall Finale",
      milestone: "Zone 8 · Giant Hidden Waterfall",
      zStart: zS(7),
      zEnd: zE(7),
      riverHalfWidth: 18.0,
      rocks: z7.rocks,
      trees: z7.trees,
      reedCount: 42,
      hasFireflies: palette.isMoonlight,
      fireflyCount: 28,
      dockZone: {
        name: palette.isMoonlight ? "Twin Waterfalls" : "Hidden Waterfall",
        center: [0, zS(7) - 48],
        radius: 12.5,
      },
      waterfall: palette.isMoonlight
        ? undefined
        : {
            position: [0, 17, finaleBackZ - 14.5],
            width: 15.5,
            height: 34,
            mistCount: 24,
          },
      twinWaterfalls: palette.isMoonlight
        ? [
            { position: [-9.2, 17, finaleBackZ - 14.5], width: 8.8, height: 34, mistCount: 16 },
            { position: [9.2, 17, finaleBackZ - 14.5], width: 8.8, height: 34, mistCount: 16 },
          ]
        : undefined,
    },
  ];
}

export const ROUTE_CHUNKS: Record<SelectedRoute, RiverChunkConfig[]> = {
  pine_canyon: buildRoute("pine_canyon", {
    cliffA: "#58483f",
    cliffB: "#3e3735",
    shore: "#4d5243",
    buoyA: "#38bdf8",
    buoyB: "#fbbf24",
    isMoonlight: false,
  }),
  moonlight_falls: buildRoute("moonlight_falls", {
    cliffA: "#2b3347",
    cliffB: "#1f2638",
    shore: "#2c3b3d",
    buoyA: "#38bdf8",
    buoyB: "#f472b6",
    isMoonlight: true,
  }),
};

export const CHUNKS_CONFIG = ROUTE_CHUNKS.pine_canyon;

export function getChunksForRoute(route: SelectedRoute): RiverChunkConfig[] {
  return ROUTE_CHUNKS[route] ?? ROUTE_CHUNKS.pine_canyon;
}
