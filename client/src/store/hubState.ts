import rawDefaultMap from "../data/forestMapData.json";
import type { ForestMapData } from "../world/terrainUtils";
import { getTerrainHeight } from "../world/terrainUtils";

const initMap = rawDefaultMap as unknown as ForestMapData;
const initSpawn = initMap.landmarks.spawn;
const initSpawnY = getTerrainHeight(initSpawn.x, initSpawn.z, initMap);

export interface CarPhysicsState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  pitch: number;
  roll: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  interiorCamActive: boolean;
  cockpitApexYaw: number;
  cockpitGlanceYaw: number;
  cockpitHeadLean: number;
}

export interface RemoteCarState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  pitch: number;
  roll: number;
  speed: number;
  steerAngle: number;
}

export interface HubPlayerLocalState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  camYaw: number;
  camPitch: number;
  isMoving: boolean;
}

export const carPhysics: CarPhysicsState = {
  x: initSpawn.x,
  y: initSpawnY,
  z: initSpawn.z,
  rotY: initSpawn.rotY,
  pitch: 0,
  roll: 0,
  speed: 0,
  steerAngle: 0,
  wheelSpin: 0,
  interiorCamActive: false,
  cockpitApexYaw: 0,
  cockpitGlanceYaw: 0,
  cockpitHeadLean: 0,
};

export const remoteCarRef: RemoteCarState = {
  x: initSpawn.x,
  y: initSpawnY,
  z: initSpawn.z,
  rotY: initSpawn.rotY,
  pitch: 0,
  roll: 0,
  speed: 0,
  steerAngle: 0,
};

export const hubPlayerState: HubPlayerLocalState = {
  x: initSpawn.x - 2.6,
  y: initSpawnY,
  z: initSpawn.z + 2.2,
  rotY: initSpawn.rotY,
  camYaw: initSpawn.rotY,
  camPitch: 0.48,
  isMoving: false,
};

export function resetHubPlayerTo(
  x: number,
  z: number,
  rotY: number,
  camYaw = rotY,
  y = hubPlayerState.y
): void {
  hubPlayerState.x = x;
  hubPlayerState.y = y;
  hubPlayerState.z = z;
  hubPlayerState.rotY = rotY;
  hubPlayerState.camYaw = camYaw;
  hubPlayerState.isMoving = false;
}

export function resetHubCarTo(
  x: number,
  z: number,
  rotY: number,
  y = carPhysics.y
): void {
  carPhysics.x = x;
  carPhysics.y = y;
  carPhysics.z = z;
  carPhysics.rotY = rotY;
  carPhysics.pitch = 0;
  carPhysics.roll = 0;
  carPhysics.speed = 0;
  carPhysics.steerAngle = 0;
  remoteCarRef.x = x;
  remoteCarRef.y = y;
  remoteCarRef.z = z;
  remoteCarRef.rotY = rotY;
  remoteCarRef.pitch = 0;
  remoteCarRef.roll = 0;
  remoteCarRef.speed = 0;
  remoteCarRef.steerAngle = 0;
}
