import type { BoatBlueprint } from "../config/boatBlueprint";
import type { GamePhase, PlayerMode, TimeOfDay } from "./useBoatStore";

export interface PlayerSnapshot {
  id: string;
  name: string;
  color: string;
  localX: number;
  localY: number;
  localZ: number;
  floorLevel: 0 | 1 | 2;
  rotY: number;
  state: PlayerMode;
}

export interface RoomBoatState {
  driverId: string | null;
  gamePhase?: GamePhase;
  woodColor: string;
  boatName: string;
  timeOfDay: TimeOfDay;
  isCooking: boolean;
  lightOn: boolean;
  currentChunkIndex?: number;
  boatBlueprint?: BoatBlueprint;
}

export interface BoatTransformPayload {
  x: number;
  z: number;
  rotY: number;
  speed: number;
}

export interface ChatMessage {
  id: string;
  senderName: string;
  senderId: string;
  senderColor?: string;
  text: string;
  timestamp: number;
}

export interface RemotePlayerMotion {
  localX: number;
  localY: number;
  localZ: number;
  floorLevel: 0 | 1 | 2;
  rotY: number;
  state: PlayerMode;
}

/**
 * Non-reactive 60fps remote player targets.
 * Updated directly from Socket.io events and read inside useFrame()
 * to avoid triggering React re-renders every network packet.
 */
export const remotePlayersRef = new Map<string, RemotePlayerMotion>();

/**
 * Non-reactive 60fps remote boat transform target (used when NOT driving).
 */
export const remoteBoatRef: BoatTransformPayload = {
  x: 0,
  z: 0,
  rotY: 0,
  speed: 0,
};

/**
 * Temporary 5-second floating 3D speech bubbles keyed by player socket ID.
 */
export const chatBubblesRef = new Map<
  string,
  { text: string; expiresAt: number }
>();

export function clearMultiplayerRefs(): void {
  remotePlayersRef.clear();
  chatBubblesRef.clear();
  remoteBoatRef.x = 0;
  remoteBoatRef.z = 0;
  remoteBoatRef.rotY = 0;
  remoteBoatRef.speed = 0;
}
