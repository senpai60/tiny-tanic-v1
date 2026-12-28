import { create } from "zustand";
import type { ChatMessage, PlayerSnapshot, RoomCarState } from "./multiplayerState";

export type ConnectionStatus = "idle" | "connecting" | "connected" | "error";

export interface MultiplayerState {
  hasEntered: boolean;
  status: ConnectionStatus;
  error: string | null;
  roomId: string | null;
  selfId: string | null;
  playerName: string;
  players: Record<string, PlayerSnapshot>;
  driverId: string | null;
  carState: RoomCarState;
  messages: ChatMessage[];
  unreadCount: number;
  isChatOpen: boolean;
}

export interface MultiplayerActions {
  setEntered: (entered: boolean) => void;
  setConnection: (status: ConnectionStatus, error?: string | null) => void;
  setRoomInfo: (roomId: string | null, selfId: string | null, playerName?: string) => void;
  setPlayers: (players: Record<string, PlayerSnapshot>) => void;
  setDriverId: (driverId: string | null) => void;
  setCarState: (carState: RoomCarState) => void;
  addMessage: (message: ChatMessage) => void;
  setChatOpen: (open: boolean) => void;
  resetSession: () => void;
}

export type MultiplayerStore = MultiplayerState & MultiplayerActions;

export const useMultiplayerStore = create<MultiplayerStore>()((set) => ({
  hasEntered: false,
  status: "idle",
  error: null,
  roomId: null,
  selfId: null,
  playerName: "",
  players: {},
  driverId: null,
  carState: { driverId: null, passengerId: null },
  messages: [],
  unreadCount: 0,
  isChatOpen: false,

  setEntered: (entered) => set({ hasEntered: entered }),
  setConnection: (status, error = null) => set({ status, error }),
  setRoomInfo: (roomId, selfId, playerName) =>
    set((state) => ({
      roomId,
      selfId,
      playerName: playerName !== undefined ? playerName : state.playerName,
    })),
  setPlayers: (players) => set({ players }),
  setDriverId: (driverId) => set({ driverId }),
  setCarState: (carState) => set({ carState }),
  addMessage: (message) =>
    set((state) => ({
      messages: [...state.messages.slice(-99), message],
      unreadCount: state.isChatOpen ? 0 : state.unreadCount + 1,
    })),
  setChatOpen: (open) =>
    set((state) => ({
      isChatOpen: open,
      unreadCount: open ? 0 : state.unreadCount,
    })),
  resetSession: () =>
    set({
      hasEntered: false,
      status: "idle",
      error: null,
      roomId: null,
      selfId: null,
      players: {},
      driverId: null,
      carState: { driverId: null, passengerId: null },
      messages: [],
      unreadCount: 0,
      isChatOpen: false,
    }),
}));
