import { getSafeFloorSpawn } from "../config/boatBlueprint";
import {
  emitStatePatch,
  requestCarEnter,
  requestCarExit,
} from "../network/socketClient";
import { boatPhysics, playerState, resetBoatInput } from "./boatInput";
import { carPhysics, hubPlayerState } from "./hubState";
import { useForestMapStore } from "./useForestMapStore";
import { getTerrainHeight } from "../world/terrainUtils";
import { remoteBoatRef } from "./multiplayerState";
import { useBoatStore } from "./useBoatStore";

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
    const sideOffset = store.hubMode === "CAR_DRIVER" ? -2.2 : 2.2;
    const exitX = carPhysics.x + Math.cos(carPhysics.rotY) * sideOffset;
    const exitZ = carPhysics.z - Math.sin(carPhysics.rotY) * sideOffset;
    hubPlayerState.x = exitX;
    hubPlayerState.z = exitZ;
    hubPlayerState.y = getTerrainHeight(
      exitX,
      exitZ,
      useForestMapStore.getState().mapData
    );
    hubPlayerState.rotY = carPhysics.rotY;
    hubPlayerState.camYaw = carPhysics.rotY;
    requestCarExit();
  } else if (prompt === "OPEN_BUILDER") {
    store.setField("gamePhase", "BOAT_BUILDER");
    emitStatePatch({ gamePhase: "BOAT_BUILDER" });
  } else if (prompt === "BOARD_BOAT") {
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
    });
  }
}
