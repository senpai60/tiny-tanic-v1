import { LANDMARKS } from "../config/forestConfig";

export interface CarPhysicsState {
  x: number;
  z: number;
  rotY: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
}

export interface RemoteCarState {
  x: number;
  z: number;
  rotY: number;
  speed: number;
  steerAngle: number;
}

export interface HubPlayerLocalState {
  x: number;
  z: number;
  rotY: number;
  isMoving: boolean;
}

/**
 * Non-reactive 60fps state for HUB_FOREST (car physics + on-foot player).
 * Mutated inside useFrame() so driving and walking cause zero React re-renders.
 */
export const carPhysics: CarPhysicsState = {
  x: LANDMARKS.dropZone.carSpawn.x,
  z: LANDMARKS.dropZone.carSpawn.z,
  rotY: LANDMARKS.dropZone.carSpawn.rotY,
  speed: 0,
  steerAngle: 0,
  wheelSpin: 0,
};

export const remoteCarRef: RemoteCarState = {
  x: LANDMARKS.dropZone.carSpawn.x,
  z: LANDMARKS.dropZone.carSpawn.z,
  rotY: LANDMARKS.dropZone.carSpawn.rotY,
  speed: 0,
  steerAngle: 0,
};

export const hubPlayerState: HubPlayerLocalState = {
  x: LANDMARKS.dropZone.playerSpawn.x,
  z: LANDMARKS.dropZone.playerSpawn.z,
  rotY: 0,
  isMoving: false,
};

export function resetHubCarTo(x: number, z: number, rotY: number): void {
  carPhysics.x = x;
  carPhysics.z = z;
  carPhysics.rotY = rotY;
  carPhysics.speed = 0;
  carPhysics.steerAngle = 0;
  remoteCarRef.x = x;
  remoteCarRef.z = z;
  remoteCarRef.rotY = rotY;
  remoteCarRef.speed = 0;
  remoteCarRef.steerAngle = 0;
}
