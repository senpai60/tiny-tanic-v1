/**
 * Expandable 3D Snap-Grid Boat Blueprint schema, presets, standalone windows, and helpers.
 * Walls are clean solid panels; windows live independently in `blueprint.windows`
 * so any window (rect/square OR circle) can be placed, dragged, resized across
 * multiple wall panels, and punched straight through the wall with real cutouts!
 */

export const GRID_MIN_X = -3;
export const GRID_MAX_X = 5;
export const GRID_MIN_Z = -2;
export const GRID_MAX_Z = 6;
export const MAX_FLOORS = 3; // y = 0, 1, 2
export const TILE_SIZE = 1.4;
export const FLOOR_HEIGHT = 2.2;
export const FLOOR_Y: readonly [number, number, number] = [0.45, 2.65, 4.85];
export const WALL_THICKNESS = 0.1;

export type WallEdge = "N" | "S" | "E" | "W";
export type WindowShape = "rect" | "circle";
export type RoofType = "flat" | "curved";
export type PropType =
  | "none"
  | "helm"
  | "bed"
  | "stove"
  | "ladder"
  | "stairs"
  | "lantern"
  | "fairy_lights"
  | "campfire_chair";

export interface WallConfig {
  type: "solid";
  widthScale: number; // 0.35 .. 1.0
  heightScale: number; // 0.3 .. 1.0 (low railings -> full cabin walls)
}

export type WallValue = "none" | "solid" | "window" | WallConfig;

export interface BoatWindow {
  id: string;
  floor: 0 | 1 | 2;
  axis: "x" | "z"; // "x" = N/S wall running along X; "z" = E/W wall running along Z
  lineCoord: number; // exact wall Z (if axis="x") or X (if axis="z")
  offset: number; // center along wall (world X if axis="x", world Z if axis="z")
  centerY: number; // center height above floor top (0.35 .. 1.90)
  width: number; // 0.4 .. 6.5m (can span seamlessly across multiple walls!)
  height: number; // 0.35 .. 1.85m
  shape: WindowShape;
}

export interface BlueprintTile {
  floor: boolean;
  wallN?: WallValue;
  wallS?: WallValue;
  wallE?: WallValue;
  wallW?: WallValue;
  roof?: boolean | RoofType;
  prop?: PropType;
}

export function normalizeRoof(val: boolean | RoofType | undefined): RoofType | null {
  if (!val) return null;
  if (val === "flat") return "flat";
  return "curved";
}

export interface BoatBlueprint {
  name: string;
  woodColor: string;
  tiles: Record<string, BlueprintTile>;
  windows: BoatWindow[];
}

export interface Box2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface GridCoord {
  x: number;
  y: number;
  z: number;
}

export const DEFAULT_WALL_CONFIG: Omit<WallConfig, "type"> = {
  widthScale: 1.0,
  heightScale: 1.0,
};

export function normalizeWall(val: WallValue | undefined): WallConfig | null {
  if (!val || val === "none") return null;
  if (val === "solid" || val === "window") {
    return { type: "solid", ...DEFAULT_WALL_CONFIG };
  }
  if (typeof val === "object" && (val.type === "solid" || (val as { type?: string }).type === "window")) {
    return {
      type: "solid",
      widthScale: Math.max(0.35, Math.min(1.0, val.widthScale ?? 1.0)),
      heightScale: Math.max(0.3, Math.min(1.0, val.heightScale ?? 1.0)),
    };
  }
  return null;
}

export function tileKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseTileKey(key: string): GridCoord | null {
  const parts = key.split(",").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return null;
  const [x, y, z] = parts;
  if (
    x < GRID_MIN_X ||
    x > GRID_MAX_X ||
    y < 0 ||
    y >= MAX_FLOORS ||
    z < GRID_MIN_Z ||
    z > GRID_MAX_Z
  ) {
    return null;
  }
  return { x, y, z };
}

export function gridToLocalX(gx: number): number {
  return (gx - 1) * TILE_SIZE;
}

export function gridToLocalZ(gz: number): number {
  return (gz - 2) * TILE_SIZE;
}

export function floorTopY(floor: number): number {
  return FLOOR_Y[Math.max(0, Math.min(MAX_FLOORS - 1, floor))];
}

function cloneWall(val: WallValue | undefined): WallValue | undefined {
  if (!val || typeof val === "string") return val === "window" ? "solid" : val;
  return { type: "solid", widthScale: val.widthScale, heightScale: val.heightScale };
}

export function cloneBlueprint(bp: BoatBlueprint): BoatBlueprint {
  const tiles: Record<string, BlueprintTile> = {};
  for (const [k, t] of Object.entries(bp.tiles)) {
    tiles[k] = {
      floor: t.floor,
      ...(t.wallN ? { wallN: cloneWall(t.wallN) } : {}),
      ...(t.wallS ? { wallS: cloneWall(t.wallS) } : {}),
      ...(t.wallE ? { wallE: cloneWall(t.wallE) } : {}),
      ...(t.wallW ? { wallW: cloneWall(t.wallW) } : {}),
      ...(t.roof ? { roof: t.roof } : {}),
      ...(t.prop && t.prop !== "none" ? { prop: t.prop } : {}),
    };
  }
  const windows = (bp.windows ?? []).map((w) => ({ ...w }));
  return {
    name: bp.name,
    woodColor: bp.woodColor,
    tiles,
    windows,
  };
}

export function isTileEmpty(tile: BlueprintTile): boolean {
  const hasWall =
    normalizeWall(tile.wallN) !== null ||
    normalizeWall(tile.wallS) !== null ||
    normalizeWall(tile.wallE) !== null ||
    normalizeWall(tile.wallW) !== null;
  const hasProp = tile.prop && tile.prop !== "none";
  return !tile.floor && !tile.roof && !hasWall && !hasProp;
}

export function findHelmTile(
  bp: BoatBlueprint
): { coord: GridCoord; localX: number; localY: number; localZ: number } | null {
  for (const [key, tile] of Object.entries(bp.tiles)) {
    if (tile.prop !== "helm") continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    return {
      coord,
      localX: gridToLocalX(coord.x),
      localY: floorTopY(coord.y),
      localZ: gridToLocalZ(coord.z),
    };
  }
  return null;
}

export function hasHelm(bp: BoatBlueprint): boolean {
  return findHelmTile(bp) !== null;
}

export function findClimbableTiles(
  bp: BoatBlueprint
): Array<{ coord: GridCoord; localX: number; localZ: number; kind: "ladder" | "stairs" }> {
  const out: Array<{
    coord: GridCoord;
    localX: number;
    localZ: number;
    kind: "ladder" | "stairs";
  }> = [];
  for (const [key, tile] of Object.entries(bp.tiles)) {
    if (tile.prop !== "ladder" && tile.prop !== "stairs") continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    out.push({
      coord,
      localX: gridToLocalX(coord.x),
      localZ: gridToLocalZ(coord.z),
      kind: tile.prop,
    });
  }
  return out;
}

export function getExpandableGridCells(
  bp: BoatBlueprint,
  activeFloor: number
): Array<{ gx: number; gz: number; cx: number; cz: number }> {
  const set = new Set<string>();
  const addWithNeighbors = (gx: number, gz: number) => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (Math.abs(dx) + Math.abs(dz) > 1) continue;
        const nx = gx + dx;
        const nz = gz + dz;
        if (
          nx >= GRID_MIN_X &&
          nx <= GRID_MAX_X &&
          nz >= GRID_MIN_Z &&
          nz <= GRID_MAX_Z
        ) {
          set.add(`${nx},${nz}`);
        }
      }
    }
  };

  for (let x = 0; x <= 2; x++) {
    for (let z = 0; z <= 4; z++) {
      set.add(`${x},${z}`);
    }
  }

  for (const key of Object.keys(bp.tiles)) {
    const c = parseTileKey(key);
    if (!c) continue;
    if (c.y === activeFloor || c.y === activeFloor - 1) {
      addWithNeighbors(c.x, c.z);
    }
  }

  const out: Array<{ gx: number; gz: number; cx: number; cz: number }> = [];
  for (const s of set) {
    const [gx, gz] = s.split(",").map(Number);
    out.push({ gx, gz, cx: gridToLocalX(gx), cz: gridToLocalZ(gz) });
  }
  return out;
}

export function isPointOnFloor(
  bp: BoatBlueprint,
  floor: number,
  localX: number,
  localZ: number,
  margin = 0.16
): boolean {
  const half = TILE_SIZE / 2;
  for (const [key, tile] of Object.entries(bp.tiles)) {
    if (!tile.floor) continue;
    const coord = parseTileKey(key);
    if (!coord || coord.y !== floor) continue;
    const cx = gridToLocalX(coord.x);
    const cz = gridToLocalZ(coord.z);
    if (
      localX >= cx - half - 0.02 &&
      localX <= cx + half + 0.02 &&
      localZ >= cz - half - 0.02 &&
      localZ <= cz + half + 0.02
    ) {
      const hasN = Boolean(bp.tiles[tileKey(coord.x, floor, coord.z - 1)]?.floor);
      const hasS = Boolean(bp.tiles[tileKey(coord.x, floor, coord.z + 1)]?.floor);
      const hasW = Boolean(bp.tiles[tileKey(coord.x - 1, floor, coord.z)]?.floor);
      const hasE = Boolean(bp.tiles[tileKey(coord.x + 1, floor, coord.z)]?.floor);
      const minX = cx - half + (hasW ? -0.05 : margin);
      const maxX = cx + half - (hasE ? -0.05 : margin);
      const minZ = cz - half + (hasN ? -0.05 : margin);
      const maxZ = cz + half - (hasS ? -0.05 : margin);
      if (localX >= minX && localX <= maxX && localZ >= minZ && localZ <= maxZ) {
        return true;
      }
    }
  }
  return false;
}

export function getSafeFloorSpawn(
  bp: BoatBlueprint,
  floor: number
): { x: number; z: number } {
  const candidates: GridCoord[] = [];
  for (const [key, tile] of Object.entries(bp.tiles)) {
    if (!tile.floor || tile.prop === "bed" || tile.prop === "stove") continue;
    const c = parseTileKey(key);
    if (c && c.y === floor) candidates.push(c);
  }
  candidates.sort((a, b) => b.z - a.z || Math.abs(a.x - 1) - Math.abs(b.x - 1));
  if (candidates.length > 0) {
    return { x: gridToLocalX(candidates[0].x), z: gridToLocalZ(candidates[0].z) };
  }
  return { x: 0, z: 0 };
}

export function getWallCollisionBoxes(bp: BoatBlueprint, floor: number): Box2D[] {
  const boxes: Box2D[] = [];
  const half = TILE_SIZE / 2;
  const ht = WALL_THICKNESS / 2;

  for (const [key, tile] of Object.entries(bp.tiles)) {
    const coord = parseTileKey(key);
    if (!coord || coord.y !== floor) continue;
    const cx = gridToLocalX(coord.x);
    const cz = gridToLocalZ(coord.z);

    const wN = normalizeWall(tile.wallN);
    if (wN) {
      const hw = (TILE_SIZE * wN.widthScale) / 2;
      boxes.push({ minX: cx - hw, maxX: cx + hw, minZ: cz - half - ht, maxZ: cz - half + ht });
    }
    const wS = normalizeWall(tile.wallS);
    if (wS) {
      const hw = (TILE_SIZE * wS.widthScale) / 2;
      boxes.push({ minX: cx - hw, maxX: cx + hw, minZ: cz + half - ht, maxZ: cz + half + ht });
    }
    const wW = normalizeWall(tile.wallW);
    if (wW) {
      const hl = (TILE_SIZE * wW.widthScale) / 2;
      boxes.push({ minX: cx - half - ht, maxX: cx - half + ht, minZ: cz - hl, maxZ: cz + hl });
    }
    const wE = normalizeWall(tile.wallE);
    if (wE) {
      const hl = (TILE_SIZE * wE.widthScale) / 2;
      boxes.push({ minX: cx + half - ht, maxX: cx + half + ht, minZ: cz - hl, maxZ: cz + hl });
    }
  }
  return boxes;
}

export function getPropCollisionBoxes(bp: BoatBlueprint, floor: number): Box2D[] {
  const boxes: Box2D[] = [];
  for (const [key, tile] of Object.entries(bp.tiles)) {
    if (tile.prop !== "bed" && tile.prop !== "stove") continue;
    const coord = parseTileKey(key);
    if (!coord || coord.y !== floor) continue;
    const cx = gridToLocalX(coord.x);
    const cz = gridToLocalZ(coord.z);
    if (tile.prop === "bed") {
      boxes.push({ minX: cx - 0.45, maxX: cx + 0.45, minZ: cz - 0.56, maxZ: cz + 0.56 });
    } else if (tile.prop === "stove") {
      boxes.push({ minX: cx - 0.42, maxX: cx + 0.42, minZ: cz - 0.42, maxZ: cz + 0.42 });
    }
  }
  return boxes;
}

// ---------- BUILT-IN PRESETS ----------

export function createStarterBasePreset(): BoatBlueprint {
  const tiles: Record<string, BlueprintTile> = {};
  for (let x = 0; x <= 2; x++) {
    for (let z = 0; z <= 4; z++) {
      tiles[tileKey(x, 0, z)] = { floor: true };
    }
  }
  return {
    name: "Tiny Tanic",
    woodColor: "#a0522d",
    tiles,
    windows: [],
  };
}

export function createClassicPreset(): BoatBlueprint {
  const bp = createStarterBasePreset();
  bp.name = "Classic Tiny Tanic";

  // Pure clean solid walls (no windowed walls!)
  bp.tiles[tileKey(0, 0, 0)] = { floor: true, wallN: "solid", wallW: "solid", roof: true };
  bp.tiles[tileKey(1, 0, 0)] = { floor: true, wallN: "solid", roof: true };
  bp.tiles[tileKey(2, 0, 0)] = { floor: true, wallN: "solid", wallE: "solid", roof: true };

  bp.tiles[tileKey(0, 0, 1)] = { floor: true, wallW: "solid", roof: true, prop: "bed" };
  bp.tiles[tileKey(1, 0, 1)] = { floor: true, roof: true, prop: "lantern" };
  bp.tiles[tileKey(2, 0, 1)] = { floor: true, wallE: "solid", roof: true, prop: "stove" };

  bp.tiles[tileKey(0, 0, 2)] = { floor: true, wallW: "solid", roof: true };
  bp.tiles[tileKey(1, 0, 2)] = { floor: true, roof: true };
  bp.tiles[tileKey(2, 0, 2)] = { floor: true, wallE: "solid", roof: true };

  bp.tiles[tileKey(1, 0, 4)] = { floor: true, prop: "helm" };

  // Standalone customizable windows punched cleanly through the walls!
  bp.windows = [
    {
      id: "classic-front",
      floor: 0,
      axis: "x",
      lineCoord: -3.5,
      offset: 0,
      centerY: 1.32,
      width: 2.5,
      height: 0.96,
      shape: "rect",
    },
    {
      id: "classic-left",
      floor: 0,
      axis: "z",
      lineCoord: -2.1,
      offset: -1.4,
      centerY: 1.32,
      width: 0.88,
      height: 0.88,
      shape: "circle",
    },
    {
      id: "classic-right",
      floor: 0,
      axis: "z",
      lineCoord: 2.1,
      offset: -1.4,
      centerY: 1.32,
      width: 0.88,
      height: 0.88,
      shape: "circle",
    },
  ];
  return bp;
}

export function createDoubleDeckerPreset(): BoatBlueprint {
  const bp = createStarterBasePreset();
  bp.name = "Double-Decker Chill";
  bp.woodColor = "#8d5524";

  bp.tiles[tileKey(0, 0, 0)] = { floor: true, wallN: "solid", wallW: "solid" };
  bp.tiles[tileKey(1, 0, 0)] = { floor: true, wallN: "solid" };
  bp.tiles[tileKey(2, 0, 0)] = { floor: true, wallN: "solid", wallE: "solid" };

  bp.tiles[tileKey(0, 0, 1)] = { floor: true, wallW: "solid", prop: "bed" };
  bp.tiles[tileKey(1, 0, 1)] = { floor: true, prop: "lantern" };
  bp.tiles[tileKey(2, 0, 1)] = { floor: true, wallE: "solid", prop: "stove" };

  bp.tiles[tileKey(0, 0, 2)] = { floor: true, wallW: "solid" };
  bp.tiles[tileKey(1, 0, 2)] = { floor: true };
  bp.tiles[tileKey(2, 0, 2)] = { floor: true, wallE: "solid" };

  bp.tiles[tileKey(0, 0, 3)] = { floor: true, prop: "stairs" };
  bp.tiles[tileKey(1, 0, 4)] = { floor: true, prop: "helm" };

  const rail: WallConfig = { type: "solid", widthScale: 1, heightScale: 0.36 };
  for (let x = 0; x <= 2; x++) {
    for (let z = 0; z <= 3; z++) {
      bp.tiles[tileKey(x, 1, z)] = { floor: true };
    }
  }

  bp.tiles[tileKey(0, 1, 0)] = { floor: true, wallN: "solid", wallW: "solid", roof: true };
  bp.tiles[tileKey(1, 1, 0)] = { floor: true, wallN: "solid", roof: true };
  bp.tiles[tileKey(2, 1, 0)] = { floor: true, wallN: "solid", wallE: "solid", roof: true };

  bp.tiles[tileKey(0, 1, 1)] = { floor: true, wallW: rail, roof: true };
  bp.tiles[tileKey(1, 1, 1)] = { floor: true, roof: true, prop: "lantern" };
  bp.tiles[tileKey(2, 1, 1)] = { floor: true, wallE: rail, roof: true, prop: "bed" };

  bp.tiles[tileKey(0, 1, 2)] = { floor: true, wallW: rail };
  bp.tiles[tileKey(2, 1, 2)] = { floor: true, wallE: rail };
  bp.tiles[tileKey(1, 1, 3)] = { floor: true, wallS: rail };
  bp.tiles[tileKey(2, 1, 3)] = { floor: true, wallE: rail, wallS: rail };

  // Standalone panoramic front windows across 3 full wall panels + circular portholes!
  bp.windows = [
    {
      id: "dd-f0-front",
      floor: 0,
      axis: "x",
      lineCoord: -3.5,
      offset: 0,
      centerY: 1.32,
      width: 2.8,
      height: 0.96,
      shape: "rect",
    },
    {
      id: "dd-f0-left",
      floor: 0,
      axis: "z",
      lineCoord: -2.1,
      offset: -1.4,
      centerY: 1.32,
      width: 0.85,
      height: 0.85,
      shape: "circle",
    },
    {
      id: "dd-f0-right",
      floor: 0,
      axis: "z",
      lineCoord: 2.1,
      offset: -1.4,
      centerY: 1.32,
      width: 0.85,
      height: 0.85,
      shape: "circle",
    },
    {
      id: "dd-f1-pano",
      floor: 1,
      axis: "x",
      lineCoord: -3.5,
      offset: 0,
      centerY: 1.24,
      width: 3.45,
      height: 0.98,
      shape: "rect",
    },
  ];
  return bp;
}

export const BOAT_PRESETS = [
  { id: "base", label: "Empty Base", create: createStarterBasePreset },
  { id: "classic", label: "Classic Tiny Tanic", create: createClassicPreset },
  {
    id: "double-decker",
    label: "Double-Decker Chill",
    create: createDoubleDeckerPreset,
  },
] as const;

export const WOOD_SWATCHES = [
  "#a0522d",
  "#8d5524",
  "#b5651d",
  "#6b4423",
  "#c68b59",
  "#5a3d2b",
] as const;
