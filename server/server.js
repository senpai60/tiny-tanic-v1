import http from "node:http";
import { randomUUID } from "node:crypto";
import { Server } from "socket.io";
import { createApp } from "./src/app.js";

const PORT = Number(process.env.PORT) || 3001;

const PLAYER_COLORS = [
  "#2a9d8f",
  "#e76f51",
  "#3b82f6",
  "#a855f7",
  "#eab308",
  "#ec4899",
];

const DEFAULT_BOAT_STATE = {
  driverId: null,
  woodColor: "#a0522d",
  boatName: "Tiny Tanic",
  timeOfDay: "sunset",
  isCooking: true,
  lightOn: true,
  currentChunkIndex: 0,
};

const VALID_TIME_OF_DAY = new Set(["day", "sunset", "night"]);

/** @type {Record<string, { players: Record<string, any>, boatState: typeof DEFAULT_BOAT_STATE, boatTransform: { x: number, z: number, rotY: number, speed: number } }>} */
const rooms = {};

function normalizeRoomId(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 12);
}

function normalizeName(raw) {
  if (typeof raw !== "string") return "Sailor";
  const cleaned = raw.trim().slice(0, 20);
  return cleaned || "Sailor";
}

function getOrCreateRoom(roomId) {
  if (!rooms[roomId]) {
    rooms[roomId] = {
      players: {},
      boatState: { ...DEFAULT_BOAT_STATE },
      boatTransform: { x: 0, z: 0, rotY: 0, speed: 0 },
    };
  }
  return rooms[roomId];
}

function pickDistinctColor(players) {
  const used = new Set(Object.values(players).map((p) => p.color));
  const free = PLAYER_COLORS.find((c) => !used.has(c));
  return free || PLAYER_COLORS[Object.keys(players).length % PLAYER_COLORS.length];
}

function sanitizePatch(room, socketId, rawPatch) {
  if (!rawPatch || typeof rawPatch !== "object") return null;
  const clean = {};

  if ("driverId" in rawPatch) {
    const requested = rawPatch.driverId;
    if (requested === socketId) {
      // Only claim helm if nobody else currently holds it
      if (room.boatState.driverId === null || room.boatState.driverId === socketId) {
        clean.driverId = socketId;
      }
    } else if (requested === null) {
      // Only the current driver can release the helm
      if (room.boatState.driverId === socketId) {
        clean.driverId = null;
      }
    }
  }

  if (typeof rawPatch.woodColor === "string" && /^#[0-9a-fA-F]{6}$/.test(rawPatch.woodColor)) {
    clean.woodColor = rawPatch.woodColor;
  }
  if (typeof rawPatch.boatName === "string") {
    const name = rawPatch.boatName.trim().slice(0, 24);
    if (name) clean.boatName = name;
  }
  if (typeof rawPatch.timeOfDay === "string" && VALID_TIME_OF_DAY.has(rawPatch.timeOfDay)) {
    clean.timeOfDay = rawPatch.timeOfDay;
  }
  if (typeof rawPatch.isCooking === "boolean") {
    clean.isCooking = rawPatch.isCooking;
  }
  if (typeof rawPatch.lightOn === "boolean") {
    clean.lightOn = rawPatch.lightOn;
  }
  if (
    typeof rawPatch.currentChunkIndex === "number" &&
    Number.isInteger(rawPatch.currentChunkIndex) &&
    rawPatch.currentChunkIndex >= 0 &&
    rawPatch.currentChunkIndex <= 10
  ) {
    // Only advance chunks forward so a lagging client never reverts progression
    clean.currentChunkIndex = Math.max(
      room.boatState.currentChunkIndex || 0,
      rawPatch.currentChunkIndex
    );
  }

  return Object.keys(clean).length > 0 ? clean : null;
}

const app = createApp(rooms);
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: true,
    credentials: true,
  },
});

function removeSocketFromRoom(socket) {
  const prevRoomId = socket.data.roomId;
  if (!prevRoomId || !rooms[prevRoomId]) return;

  const room = rooms[prevRoomId];
  delete room.players[socket.id];
  socket.leave(prevRoomId);
  socket.data.roomId = null;

  if (room.boatState.driverId === socket.id) {
    room.boatState.driverId = null;
    io.to(prevRoomId).emit("state:patched", { boatState: room.boatState });
  }

  const remaining = Object.keys(room.players).length;
  if (remaining === 0) {
    delete rooms[prevRoomId];
  } else {
    io.to(prevRoomId).emit("room:players", room.players);
  }
}

io.on("connection", (socket) => {
  socket.on("room:join", (payload = {}, ack) => {
    const roomId = normalizeRoomId(payload.roomId);
    if (!roomId) {
      if (typeof ack === "function") ack({ ok: false, error: "Invalid room code." });
      return;
    }

    // Leave any previous room cleanly before joining
    removeSocketFromRoom(socket);

    const room = getOrCreateRoom(roomId);
    const existingCount = Object.keys(room.players).length;
    const player = {
      id: socket.id,
      name: normalizeName(payload.playerName),
      color: pickDistinctColor(room.players),
      localX: existingCount === 0 ? 0 : existingCount % 2 === 1 ? -0.5 : 0.5,
      localZ: 1.35,
      rotY: 0,
      state: "ROAMING",
    };

    room.players[socket.id] = player;
    socket.data.roomId = roomId;
    socket.join(roomId);

    const snapshot = {
      ok: true,
      roomId,
      selfId: socket.id,
      room,
    };

    if (typeof ack === "function") ack(snapshot);
    socket.emit("room:snapshot", snapshot);
    io.to(roomId).emit("room:players", room.players);
  });

  socket.on("state:patch", (payload = {}) => {
    const roomId = normalizeRoomId(payload.roomId || socket.data.roomId);
    const room = rooms[roomId];
    if (!room || !room.players[socket.id]) return;

    const clean = sanitizePatch(room, socket.id, payload.patch);
    if (!clean) return;

    Object.assign(room.boatState, clean);
    io.to(roomId).emit("state:patched", { boatState: room.boatState });
  });

  socket.on("player:move", (payload = {}) => {
    const roomId = normalizeRoomId(payload.roomId || socket.data.roomId);
    const room = rooms[roomId];
    const player = room?.players[socket.id];
    if (!room || !player) return;

    if (Number.isFinite(payload.localX)) player.localX = payload.localX;
    if (Number.isFinite(payload.localZ)) player.localZ = payload.localZ;
    if (Number.isFinite(payload.rotY)) player.rotY = payload.rotY;
    if (payload.state === "ROAMING" || payload.state === "DRIVING") {
      player.state = payload.state;
    }

    socket.to(roomId).emit("player:moved", {
      id: socket.id,
      localX: player.localX,
      localZ: player.localZ,
      rotY: player.rotY,
      state: player.state,
    });
  });

  socket.on("boat:transform", (payload = {}) => {
    const roomId = normalizeRoomId(payload.roomId || socket.data.roomId);
    const room = rooms[roomId];
    if (!room || !room.players[socket.id]) return;

    // Strict server authority: ONLY the current driver may update boatTransform
    if (socket.id !== room.boatState.driverId) return;

    if (Number.isFinite(payload.x)) room.boatTransform.x = payload.x;
    if (Number.isFinite(payload.z)) room.boatTransform.z = payload.z;
    if (Number.isFinite(payload.rotY)) room.boatTransform.rotY = payload.rotY;
    if (Number.isFinite(payload.speed)) room.boatTransform.speed = payload.speed;

    socket.to(roomId).emit("boat:transformed", {
      x: room.boatTransform.x,
      z: room.boatTransform.z,
      rotY: room.boatTransform.rotY,
      speed: room.boatTransform.speed,
    });
  });

  socket.on("chat:send", (payload = {}) => {
    const roomId = normalizeRoomId(payload.roomId || socket.data.roomId);
    const room = rooms[roomId];
    const player = room?.players[socket.id];
    if (!room || !player || typeof payload.text !== "string") return;

    const text = payload.text.trim().slice(0, 160);
    if (!text) return;

    const message = {
      id: randomUUID(),
      senderName: player.name,
      senderId: socket.id,
      senderColor: player.color,
      text,
      timestamp: Date.now(),
    };

    io.to(roomId).emit("chat:message", message);
  });

  socket.on("room:leave", () => {
    removeSocketFromRoom(socket);
  });

  socket.on("disconnect", () => {
    removeSocketFromRoom(socket);
  });
});

server.listen(PORT, () => {
  console.log(`Tiny Tanic server listening on http://localhost:${PORT}`);
});
