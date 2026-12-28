import { FLOOR_Y } from "../config/boatBlueprint";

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
  analog: { x: number; y: number }; // -1..1 from mobile thumb joystick (x: right+, y: forward+)
} = {
  keyboard: { left: false, right: false, forward: false, backward: false },
  touch: { left: false, right: false, forward: false, backward: false },
  analog: { x: 0, y: 0 },
};

/**
 * Non-reactive 60fps boat heading & 360° free-roam physics state.
 */
export const boatPhysics = {
  speed: 0,
  vx: 0,
  vz: 0,
  worldX: 0,
  worldZ: 0,
  yaw: 0,
  angularVel: 0,
  rudderAngle: 0,
  roll: 0,
  pitch: 0,
};

/**
 * Non-reactive 60fps local player state in BOAT-LOCAL coordinates.
 * Supports both Floor 0 (y=0.45) and Floor 1 (y=2.65) via ladder climbing.
 */
export interface PlayerLocalState {
  x: number;
  y: number;
  z: number;
  floorLevel: 0 | 1 | 2;
  yaw: number;
  isMoving: boolean;
  nearHelm: boolean;
  nearLadder: boolean;
}

export const playerState: PlayerLocalState = {
  x: 0,
  y: FLOOR_Y[0],
  z: 1.4,
  floorLevel: 0,
  yaw: 0,
  isMoving: false,
  nearHelm: false,
  nearLadder: false,
};

export function getSteerInput(): number {
  const left = boatInput.keyboard.left || boatInput.touch.left;
  const right = boatInput.keyboard.right || boatInput.touch.right;
  const discrete = (right ? 1 : 0) - (left ? 1 : 0);
  return Math.max(-1, Math.min(1, discrete + boatInput.analog.x));
}

export function getThrottleInput(): number {
  const forward = boatInput.keyboard.forward || boatInput.touch.forward;
  const backward = boatInput.keyboard.backward || boatInput.touch.backward;
  const discrete = (forward ? 1 : 0) - (backward ? 1 : 0);
  return Math.max(-1, Math.min(1, discrete + boatInput.analog.y));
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
  boatInput.analog.x = 0;
  boatInput.analog.y = 0;
}
