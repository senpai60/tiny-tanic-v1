import { io } from "socket.io-client";
import type { Socket } from "socket.io-client";
import { audioManager } from "../audio/AudioManager";
import { boatPhysics, playerState, resetBoatInput } from "../store/boatInput";
import {
  carPhysics,
  hubPlayerState,
  remoteCarRef,
  resetHubCarTo,
  resetHubPlayerTo,
} from "../store/hubState";
import { useForestMapStore } from "../store/useForestMapStore";
import { getTerrainHeight } from "../world/terrainUtils";
import {
  chatBubblesRef,
  clearMultiplayerRefs,
  remoteBoatRef,
  remotePlayersRef,
} from "../store/multiplayerState";
import type {
  BoatTransformPayload,
  CarTransformPayload,
  ChatMessage,
  NetworkPlayerState,
  PlayerSnapshot,
  RoomBoatState,
  RoomCarState,
} from "../store/multiplayerState";
import { useBoatStore } from "../store/useBoatStore";
import { useMultiplayerStore } from "../store/useMultiplayerStore";

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

let socket: Socket | null = null;
let listenersBound = false;

interface RoomSnapshotResponse {
  ok: boolean;
  error?: string;
  roomId?: string;
  selfId?: string;
  room?: {
    players: Record<string, PlayerSnapshot>;
    boatState: RoomBoatState;
    boatTransform: BoatTransformPayload;
    carState?: RoomCarState;
    carTransform?: CarTransformPayload;
  };
}

function applyRoomBoatState(boatState: RoomBoatState): void {
  const mp = useMultiplayerStore.getState();
  const boat = useBoatStore.getState();
  const prevPhase = boat.gamePhase;
  const nextPhase = boatState.gamePhase ?? boat.gamePhase;

  if (nextPhase !== prevPhase) {
    resetBoatInput();
  }

  mp.setDriverId(boatState.driverId);

  boat.applyRemoteState({
    gamePhase: nextPhase,
    selectedRoute: boatState.selectedRoute ?? boat.selectedRoute,
    boatReadyAtDock:
      typeof boatState.boatReadyAtDock === "boolean"
        ? boatState.boatReadyAtDock
        : boat.boatReadyAtDock,
    tripPrep: boatState.tripPrep
      ? { ...boat.tripPrep, ...boatState.tripPrep }
      : boat.tripPrep,
    inventory: Array.isArray(boatState.inventory)
      ? boatState.inventory
      : boat.inventory,
    collectedDropIds: Array.isArray(boatState.collectedDropIds)
      ? boatState.collectedDropIds
      : boat.collectedDropIds,
    isAnchored:
      typeof boatState.isAnchored === "boolean"
        ? boatState.isAnchored
        : boat.isAnchored,
    isRaining:
      typeof boatState.isRaining === "boolean"
        ? boatState.isRaining
        : boat.isRaining,
    lanternsActive:
      typeof boatState.lanternsActive === "boolean"
        ? boatState.lanternsActive
        : boat.lanternsActive,
    cookingStartedAt:
      boatState.cookingStartedAt !== undefined
        ? boatState.cookingStartedAt
        : boat.cookingStartedAt,
    chickenReady:
      typeof boatState.chickenReady === "boolean"
        ? boatState.chickenReady
        : boat.chickenReady,
    radio: boatState.radio ?? boat.radio,
    boatBlueprint: boatState.boatBlueprint ?? boat.boatBlueprint,
    woodColor: boatState.woodColor,
    boatName: boatState.boatName,
    timeOfDay: boatState.timeOfDay,
    isCooking: boatState.isCooking,
    currentChunkIndex:
      typeof boatState.currentChunkIndex === "number"
        ? boatState.currentChunkIndex
        : boat.currentChunkIndex,
    props: {
      ...boat.props,
      lantern: boatState.lightOn,
    },
  });

  // Sync radio playback immediately when another player plays/pauses/skips
  if (boatState.radio) {
    audioManager.syncRadio(boatState.radio.isPlaying, boatState.radio.trackIndex);
  }

  // Safety: if another player legitimately holds the helm, return local player to ROAMING
  if (
    boatState.driverId !== null &&
    boatState.driverId !== mp.selfId &&
    boat.playerMode === "DRIVING"
  ) {
    resetBoatInput();
    boat.setPlayerMode("ROAMING");
  }
}

function ensureSocket(): Socket {
  if (!socket) {
    socket = io(SERVER_URL, {
      autoConnect: false,
      transports: ["websocket", "polling"],
      reconnectionAttempts: 10,
      reconnectionDelay: 1200,
    });
  }

  if (!listenersBound) {
    listenersBound = true;

    socket.on("room:players", (players: Record<string, PlayerSnapshot>) => {
      const mp = useMultiplayerStore.getState();
      mp.setPlayers(players);

      // Keep remotePlayersRef in sync with active room membership (zero re-render motion store)
      for (const id of Array.from(remotePlayersRef.keys())) {
        if (!players[id] || id === mp.selfId) {
          remotePlayersRef.delete(id);
          chatBubblesRef.delete(id);
        }
      }
      for (const [id, p] of Object.entries(players)) {
        if (id === mp.selfId) continue;
        if (!remotePlayersRef.has(id)) {
          remotePlayersRef.set(id, {
            localX: p.localX,
            localY: p.localY ?? 0.45,
            localZ: p.localZ,
            floorLevel: p.floorLevel ?? 0,
            rotY: p.rotY,
            state: p.state,
          });
        }
      }
    });

    socket.on("state:patched", ({ boatState }: { boatState: RoomBoatState }) => {
      applyRoomBoatState(boatState);
    });

    socket.on(
      "player:moved",
      (payload: {
        id: string;
        localX: number;
        localY?: number;
        localZ: number;
        floorLevel?: 0 | 1 | 2;
        rotY: number;
        state: NetworkPlayerState;
      }) => {
        if (payload.id === useMultiplayerStore.getState().selfId) return;
        remotePlayersRef.set(payload.id, {
          localX: payload.localX,
          localY: payload.localY ?? 0.45,
          localZ: payload.localZ,
          floorLevel: payload.floorLevel ?? 0,
          rotY: payload.rotY,
          state: payload.state,
        });
      }
    );

    socket.on("boat:transformed", (payload: BoatTransformPayload) => {
      const mp = useMultiplayerStore.getState();
      if (mp.driverId && mp.driverId === mp.selfId) return;

      remoteBoatRef.x = payload.x;
      remoteBoatRef.z = payload.z;
      remoteBoatRef.rotY = payload.rotY;
      remoteBoatRef.speed = payload.speed;
    });

    socket.on("car:state", (carState: RoomCarState) => {
      const mp = useMultiplayerStore.getState();
      mp.setCarState(carState);
      const boat = useBoatStore.getState();
      const wasInCar = boat.hubMode !== "ROAMING";
      if (carState.driverId === mp.selfId) {
        boat.setField("hubMode", "CAR_DRIVER");
      } else if (carState.passengerId === mp.selfId) {
        boat.setField("hubMode", "CAR_PASSENGER");
      } else if (wasInCar) {
        hubPlayerState.camYaw = carPhysics.rotY;
        hubPlayerState.rotY = carPhysics.rotY;
        boat.setField("hubMode", "ROAMING");
      }
    });

    socket.on("car:transformed", (payload: CarTransformPayload) => {
      const mp = useMultiplayerStore.getState();
      if (mp.carState.driverId && mp.carState.driverId === mp.selfId) return;
      remoteCarRef.x = payload.x;
      remoteCarRef.y = payload.y ?? remoteCarRef.y;
      remoteCarRef.z = payload.z;
      remoteCarRef.rotY = payload.rotY;
      remoteCarRef.pitch = payload.pitch ?? 0;
      remoteCarRef.roll = payload.roll ?? 0;
      remoteCarRef.speed = payload.speed;
      remoteCarRef.steerAngle = payload.steerAngle;
      if (!mp.carState.driverId) {
        resetHubCarTo(payload.x, payload.z, payload.rotY, payload.y ?? remoteCarRef.y);
      }
    });

    socket.on(
      "hub:spawn",
      (payload: {
        carTransform?: CarTransformPayload;
        spawns?: Record<string, { x: number; z: number; rotY: number; camYaw?: number }>;
      }) => {
        const mp = useMultiplayerStore.getState();
        resetBoatInput();
        if (payload.carTransform) {
          resetHubCarTo(
            payload.carTransform.x,
            payload.carTransform.z,
            payload.carTransform.rotY
          );
        }
        const mine = mp.selfId ? payload.spawns?.[mp.selfId] : undefined;
        if (mine) {
          resetHubPlayerTo(mine.x, mine.z, mine.rotY, mine.camYaw ?? mine.rotY);
        }
        if (payload.spawns) {
          for (const [id, sp] of Object.entries(payload.spawns)) {
            if (id === mp.selfId) continue;
            remotePlayersRef.set(id, {
              localX: sp.x,
              localY: 0,
              localZ: sp.z,
              floorLevel: 0,
              rotY: sp.rotY,
              state: "ROAMING",
            });
          }
        }
      }
    );

    socket.on("chat:message", (message: ChatMessage) => {
      useMultiplayerStore.getState().addMessage(message);
      chatBubblesRef.set(message.senderId, {
        text: message.text,
        expiresAt: performance.now() + 5000,
      });
    });

    socket.on("disconnect", () => {
      const mp = useMultiplayerStore.getState();
      if (mp.status === "connected") {
        mp.setConnection("error", "Connection lost — reconnecting...");
      }
    });

    socket.on("connect", () => {
      const mp = useMultiplayerStore.getState();
      if (mp.roomId && mp.status === "error") {
        mp.setConnection("connected", null);
      }
    });

    socket.on("connect_error", () => {
      useMultiplayerStore
        .getState()
        .setConnection(
          "error",
          `Could not connect to ${SERVER_URL}. Make sure the server is running.`
        );
    });
  }

  return socket;
}

export async function joinRoom(
  roomId: string,
  playerName: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanRoom = roomId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 12);
  const cleanName = playerName.trim().slice(0, 20) || "Sailor";

  if (!cleanRoom) {
    return { ok: false, error: "Please enter a valid room code." };
  }

  const mp = useMultiplayerStore.getState();
  mp.setConnection("connecting", null);

  const sock = ensureSocket();

  return new Promise((resolve) => {
    const finishError = (message: string) => {
      mp.setConnection("error", message);
      resolve({ ok: false, error: message });
    };

    const timeout = window.setTimeout(() => {
      finishError(`Timed out connecting to ${SERVER_URL}. Is /server running?`);
    }, 5000);

    const emitJoin = () => {
      sock.emit(
        "room:join",
        { roomId: cleanRoom, playerName: cleanName },
        (res: RoomSnapshotResponse) => {
          window.clearTimeout(timeout);
          if (!res?.ok || !res.room || !res.roomId || !res.selfId) {
            finishError(res?.error || "Failed to join room.");
            return;
          }

          clearMultiplayerRefs();
          mp.setRoomInfo(res.roomId, res.selfId, cleanName);
          mp.setPlayers(res.room.players);
          applyRoomBoatState(res.room.boatState);

          // Spawn local player at server-assigned offset to avoid overlapping partner
          const self = res.room.players[res.selfId];
          if (self) {
            playerState.x = self.localX;
            playerState.y = self.localY ?? 0.45;
            playerState.z = self.localZ;
            playerState.floorLevel = self.floorLevel ?? 0;
            playerState.yaw = self.rotY;
          }

          if (res.room.carState) {
            mp.setCarState(res.room.carState);
          }
          if (res.room.carTransform) {
            resetHubCarTo(
              res.room.carTransform.x,
              res.room.carTransform.z,
              res.room.carTransform.rotY
            );
          }

          // Initialize HUB_FOREST player spawn matching data-driven mapData
          const playerIndex = Math.max(
            0,
            Object.keys(res.room.players).indexOf(res.selfId)
          );
          const lm = useForestMapStore.getState().mapData.landmarks;
          if (res.room.boatState.boatReadyAtDock) {
            const by = lm.boatYard;
            const h = getTerrainHeight(by.x, by.z, useForestMapStore.getState().mapData);
            resetHubPlayerTo(by.x - 4, by.z + 3 + playerIndex * 1.6, by.rotY, by.rotY, h);
          } else {
            const sp = lm.spawn;
            const h = getTerrainHeight(sp.x, sp.z, useForestMapStore.getState().mapData);
            resetHubPlayerTo(sp.x - 2.6 + playerIndex * 1.8, sp.z + 2.2, sp.rotY, sp.rotY, h);
          }

          // Initialize boat transform from room snapshot
          const bt = res.room.boatTransform;
          remoteBoatRef.x = bt.x;
          remoteBoatRef.z = bt.z;
          remoteBoatRef.rotY = bt.rotY;
          remoteBoatRef.speed = bt.speed;
          boatPhysics.worldX = bt.x;
          boatPhysics.worldZ = bt.z;
          boatPhysics.yaw = bt.rotY;
          boatPhysics.speed = bt.speed;

          // Seed remote motion map for existing players
          for (const [id, p] of Object.entries(res.room.players)) {
            if (id === res.selfId) continue;
            remotePlayersRef.set(id, {
              localX: p.localX,
              localY: p.localY ?? 0.45,
              localZ: p.localZ,
              floorLevel: p.floorLevel ?? 0,
              rotY: p.rotY,
              state: p.state,
            });
          }

          // Sync URL query param (?room=CODE) for 1-click sharing
          const url = new URL(window.location.href);
          url.searchParams.set("room", res.roomId);
          window.history.replaceState({}, "", url.toString());

          mp.setConnection("connected", null);
          mp.setEntered(true);
          resolve({ ok: true });
        }
      );
    };

    if (sock.connected) {
      emitJoin();
    } else {
      sock.once("connect", emitJoin);
      sock.once("connect_error", () => {
        window.clearTimeout(timeout);
        sock.off("connect", emitJoin);
        finishError(
          `Could not connect to ${SERVER_URL}. Run "npm run dev" inside /server.`
        );
      });
      sock.connect();
    }
  });
}

export function leaveRoom(): void {
  if (socket?.connected) {
    socket.emit("room:leave");
    socket.disconnect();
  }
  clearMultiplayerRefs();
  resetBoatInput();
  useBoatStore.getState().setPlayerMode("ROAMING");
  useMultiplayerStore.getState().resetSession();
}

export function emitStatePatch(patch: Partial<RoomBoatState>): void {
  const { roomId, status } = useMultiplayerStore.getState();
  if (!socket?.connected || !roomId || status !== "connected") return;
  socket.emit("state:patch", { roomId, patch });
}

export function emitPlayerMove(payload: {
  localX: number;
  localY: number;
  localZ: number;
  floorLevel: 0 | 1 | 2;
  rotY: number;
  state: NetworkPlayerState;
}): void {
  const { roomId, status } = useMultiplayerStore.getState();
  if (!socket?.connected || !roomId || status !== "connected") return;
  socket.emit("player:move", { roomId, ...payload });
}

export function emitBoatTransform(payload: BoatTransformPayload): void {
  const { roomId, status, driverId, selfId } = useMultiplayerStore.getState();
  if (!socket?.connected || !roomId || status !== "connected") return;
  if (!driverId || driverId !== selfId) return;
  socket.emit("boat:transform", { roomId, ...payload });
}

export function requestCarEnter(seat?: "driver" | "passenger"): void {
  const { roomId, status } = useMultiplayerStore.getState();
  if (!socket?.connected || !roomId || status !== "connected") {
    const boat = useBoatStore.getState();
    boat.setField("hubMode", seat === "passenger" ? "CAR_PASSENGER" : "CAR_DRIVER");
    return;
  }
  socket.emit("car:enter", { roomId, seat });
}

export function requestCarExit(): void {
  const { roomId, status } = useMultiplayerStore.getState();
  if (!socket?.connected || !roomId || status !== "connected") {
    useBoatStore.getState().setField("hubMode", "ROAMING");
    return;
  }
  socket.emit("car:exit", { roomId });
}

export function emitCarTransform(payload: CarTransformPayload): void {
  const { roomId, status, carState, selfId } = useMultiplayerStore.getState();
  if (!socket?.connected || !roomId || status !== "connected") return;
  if (!carState.driverId || carState.driverId !== selfId) return;
  socket.emit("car:transform", { roomId, ...payload });
}

export function sendChatMessage(text: string): void {
  const { roomId, status } = useMultiplayerStore.getState();
  const clean = text.trim();
  if (!clean || !socket?.connected || !roomId || status !== "connected") return;
  socket.emit("chat:send", { roomId, text: clean });
}
