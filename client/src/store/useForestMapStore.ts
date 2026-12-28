import { create } from "zustand";
import rawDefaultMap from "../data/forestMapData.json";
import type {
  ForestMapData,
  LandmarkPose,
  OverlookMarker,
  RoadDef,
  TerrainBrushMode,
} from "../world/terrainUtils";

export type EditorTab = "terrain" | "roads" | "props" | "landmarks";
export type PropBrushKind = "trees" | "rocks" | "bushes";
export type PropBrushAction = "paint" | "erase";
export type LandmarkTarget = "spawn" | "boatYard" | "riverDock" | "overlook";

export const IS_EDITOR_URL =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("editor") === "1";

/** Show the World Editor toggle in local Vite dev mode or when ?editor=1 is set. */
export const CAN_OPEN_EDITOR =
  IS_EDITOR_URL || Boolean(import.meta.env.DEV);

const DEFAULT_MAP = rawDefaultMap as unknown as ForestMapData;

function cloneMap(m: ForestMapData): ForestMapData {
  return {
    ...m,
    terrain: {
      ...m.terrain,
      heights: m.terrain.heights.slice(),
    },
    roads: m.roads.map((r) => ({
      ...r,
      points: r.points.map((p) => [p[0], p[1], p[2]] as [number, number, number]),
    })),
    props: {
      trees: m.props.trees.map((t) => ({ ...t })),
      sakuraTrees: m.props.sakuraTrees?.map((t) => ({ ...t })),
      saplings: m.props.saplings?.map((t) => ({ ...t })),
      rocks: m.props.rocks.map((r) => ({ ...r })),
      bushes: m.props.bushes.map((b) => ({ ...b })),
    },
    landmarks: {
      spawn: { ...m.landmarks.spawn },
      boatYard: { ...m.landmarks.boatYard },
      riverDock: { ...m.landmarks.riverDock },
      overlooks: m.landmarks.overlooks.map((o) => ({ ...o })),
    },
  };
}

interface ForestMapStore {
  mapData: ForestMapData;
  terrainVersion: number;
  editorActive: boolean;
  editorTab: EditorTab;
  undoStack: ForestMapData[];

  // Terrain tool state
  brushMode: TerrainBrushMode;
  brushRadius: number;
  brushStrength: number;

  // Road tool state
  activeRoadId: string;
  selectedPointIdx: number | null;

  // Props brush state
  propKind: PropBrushKind;
  propAction: PropBrushAction;
  propRadius: number;
  propDensity: number;

  // Landmark tool state
  selectedLandmark: LandmarkTarget;

  // Status toast
  editorToast: string | null;

  setEditorActive: (active: boolean) => void;
  setEditorTab: (tab: EditorTab) => void;
  setBrush: (patch: { brushMode?: TerrainBrushMode; brushRadius?: number; brushStrength?: number }) => void;
  setActiveRoadId: (id: string) => void;
  setSelectedPointIdx: (idx: number | null) => void;
  setPropBrush: (patch: { propKind?: PropBrushKind; propAction?: PropBrushAction; propRadius?: number; propDensity?: number }) => void;
  setSelectedLandmark: (target: LandmarkTarget) => void;
  setEditorToast: (msg: string | null) => void;

  pushUndo: () => void;
  undo: () => void;
  replaceMapData: (data: ForestMapData, recordUndo?: boolean) => void;
  updateHeights: (heights: number[]) => void;
  updateRoad: (id: string, patch: Partial<RoadDef>) => void;
  addRoad: (road: RoadDef) => void;
  deleteRoad: (id: string) => void;
  setProps: (props: ForestMapData["props"]) => void;
  setLandmark: (key: "spawn" | "boatYard" | "riverDock", pose: LandmarkPose) => void;
  addOverlook: (ov: OverlookMarker) => void;
}

export const useForestMapStore = create<ForestMapStore>()((set) => ({
  mapData: DEFAULT_MAP,
  terrainVersion: 0,
  editorActive: IS_EDITOR_URL,
  editorTab: "terrain",
  undoStack: [],

  brushMode: "raise",
  brushRadius: 24,
  brushStrength: 1.0,

  activeRoadId: DEFAULT_MAP.roads[0]?.id ?? "",
  selectedPointIdx: null,

  propKind: "trees",
  propAction: "paint",
  propRadius: 16,
  propDensity: 4,

  selectedLandmark: "spawn",
  editorToast: null,

  setEditorActive: (editorActive) => set({ editorActive }),
  setEditorTab: (editorTab) => set({ editorTab }),
  setBrush: (patch) => set((s) => ({ ...s, ...patch })),
  setActiveRoadId: (activeRoadId) => set({ activeRoadId, selectedPointIdx: null }),
  setSelectedPointIdx: (selectedPointIdx) => set({ selectedPointIdx }),
  setPropBrush: (patch) => set((s) => ({ ...s, ...patch })),
  setSelectedLandmark: (selectedLandmark) => set({ selectedLandmark }),
  setEditorToast: (editorToast) => set({ editorToast }),

  pushUndo: () =>
    set((s) => ({
      undoStack: [...s.undoStack.slice(-19), cloneMap(s.mapData)],
    })),

  undo: () =>
    set((s) => {
      if (s.undoStack.length === 0) return s;
      const prev = s.undoStack[s.undoStack.length - 1];
      return {
        mapData: prev,
        terrainVersion: s.terrainVersion + 1,
        undoStack: s.undoStack.slice(0, -1),
        editorToast: "Undone",
      };
    }),

  replaceMapData: (data, recordUndo = true) =>
    set((s) => ({
      undoStack: recordUndo ? [...s.undoStack.slice(-19), cloneMap(s.mapData)] : s.undoStack,
      mapData: cloneMap(data),
      terrainVersion: s.terrainVersion + 1,
      activeRoadId: data.roads[0]?.id ?? "",
      selectedPointIdx: null,
    })),

  updateHeights: (heights) =>
    set((s) => ({
      mapData: {
        ...s.mapData,
        terrain: { ...s.mapData.terrain, heights },
      },
      terrainVersion: s.terrainVersion + 1,
    })),

  updateRoad: (id, patch) =>
    set((s) => ({
      mapData: {
        ...s.mapData,
        roads: s.mapData.roads.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      },
    })),

  addRoad: (road) =>
    set((s) => ({
      undoStack: [...s.undoStack.slice(-19), cloneMap(s.mapData)],
      mapData: { ...s.mapData, roads: [...s.mapData.roads, road] },
      activeRoadId: road.id,
      selectedPointIdx: road.points.length - 1,
    })),

  deleteRoad: (id) =>
    set((s) => {
      const roads = s.mapData.roads.filter((r) => r.id !== id);
      return {
        undoStack: [...s.undoStack.slice(-19), cloneMap(s.mapData)],
        mapData: { ...s.mapData, roads },
        activeRoadId: roads[0]?.id ?? "",
        selectedPointIdx: null,
      };
    }),

  setProps: (props) =>
    set((s) => ({
      mapData: { ...s.mapData, props },
    })),

  setLandmark: (key, pose) =>
    set((s) => ({
      mapData: {
        ...s.mapData,
        landmarks: { ...s.mapData.landmarks, [key]: pose },
      },
    })),

  addOverlook: (ov) =>
    set((s) => ({
      mapData: {
        ...s.mapData,
        landmarks: {
          ...s.mapData.landmarks,
          overlooks: [...s.mapData.landmarks.overlooks, ov],
        },
      },
    })),
}));
