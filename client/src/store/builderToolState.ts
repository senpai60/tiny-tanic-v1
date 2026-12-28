import { create } from "zustand";
import { DEFAULT_WALL_CONFIG } from "../config/boatBlueprint";
import type { WindowShape } from "../config/boatBlueprint";

export type BuilderTab = "structure" | "windows" | "props" | "presets" | "style" | "delete";

export type BuilderTool =
  | "floor"
  | "wall_solid"
  | "roof_flat"
  | "roof_curved"
  | "window"
  | "helm"
  | "bed"
  | "stove"
  | "stairs"
  | "ladder"
  | "lantern"
  | "fairy_lights"
  | "campfire_chair"
  | "delete";

interface BuilderToolState {
  activeTab: BuilderTab;
  activeTool: BuilderTool;
  wallWidthScale: number;
  wallHeightScale: number;
  windowShape: WindowShape;
  selectedWindowId: string | null;
  isDraggingWindow: boolean;
  launchError: string | null;
  setTab: (tab: BuilderTab) => void;
  setTool: (tool: BuilderTool) => void;
  setWallParams: (patch: { wallWidthScale?: number; wallHeightScale?: number }) => void;
  setWindowShape: (shape: WindowShape) => void;
  setSelectedWindowId: (id: string | null) => void;
  setDraggingWindow: (dragging: boolean) => void;
  setLaunchError: (err: string | null) => void;
}

export const useBuilderToolStore = create<BuilderToolState>()((set) => ({
  activeTab: "structure",
  activeTool: "wall_solid",
  wallWidthScale: DEFAULT_WALL_CONFIG.widthScale,
  wallHeightScale: DEFAULT_WALL_CONFIG.heightScale,
  windowShape: "rect",
  selectedWindowId: null,
  isDraggingWindow: false,
  launchError: null,
  setTab: (activeTab) => set({ activeTab, launchError: null }),
  setTool: (activeTool) => set({ activeTool, launchError: null }),
  setWallParams: (patch) => set((state) => ({ ...state, ...patch })),
  setWindowShape: (windowShape) => set({ windowShape }),
  setSelectedWindowId: (selectedWindowId) => set({ selectedWindowId }),
  setDraggingWindow: (isDraggingWindow) => set({ isDraggingWindow }),
  setLaunchError: (launchError) => set({ launchError }),
}));
