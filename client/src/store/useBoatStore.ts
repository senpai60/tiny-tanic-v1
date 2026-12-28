import { create } from "zustand";
import {
  cloneBlueprint,
  createStarterBasePreset,
  isTileEmpty,
  tileKey,
} from "../config/boatBlueprint";
import type {
  BlueprintTile,
  BoatBlueprint,
  BoatWindow,
} from "../config/boatBlueprint";
import type { InventoryItemId } from "../config/chunksConfig";
import { IS_MOBILE_GPU } from "../utils/device";

export type WorldMap = "canyon" | "waterfall" | "night_lake";
export type TimeOfDay = "day" | "sunset" | "night";
export type RoofStyle = "flat" | "curved";
export type WindowStyle = "square" | "round";
export type PlayerMode = "ROAMING" | "DRIVING" | "CHILLING";
export type HubMode = "ROAMING" | "CAR_DRIVER" | "CAR_PASSENGER";
export type GamePhase = "HUB_FOREST" | "BOAT_BUILDER" | "RIVER_VOYAGE";
export type SelectedRoute = "pine_canyon" | "moonlight_falls";
export type HubPrompt =
  | null
  | "ENTER_CAR_DRIVER"
  | "ENTER_CAR_PASSENGER"
  | "EXIT_CAR"
  | "ORDER_COFFEE"
  | "BUY_GROCERIES"
  | "DISCOVER_OVERLOOK"
  | "OPEN_BUILDER"
  | "BOARD_BOAT";

export interface TripPrepState {
  coffeePickedUp: boolean;
  groceriesBought: boolean;
  overlookVisited: boolean;
  boatPlanned: boolean;
  readyToLaunch: boolean;
}

export interface BoatParts {
  cabin: boolean;
  roofStyle: RoofStyle;
  windowStyle: WindowStyle;
  solarPanel: boolean;
}

export interface BoatProps {
  stove: boolean;
  chickenPot: boolean;
  lantern: boolean;
  bed: boolean;
}

export interface RadioState {
  isPlaying: boolean;
  trackIndex: number;
}

export interface BoatState {
  // Phase & world state
  gamePhase: GamePhase;
  selectedRoute: SelectedRoute;
  boatReadyAtDock: boolean;
  map: WorldMap;
  timeOfDay: TimeOfDay;

  // Dynamic snap-grid blueprint
  boatBlueprint: BoatBlueprint;

  // Legacy/convenience boat metadata (kept synced with boatBlueprint)
  boatName: string;
  woodColor: string;
  parts: BoatParts;
  props: BoatProps;
  isCooking: boolean;

  // Builder UI slow state (0..2 = Floor 1, Floor 2, Floor 3)
  builderFloor: 0 | 1 | 2;
  showTouchControls: boolean;
  photoMode: boolean;
  graphicsQuality: "high" | "lite";

  // Hub Forest slow UI state
  hubMode: HubMode;
  hubPrompt: HubPrompt;
  tripPrep: TripPrepState;
  gpsTargetId: string | null;
  worldMapOpen: boolean;
  hubToast: string | null;

  // Shared trip inventory, weather & cabin activity state (synced via Socket.io)
  inventory: InventoryItemId[];
  collectedDropIds: string[];
  isAnchored: boolean;
  isRaining: boolean;
  lanternsActive: boolean;
  cookingStartedAt: number | null;
  chickenReady: boolean;
  radio: RadioState;

  // Driving / player mode slow state (60fps lives in boatInput.ts)
  playerMode: PlayerMode;
  isDriving: boolean;
  nearHelm: boolean;
  nearLadder: boolean;
  nearStove: boolean;
  nearBed: boolean;
  nearDrop: { id: string; itemId: InventoryItemId; label: string } | null;
  nearDockZone: string | null;
  playerFloor: 0 | 1 | 2;
  currentChunkIndex: number;
  autoTurningToast: string | null;
  activityToast: string | null;
  emoteBurstAt: number;
}

export interface BoatActions {
  setField: <K extends keyof BoatState>(key: K, value: BoatState[K]) => void;
  setPlayerMode: (mode: PlayerMode) => void;
  setBlueprint: (blueprint: BoatBlueprint) => void;
  updateBlueprintTile: (
    x: number,
    y: number,
    z: number,
    patch: Partial<BlueprintTile>
  ) => void;
  setBlueprintMeta: (patch: { name?: string; woodColor?: string }) => void;
  addWindow: (win: BoatWindow) => void;
  updateWindow: (id: string, patch: Partial<BoatWindow>) => void;
  removeWindow: (id: string) => void;
  togglePart: {
    <K extends keyof BoatParts>(partKey: K, value: BoatParts[K]): void;
    (partKey: "cabin" | "solarPanel"): void;
  };
  toggleProp: (propKey: keyof BoatProps) => void;
  applyRemoteState: (remoteState: Partial<BoatState>) => void;
}

export type BoatStore = BoatState & BoatActions;

const INITIAL_BLUEPRINT = createStarterBasePreset();
const DETECT_TOUCH =
  typeof window !== "undefined" &&
  (Boolean(window.matchMedia?.("(pointer: coarse)").matches) ||
    "ontouchstart" in window);

export const useBoatStore = create<BoatStore>()((set) => ({
  gamePhase: "HUB_FOREST",
  selectedRoute: "pine_canyon",
  boatReadyAtDock: false,
  map: "canyon",
  timeOfDay: "day",

  boatBlueprint: INITIAL_BLUEPRINT,
  boatName: INITIAL_BLUEPRINT.name,
  woodColor: INITIAL_BLUEPRINT.woodColor,
  parts: {
    cabin: true,
    roofStyle: "curved",
    windowStyle: "round",
    solarPanel: false,
  },
  props: {
    stove: true,
    chickenPot: true,
    lantern: true,
    bed: true,
  },
  isCooking: false,

  builderFloor: 0,
  showTouchControls: DETECT_TOUCH,
  photoMode: false,
  graphicsQuality: IS_MOBILE_GPU ? "lite" : "high",
  hubMode: "ROAMING",
  hubPrompt: null,
  tripPrep: {
    coffeePickedUp: false,
    groceriesBought: false,
    overlookVisited: false,
    boatPlanned: false,
    readyToLaunch: false,
  },
  gpsTargetId: "coffee",
  worldMapOpen: false,
  hubToast: null,

  inventory: [],
  collectedDropIds: [],
  isAnchored: false,
  isRaining: false,
  lanternsActive: false,
  cookingStartedAt: null,
  chickenReady: false,
  radio: { isPlaying: false, trackIndex: 0 },

  playerMode: "ROAMING",
  isDriving: false,
  nearHelm: false,
  nearLadder: false,
  nearStove: false,
  nearBed: false,
  nearDrop: null,
  nearDockZone: null,
  playerFloor: 0,
  currentChunkIndex: 0,
  autoTurningToast: null,
  activityToast: null,
  emoteBurstAt: 0,

  setField: (key, value) =>
    set({ [key]: value } as Pick<BoatState, typeof key>),
  setPlayerMode: (mode) =>
    set({ playerMode: mode, isDriving: mode === "DRIVING" }),

  setBlueprint: (blueprint) => {
    const next = cloneBlueprint(blueprint);
    set({
      boatBlueprint: next,
      boatName: next.name,
      woodColor: next.woodColor,
    });
  },

  updateBlueprintTile: (x, y, z, patch) =>
    set((state) => {
      const next = cloneBlueprint(state.boatBlueprint);
      const key = tileKey(x, y, z);
      const prev = next.tiles[key] ?? { floor: false };
      const merged: BlueprintTile = { ...prev, ...patch };
      if (isTileEmpty(merged)) {
        delete next.tiles[key];
      } else {
        next.tiles[key] = merged;
      }
      return { boatBlueprint: next };
    }),

  setBlueprintMeta: (patch) =>
    set((state) => {
      const next = cloneBlueprint(state.boatBlueprint);
      if (patch.name !== undefined) next.name = patch.name;
      if (patch.woodColor !== undefined) next.woodColor = patch.woodColor;
      return {
        boatBlueprint: next,
        boatName: next.name,
        woodColor: next.woodColor,
      };
    }),

  addWindow: (win) =>
    set((state) => {
      const next = cloneBlueprint(state.boatBlueprint);
      next.windows.push({ ...win });
      return { boatBlueprint: next };
    }),

  updateWindow: (id, patch) =>
    set((state) => {
      const next = cloneBlueprint(state.boatBlueprint);
      next.windows = next.windows.map((w) =>
        w.id === id ? { ...w, ...patch } : w
      );
      return { boatBlueprint: next };
    }),

  removeWindow: (id) =>
    set((state) => {
      const next = cloneBlueprint(state.boatBlueprint);
      next.windows = next.windows.filter((w) => w.id !== id);
      return { boatBlueprint: next };
    }),

  togglePart: <K extends keyof BoatParts>(partKey: K, value?: BoatParts[K]) =>
    set((state) => {
      if (value !== undefined) {
        return { parts: { ...state.parts, [partKey]: value } };
      }
      if (partKey === "cabin" || partKey === "solarPanel") {
        return { parts: { ...state.parts, [partKey]: !state.parts[partKey] } };
      }
      return state;
    }),

  toggleProp: (propKey) =>
    set((state) => ({
      props: { ...state.props, [propKey]: !state.props[propKey] },
    })),

  applyRemoteState: (remoteState) =>
    set((state) => ({ ...state, ...remoteState })),
}));
