import { create } from "zustand";

export type WorldMap = "canyon" | "waterfall" | "night_lake";
export type TimeOfDay = "day" | "sunset" | "night";
export type RoofStyle = "flat" | "curved";
export type WindowStyle = "square" | "round";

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

export interface BoatState {
  // World state
  map: WorldMap;
  timeOfDay: TimeOfDay;

  // Boat customization state
  boatName: string;
  woodColor: string;
  parts: BoatParts;
  props: BoatProps;
  isCooking: boolean;
}

export interface BoatActions {
  setField: <K extends keyof BoatState>(key: K, value: BoatState[K]) => void;
  togglePart: {
    <K extends keyof BoatParts>(partKey: K, value: BoatParts[K]): void;
    (partKey: "cabin" | "solarPanel"): void;
  };
  toggleProp: (propKey: keyof BoatProps) => void;
  applyRemoteState: (remoteState: Partial<BoatState>) => void;
}

export type BoatStore = BoatState & BoatActions;

export const useBoatStore = create<BoatStore>()((set) => ({
  // World state
  map: "canyon",
  timeOfDay: "sunset",

  // Boat customization state
  boatName: "Tiny Tanic",
  woodColor: "#a0522d",
  parts: {
    cabin: true,
    roofStyle: "curved",
    windowStyle: "round",
    solarPanel: false,
  },
  props: {
    stove: true,
    chickenPot: false,
    lantern: true,
    bed: true,
  },
  isCooking: false,

  // Actions (Inhi ko baad me Socket.io se emit karenge)
  setField: (key, value) =>
    set({ [key]: value } as Pick<BoatState, typeof key>),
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

  // Multiplayer sync ke liye ready hook
  applyRemoteState: (remoteState) =>
    set((state) => ({ ...state, ...remoteState })),
}));
