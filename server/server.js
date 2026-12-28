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

const DEFAULT_BOAT_BLUEPRINT = {
  name: "Tiny Tanic",
  woodColor: "#a0522d",
  tiles: {
    "0,0,0": { floor: true },
    "1,0,0": { floor: true },
    "2,0,0": { floor: true },
    "0,0,1": { floor: true },
    "1,0,1": { floor: true },
    "2,0,1": { floor: true },
    "0,0,2": { floor: true },
    "1,0,2": { floor: true },
    "2,0,2": { floor: true },
    "0,0,3": { floor: true },
    "1,0,3": { floor: true },
    "2,0,3": { floor: true },
    "0,0,4": { floor: true },
    "1,0,4": { floor: true },
    "2,0,4": { floor: true },
  },
  windows: [],
};

const DEFAULT_BOAT_STATE = {
  driverId: null,
  gamePhase: "HUB_FOREST",
  selectedRoute: "pine_canyon",
  boatReadyAtDock: false,
  tripPrep: {
    coffeePickedUp: false,
    groceriesBought: false,
    overlookVisited: false,
    boatPlanned: false,
    readyToLaunch: false,
  },
  inventory: [],
  collectedDropIds: [],
  isAnchored: false,
  isRaining: false,
  lanternsActive: false,
  cookingStartedAt: null,
  chickenReady: false,
  radio: { isPlaying: false, trackIndex: 0 },
  woodColor: "#a0522d",
  boatName: "Tiny Tanic",
  timeOfDay: "day",
  isCooking: false,
  lightOn: true,
  currentChunkIndex: 0,
  boatBlueprint: DEFAULT_BOAT_BLUEPRINT,
};

const VALID_TIME_OF_DAY = new Set(["day", "sunset", "night"]);
const VALID_GAME_PHASES = new Set(["HUB_FOREST", "BOAT_BUILDER", "RIVER_VOYAGE"]);
const VALID_ROUTES = new Set(["pine_canyon", "moonlight_falls"]);
const VALID_ITEMS = new Set(["raw_chicken", "spices", "camp_gear"]);
const VALID_PLAYER_STATES = new Set([
  "ROAMING",
  "DRIVING",
  "CHILLING",
  "CAR_DRIVER",
  "CAR_PASSENGER",
]);
const VALID_PROPS = new Set([
  "none",
  "helm",
  "bed",
  "stove",
  "ladder",
  "stairs",
  "lantern",
  "fairy_lights",
  "campfire_chair",
]);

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

function cloneDefaultBoatState() {
  return {
    ...DEFAULT_BOAT_STATE,
    tripPrep: { ...DEFAULT_BOAT_STATE.tripPrep },
    inventory: [],
    collectedDropIds: [],
    radio: { isPlaying: false, trackIndex: 0 },
    boatBlueprint: {
      ...DEFAULT_BOAT_BLUEPRINT,
      tiles: Object.fromEntries(
        Object.entries(DEFAULT_BOAT_BLUEPRINT.tiles).map(([k, v]) => [k, { ...v }])
      ),
      windows: [],
    },
  };
}

function getOrCreateRoom(roomId) {
  if (!rooms[roomId]) {
    rooms[roomId] = {
      players: {},
      boatState: cloneDefaultBoatState(),
      boatTransform: { x: 0, z: 0, rotY: 0, speed: 0 },
      carState: { driverId: null, passengerId: null },
      carTransform: { x: -416, y: 5, z: 100, rotY: -1.57, pitch: 0, roll: 0, speed: 0, steerAngle: 0 },
    };
  }
  return rooms[roomId];
}

function sanitizeWall(raw) {
  if (raw === "solid" || raw === "window") return "solid";
  if (raw && typeof raw === "object" && (raw.type === "solid" || raw.type === "window")) {
    return {
      type: "solid",
      widthScale: Math.max(0.35, Math.min(1, Number(raw.widthScale) || 1)),
      heightScale: Math.max(0.3, Math.min(1, Number(raw.heightScale) || 1)),
    };
  }
  return null;
}

function sanitizeWindows(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const w of rawList.slice(0, 40)) {
    if (!w || typeof w !== "object") continue;
    if (w.axis !== "x" && w.axis !== "z") continue;
    if (w.shape !== "rect" && w.shape !== "circle") continue;
    const floor = Number(w.floor);
    if (floor !== 0 && floor !== 1 && floor !== 2) continue;
    if (
      !Number.isFinite(w.lineCoord) ||
      !Number.isFinite(w.offset) ||
      !Number.isFinite(w.centerY) ||
      !Number.isFinite(w.width) ||
      !Number.isFinite(w.height)
    ) {
      continue;
    }
    out.push({
      id: typeof w.id === "string" ? w.id.slice(0, 40) : `w-${out.length}`,
      floor,
      axis: w.axis,
      lineCoord: w.lineCoord,
      offset: w.offset,
      centerY: Math.max(0.3, Math.min(1.9, w.centerY)),
      width: Math.max(0.4, Math.min(6.5, w.width)),
      height: Math.max(0.3, Math.min(1.85, w.height)),
      shape: w.shape,
    });
  }
  return out;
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
  if (typeof rawPatch.gamePhase === "string" && VALID_GAME_PHASES.has(rawPatch.gamePhase)) {
    clean.gamePhase = rawPatch.gamePhase;
  }
  if (typeof rawPatch.selectedRoute === "string" && VALID_ROUTES.has(rawPatch.selectedRoute)) {
    clean.selectedRoute = rawPatch.selectedRoute;
    // Automatically align default lighting vibe when picking route
    clean.timeOfDay = rawPatch.selectedRoute === "moonlight_falls" ? "night" : "sunset";
  }
  if (typeof rawPatch.boatReadyAtDock === "boolean") {
    clean.boatReadyAtDock = rawPatch.boatReadyAtDock;
  }
  if (rawPatch.tripPrep && typeof rawPatch.tripPrep === "object") {
    const prev = room.boatState.tripPrep || DEFAULT_BOAT_STATE.tripPrep;
    clean.tripPrep = {
      coffeePickedUp: Boolean(rawPatch.tripPrep.coffeePickedUp ?? prev.coffeePickedUp),
      groceriesBought: Boolean(rawPatch.tripPrep.groceriesBought ?? prev.groceriesBought),
      overlookVisited: Boolean(rawPatch.tripPrep.overlookVisited ?? prev.overlookVisited),
      boatPlanned: Boolean(rawPatch.tripPrep.boatPlanned ?? prev.boatPlanned),
      readyToLaunch: Boolean(rawPatch.tripPrep.readyToLaunch ?? prev.readyToLaunch),
    };
  }
  if (Array.isArray(rawPatch.inventory)) {
    const uniq = new Set(
      rawPatch.inventory.filter((x) => typeof x === "string" && VALID_ITEMS.has(x))
    );
    clean.inventory = Array.from(uniq);
  }
  if (Array.isArray(rawPatch.collectedDropIds)) {
    const uniq = new Set(
      rawPatch.collectedDropIds
        .filter((x) => typeof x === "string")
        .map((x) => x.slice(0, 40))
    );
    clean.collectedDropIds = Array.from(uniq).slice(0, 30);
  }
  if (typeof rawPatch.isAnchored === "boolean") {
    clean.isAnchored = rawPatch.isAnchored;
  }
  if (typeof rawPatch.isRaining === "boolean") {
    clean.isRaining = rawPatch.isRaining;
  }
  if (typeof rawPatch.lanternsActive === "boolean") {
    clean.lanternsActive = rawPatch.lanternsActive;
  }
  if (rawPatch.cookingStartedAt === null || Number.isFinite(rawPatch.cookingStartedAt)) {
    clean.cookingStartedAt = rawPatch.cookingStartedAt;
  }
  if (typeof rawPatch.chickenReady === "boolean") {
    clean.chickenReady = rawPatch.chickenReady;
  }
  if (rawPatch.radio && typeof rawPatch.radio === "object") {
    const idx = Number(rawPatch.radio.trackIndex);
    clean.radio = {
      isPlaying: Boolean(rawPatch.radio.isPlaying),
      trackIndex: Number.isInteger(idx) && idx >= 0 && idx < 16 ? idx : 0,
    };
  }
  if (rawPatch.boatBlueprint && typeof rawPatch.boatBlueprint === "object") {
    const rawBp = rawPatch.boatBlueprint;
    const tiles = {};
    if (rawBp.tiles && typeof rawBp.tiles === "object") {
      const entries = Object.entries(rawBp.tiles).slice(0, 180);
      for (const [key, t] of entries) {
        if (!/^-?\d+,[0-2],-?\d+$/.test(key) || !t || typeof t !== "object") continue;
        const [gx, , gz] = key.split(",").map(Number);
        if (gx < -3 || gx > 5 || gz < -2 || gz > 6) continue;
        const safeTile = { floor: Boolean(t.floor) };
        for (const edge of ["wallN", "wallS", "wallE", "wallW"]) {
          const w = sanitizeWall(t[edge]);
          if (w) safeTile[edge] = w;
        }
        if (t.roof === "flat") safeTile.roof = "flat";
        else if (t.roof === "curved" || t.roof === true) safeTile.roof = "curved";
        if (VALID_PROPS.has(t.prop) && t.prop !== "none") safeTile.prop = t.prop;
        tiles[key] = safeTile;
      }
    }
    const name =
      typeof rawBp.name === "string" && rawBp.name.trim()
        ? rawBp.name.trim().slice(0, 24)
        : "Tiny Tanic";
    const woodColor =
      typeof rawBp.woodColor === "string" && /^#[0-9a-fA-F]{6}$/.test(rawBp.woodColor)
        ? rawBp.woodColor
        : "#a0522d";
    const windows = sanitizeWindows(rawBp.windows);
    clean.boatBlueprint = { name, woodColor, tiles, windows };
    clean.boatName = name;
    clean.woodColor = woodColor;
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

const rawClientUrl = process.env.CLIENT_URL;
const socketCorsOrigin = rawClientUrl
  ? rawClientUrl.split(",").map((s) => s.trim()).filter(Boolean)
  : "*";

const app = createApp(rooms);
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: socketCorsOrigin,
    credentials: socketCorsOrigin !== "*",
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

  let carChanged = false;
  if (room.carState?.driverId === socket.id) {
    room.carState.driverId = null;
    carChanged = true;
  }
  if (room.carState?.passengerId === socket.id) {
    room.carState.passengerId = null;
    carChanged = true;
  }
  if (carChanged) {
    io.to(prevRoomId).emit("car:state", room.carState);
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
      localY: 0.45,
      localZ: 1.4,
      floorLevel: 0,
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

    const prevPhase = room.boatState.gamePhase;
    const clean = sanitizePatch(room, socket.id, payload.patch);
    if (!clean) return;

    Object.assign(room.boatState, clean);
    io.to(roomId).emit("state:patched", { boatState: room.boatState });

    // On any phase transition, always release both car seats so no player stays stuck seated
    const phaseChanged = clean.gamePhase && clean.gamePhase !== prevPhase;
    if (phaseChanged) {
      let carCleared = false;
      if (room.carState.driverId !== null || room.carState.passengerId !== null) {
        room.carState.driverId = null;
        room.carState.passengerId = null;
        carCleared = true;
      }
      for (const p of Object.values(room.players)) {
        if (p.state === "CAR_DRIVER" || p.state === "CAR_PASSENGER") {
          p.state = "ROAMING";
        }
      }
      if (carCleared) {
        io.to(roomId).emit("car:state", room.carState);
      }

      // Returning from BOAT_BUILDER -> HUB_FOREST with boat delivered:
      // Synchronize BOTH players AND the car cleanly outside the Boat Yard
      if (
        prevPhase === "BOAT_BUILDER" &&
        clean.gamePhase === "HUB_FOREST" &&
        room.boatState.boatReadyAtDock
      ) {
        room.carTransform = {
          x: 505,
          y: 2,
          z: -215,
          rotY: -1.57,
          pitch: 0,
          roll: 0,
          speed: 0,
          steerAngle: 0,
        };
        const playerIds = Object.keys(room.players);
        const spawns = {};
        playerIds.forEach((id, idx) => {
          const zOffset = idx * 1.8;
          spawns[id] = {
            x: 498,
            z: -210 + zOffset,
            rotY: -1.57,
            camYaw: -1.57,
          };
          room.players[id].localX = spawns[id].x;
          room.players[id].localY = 0;
          room.players[id].localZ = spawns[id].z;
          room.players[id].rotY = spawns[id].rotY;
          room.players[id].state = "ROAMING";
        });
        io.to(roomId).emit("car:transformed", room.carTransform);
        io.to(roomId).emit("hub:spawn", {
          carTransform: room.carTransform,
          spawns,
        });
      }
    }
  });

  socket.on("player:move", (payload = {}) => {
    const roomId = normalizeRoomId(payload.roomId || socket.data.roomId);
    const room = rooms[roomId];
    const player = room?.players[socket.id];
    if (!room || !player) return;

    if (Number.isFinite(payload.localX)) player.localX = payload.localX;
    if (Number.isFinite(payload.localY)) player.localY = payload.localY;
    if (Number.isFinite(payload.localZ)) player.localZ = payload.localZ;
    if (payload.floorLevel === 0 || payload.floorLevel === 1 || payload.floorLevel === 2) {
      player.floorLevel = payload.floorLevel;
    }
    if (Number.isFinite(payload.rotY)) player.rotY = payload.rotY;
    if (VALID_PLAYER_STATES.has(payload.state)) {
      player.state = payload.state;
    }

    socket.to(roomId).emit("player:moved", {
      id: socket.id,
      localX: player.localX,
      localY: player.localY,
      localZ: player.localZ,
      floorLevel: player.floorLevel,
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

  // 2-seater hub car seat locking & 20Hz authoritative transform relay
  socket.on("car:enter", (payload = {}, ack) => {
    const roomId = normalizeRoomId(payload.roomId || socket.data.roomId);
    const room = rooms[roomId];
    if (!room || !room.players[socket.id]) return;

    const requested = payload.seat;
    let assigned = null;

    if (requested === "driver" && room.carState.driverId === null) {
      room.carState.driverId = socket.id;
      if (room.carState.passengerId === socket.id) room.carState.passengerId = null;
      assigned = "CAR_DRIVER";
    } else if (requested === "passenger" && room.carState.passengerId === null) {
      room.carState.passengerId = socket.id;
      if (room.carState.driverId === socket.id) room.carState.driverId = null;
      assigned = "CAR_PASSENGER";
    } else if (room.carState.driverId === null) {
      room.carState.driverId = socket.id;
      assigned = "CAR_DRIVER";
    } else if (room.carState.passengerId === null) {
      room.carState.passengerId = socket.id;
      assigned = "CAR_PASSENGER";
    }

    if (assigned) {
      room.players[socket.id].state = assigned;
      io.to(roomId).emit("car:state", room.carState);
      if (typeof ack === "function") ack({ ok: true, seat: assigned, carState: room.carState });
    } else if (typeof ack === "function") {
      ack({ ok: false, error: "Car is full." });
    }
  });

  socket.on("car:exit", (payload = {}) => {
    const roomId = normalizeRoomId(payload.roomId || socket.data.roomId);
    const room = rooms[roomId];
    if (!room || !room.players[socket.id]) return;

    let changed = false;
    if (room.carState.driverId === socket.id) {
      room.carState.driverId = null;
      changed = true;
    }
    if (room.carState.passengerId === socket.id) {
      room.carState.passengerId = null;
      changed = true;
    }
    room.players[socket.id].state = "ROAMING";
    if (changed) {
      io.to(roomId).emit("car:state", room.carState);
    }
  });

  socket.on("car:transform", (payload = {}) => {
    const roomId = normalizeRoomId(payload.roomId || socket.data.roomId);
    const room = rooms[roomId];
    if (!room || !room.players[socket.id]) return;
    if (socket.id !== room.carState.driverId) return;

    if (Number.isFinite(payload.x)) room.carTransform.x = payload.x;
    if (Number.isFinite(payload.y)) room.carTransform.y = payload.y;
    if (Number.isFinite(payload.z)) room.carTransform.z = payload.z;
    if (Number.isFinite(payload.rotY)) room.carTransform.rotY = payload.rotY;
    if (Number.isFinite(payload.pitch)) room.carTransform.pitch = payload.pitch;
    if (Number.isFinite(payload.roll)) room.carTransform.roll = payload.roll;
    if (Number.isFinite(payload.speed)) room.carTransform.speed = payload.speed;
    if (Number.isFinite(payload.steerAngle)) room.carTransform.steerAngle = payload.steerAngle;

    socket.to(roomId).emit("car:transformed", {
      x: room.carTransform.x,
      y: room.carTransform.y,
      z: room.carTransform.z,
      rotY: room.carTransform.rotY,
      pitch: room.carTransform.pitch,
      roll: room.carTransform.roll,
      speed: room.carTransform.speed,
      steerAngle: room.carTransform.steerAngle,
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
