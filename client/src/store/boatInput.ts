import { BOAT_DIMS } from "../config/boatDimensions";

export interface InputAxes {
  left: boolean;
  right: boolean;
  forward: boolean;
  backward: boolean;
}

/**
 * Non-reactive 60fps input state for keyboard + mobile touch controls.
 * Mutate directly from event handlers and read inside useFrame()
 * to avoid triggering React re-renders every frame.
 */
export const boatInput: {
  keyboard: InputAxes;
  touch: InputAxes;
} = {
  keyboard: { left: false, right: false, forward: false, backward: false },
  touch: { left: false, right: false, forward: false, backward: false },
};

/**
 * Non-reactive 60fps boat heading & 360° free-roam physics state.
 * The boat stays anchored at world (0, 0, 0) while rotating freely around Y.
 * World scenery and water ripples scroll oppositely by (vx, vz).
 */
export const boatPhysics = {
  speed: 0, // forward speed (m/s), strictly >= 0 (brake stops cleanly at 0)
  vx: 0, // world X velocity = -sin(yaw) * speed
  vz: 0, // world Z velocity = -cos(yaw) * speed
  worldX: 0, // accumulated free-roam X coordinate (for minimap / multiplayer sync)
  worldZ: 0, // accumulated free-roam Z coordinate
  yaw: 0, // unclamped 360° heading angle around Y-axis (rad; +yaw turns left)
  angularVel: 0, // yaw angular velocity (rad/s) for water-like inertia
  rudderAngle: 0, // rear trolling motor pivot angle (rad)
  roll: 0, // subtle banking lean around Z-axis (rad)
  pitch: 0, // subtle bow lift around X-axis (rad)
};

/**
 * Non-reactive 60fps local player state in BOAT-LOCAL coordinates.
 * Keeping the character as a child of <Boat/> means y = deck top is always flat.
 */
export interface PlayerLocalState {
  x: number;
  z: number;
  yaw: number;
  isMoving: boolean;
  nearHelm: boolean;
}

export const playerState: PlayerLocalState = {
  x: BOAT_DIMS.player.spawnPos.x,
  z: BOAT_DIMS.player.spawnPos.z,
  yaw: 0, // faces -Z (into cabin) by default
  isMoving: false,
  nearHelm: false,
};

export function getSteerInput(): number {
  const left = boatInput.keyboard.left || boatInput.touch.left;
  const right = boatInput.keyboard.right || boatInput.touch.right;
  return (right ? 1 : 0) - (left ? 1 : 0);
}

export function getThrottleInput(): number {
  const forward = boatInput.keyboard.forward || boatInput.touch.forward;
  const backward = boatInput.keyboard.backward || boatInput.touch.backward;
  return (forward ? 1 : 0) - (backward ? 1 : 0);
}

export function resetBoatInput(): void {
  boatInput.keyboard.left = false;
  boatInput.keyboard.right = false;
  boatInput.keyboard.forward = false;
  boatInput.keyboard.backward = false;
  boatInput.touch.left = false;
  boatInput.touch.right = false;
  boatInput.touch.forward = false;
  boatInput.touch.backward = false;
}
