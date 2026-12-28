import type { BoatBlueprint } from "../config/boatBlueprint";
import type { InventoryItemId } from "../config/chunksConfig";
import type {
  GamePhase,
  HubMode,
  SelectedRoute,
  TimeOfDay,
  TripPrepState,
} from "./useBoatStore";

export type NetworkPlayerState =
  | "ROAMING"
  | "DRIVING"
  | "CHILLING"
  | "CAR_DRIVER"
  | "CAR_PASSENGER";

export interface PlayerSnapshot {
  id: string;
  name: string;
  color: string;
  localX: number;
  localY: number;
  localZ: number;
  floorLevel: 0 | 1 | 2;
  rotY: number;
  state: NetworkPlayerState;
}

export interface RoomCarState {
  driverId: string | null;
  passengerId: string | null;
}

export interface CarTransformPayload {
  x: number;
  y?: number;
  z: number;
  rotY: number;
  pitch?: number;
  roll?: number;
  speed: number;
  steerAngle: number;
}

export interface RoomBoatState {
  driverId: string | null;
  gamePhase?: GamePhase;
  selectedRoute?: SelectedRoute;
  boatReadyAtDock?: boolean;
  tripPrep?: TripPrepState;
  inventory?: InventoryItemId[];
  collectedDropIds?: string[];
  isAnchored?: boolean;
  isRaining?: boolean;
  lanternsActive?: boolean;
  cookingStartedAt?: number | null;
  chickenReady?: boolean;
  radio?: { isPlaying: boolean; trackIndex: number };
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
  state: NetworkPlayerState | HubMode;
}

export const remotePlayersRef = new Map<string, RemotePlayerMotion>();

export const remoteBoatRef: BoatTransformPayload = {
  x: 0,
  z: 0,
  rotY: 0,
  speed: 0,
};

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
