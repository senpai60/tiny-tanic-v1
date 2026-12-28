import { io } from "socket.io-client";
import type { Socket } from "socket.io-client";
import { boatPhysics, playerState, resetBoatInput } from "../store/boatInput";
import {
  chatBubblesRef,
  clearMultiplayerRefs,
  remoteBoatRef,
  remotePlayersRef,
} from "../store/multiplayerState";
import type {
  BoatTransformPayload,
  ChatMessage,
  PlayerSnapshot,
  RoomBoatState,
} from "../store/multiplayerState";
import { useBoatStore } from "../store/useBoatStore";
import type { PlayerMode } from "../store/useBoatStore";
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
  };
}

function applyRoomBoatState(boatState: RoomBoatState): void {
  const mp = useMultiplayerStore.getState();
  const boat = useBoatStore.getState();

  mp.setDriverId(boatState.driverId);

  boat.applyRemoteState({
    gamePhase: boatState.gamePhase ?? boat.gamePhase,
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
      reconnectionAttempts: 5,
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
        state: PlayerMode;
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
      // Only follow remote transform if local player is NOT the current driver
      const mp = useMultiplayerStore.getState();
      if (mp.driverId && mp.driverId === mp.selfId) return;

      remoteBoatRef.x = payload.x;
      remoteBoatRef.z = payload.z;
      remoteBoatRef.rotY = payload.rotY;
      remoteBoatRef.speed = payload.speed;
    });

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
        mp.setConnection("error", "Disconnected from server. Reconnecting...");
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
  state: PlayerMode;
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

export function sendChatMessage(text: string): void {
  const { roomId, status } = useMultiplayerStore.getState();
  const clean = text.trim();
  if (!clean || !socket?.connected || !roomId || status !== "connected") return;
  socket.emit("chat:send", { roomId, text: clean });
}
