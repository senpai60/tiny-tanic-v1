import { audioManager } from "../audio/AudioManager";
import { getSafeFloorSpawn } from "../config/boatBlueprint";
import {
  emitStatePatch,
  requestCarEnter,
  requestCarExit,
} from "../network/socketClient";
import { boatPhysics, playerState, resetBoatInput } from "./boatInput";
import { carPhysics, hubPlayerState } from "./hubState";
import { remoteBoatRef } from "./multiplayerState";
import { useBoatStore } from "./useBoatStore";
import { useForestMapStore } from "./useForestMapStore";
import { resolveObstaclePush } from "../world/obstacleColliders";
import { getSurfaceHeight } from "../world/terrainUtils";

let launchConfirmedOnce = false;

function showHubToast(msg: string, ms = 3600): void {
  useBoatStore.getState().setField("hubToast", msg);
  window.setTimeout(() => {
    if (useBoatStore.getState().hubToast === msg) {
      useBoatStore.getState().setField("hubToast", null);
    }
  }, ms);
}

export function executeHubInteract(): void {
  const store = useBoatStore.getState();
  const prompt = store.hubPrompt;
  if (!prompt) return;

  resetBoatInput();

  if (prompt === "ENTER_CAR_DRIVER") {
    requestCarEnter("driver");
  } else if (prompt === "ENTER_CAR_PASSENGER") {
    requestCarEnter("passenger");
  } else if (prompt === "EXIT_CAR") {
    const mapData = useForestMapStore.getState().mapData;
    const sideOffset = store.hubMode === "CAR_DRIVER" ? -2.2 : 2.2;
    let exitX = carPhysics.x + Math.cos(carPhysics.rotY) * sideOffset;
    let exitZ = carPhysics.z - Math.sin(carPhysics.rotY) * sideOffset;
    // Push cleanly outside any town trunk or JP wall so player never exits trapped inside geometry
    const exitCol = { x: exitX, z: exitZ, hit: false, nx: 0, nz: 0 };
    resolveObstaclePush(exitX, exitZ, 0.58, exitCol);
    if (exitCol.hit) {
      // Fallback to opposite door if preferred side was blocked
      const altX = carPhysics.x - Math.cos(carPhysics.rotY) * sideOffset;
      const altZ = carPhysics.z + Math.sin(carPhysics.rotY) * sideOffset;
      const altCol = { x: altX, z: altZ, hit: false, nx: 0, nz: 0 };
      resolveObstaclePush(altX, altZ, 0.58, altCol);
      if (!altCol.hit) {
        exitX = altX;
        exitZ = altZ;
      } else {
        exitX = exitCol.x;
        exitZ = exitCol.z;
      }
    }
    hubPlayerState.x = exitX;
    hubPlayerState.z = exitZ;
    // Use getSurfaceHeight so exiting on a wooden bridge or road ribbon stays flush on walkable ground!
    hubPlayerState.y = getSurfaceHeight(exitX, exitZ, mapData);
    hubPlayerState.rotY = carPhysics.rotY;
    hubPlayerState.camYaw = carPhysics.rotY;
    requestCarExit();
  } else if (prompt === "ORDER_COFFEE") {
    audioManager.playCoffeeSfx();
    const nextPrep = { ...store.tripPrep, coffeePickedUp: true };
    store.setField("tripPrep", nextPrep);
    if (store.gpsTargetId === "coffee") {
      store.setField("gpsTargetId", nextPrep.groceriesBought ? "boatYard" : "grocery");
    }
    emitStatePatch({ tripPrep: nextPrep });
    showHubToast("Grabbed 2 hot lattes for the road!");
  } else if (prompt === "BUY_GROCERIES") {
    audioManager.playRegisterSfx();
    const nextPrep = { ...store.tripPrep, groceriesBought: true };
    store.setField("tripPrep", nextPrep);
    const nextInv = Array.from(new Set([...store.inventory, "raw_chicken", "spices"])) as typeof store.inventory;
    store.setField("inventory", nextInv);
    if (store.gpsTargetId === "grocery") {
      store.setField("gpsTargetId", "boatYard");
    }
    emitStatePatch({ tripPrep: nextPrep, inventory: nextInv });
    showHubToast("Loaded snacks, chicken & spices into the Jeep!");
  } else if (prompt === "DISCOVER_OVERLOOK") {
    audioManager.playDiscoverySfx();
    const nextPrep = { ...store.tripPrep, overlookVisited: true };
    store.setField("tripPrep", nextPrep);
    if (store.gpsTargetId === "overlook") {
      store.setField("gpsTargetId", store.boatReadyAtDock ? "riverDock" : "boatYard");
    }
    emitStatePatch({ tripPrep: nextPrep });
    showHubToast("Sunset Point discovered — great Photo Mode spot!", 4200);
  } else if (prompt === "OPEN_BUILDER") {
    const nextPrep = { ...store.tripPrep, boatPlanned: true };
    store.setField("tripPrep", nextPrep);
    store.setField("gamePhase", "BOAT_BUILDER");
    emitStatePatch({ gamePhase: "BOAT_BUILDER", tripPrep: nextPrep });
  } else if (prompt === "BOARD_BOAT") {
    const missingItems = !store.tripPrep.coffeePickedUp || !store.tripPrep.groceriesBought;
    if (missingItems && !launchConfirmedOnce) {
      launchConfirmedOnce = true;
      showHubToast(
        "Launch anyway? Press [F] again — or stop by Pinehaven for coffee & groceries!",
        4800
      );
      window.setTimeout(() => {
        launchConfirmedOnce = false;
      }, 6500);
      return;
    }
    launchConfirmedOnce = false;
    const nextPrep = { ...store.tripPrep, readyToLaunch: true };
    store.setField("tripPrep", nextPrep);

    boatPhysics.worldX = 0;
    boatPhysics.worldZ = 0;
    boatPhysics.yaw = 0;
    boatPhysics.speed = 0;
    remoteBoatRef.x = 0;
    remoteBoatRef.z = 0;
    remoteBoatRef.rotY = 0;
    remoteBoatRef.speed = 0;

    const spawn = getSafeFloorSpawn(store.boatBlueprint, 0);
    playerState.x = spawn.x;
    playerState.z = spawn.z;
    playerState.floorLevel = 0;
    playerState.y = 0.45;
    playerState.yaw = 0;

    const timeOfDay =
      store.selectedRoute === "moonlight_falls" ? "night" : "sunset";
    store.setField("timeOfDay", timeOfDay);
    store.setField("currentChunkIndex", 0);
    store.setField("isAnchored", false);
    store.setPlayerMode("ROAMING");
    store.setField("gamePhase", "RIVER_VOYAGE");
    emitStatePatch({
      gamePhase: "RIVER_VOYAGE",
      driverId: null,
      currentChunkIndex: 0,
      timeOfDay,
      isAnchored: false,
      tripPrep: nextPrep,
    });
  }
}
