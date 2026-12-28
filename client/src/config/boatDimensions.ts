/**
 * Single source of truth for boat dimensions and walkable/collision bounds.
 * Changing deck/cabin size here automatically updates meshes AND character limits.
 * Coordinate convention: 1 unit = 1 meter, water = y=0, boat faces -Z, rear = +Z.
 */
export const BOAT_DIMS = {
  waterY: 0,

  // Deck (top surface strictly at y = 0.45)
  deck: {
    width: 3.6,
    length: 6.4,
    height: 0.18,
    centerY: 0.36,
    topY: 0.45,
  },

  // Twin pontoons
  pontoon: {
    xOffset: 1.42,
    y: 0.05,
    radius: 0.34,
    length: 6.6,
    noseLength: 0.62,
  },

  // Cabin (sits on deck top y = 0.45, rear wall open)
  cabin: {
    width: 3.2,
    length: 3.8,
    height: 2.3, // ceiling at world y = 2.75 (comfortably clears 1.5m character)
    wallThickness: 0.1,
    centerZ: -0.9, // world Z: -2.8 (front) to +1.0 (open rear)
    get backZ() {
      return this.centerZ + this.length / 2; // +1.0
    },
    get frontZ() {
      return this.centerZ - this.length / 2; // -2.8
    },
    get innerHalfX() {
      return this.width / 2 - this.wallThickness; // 1.50
    },
    get innerFrontZ() {
      return this.frontZ + this.wallThickness; // -2.70
    },
  },

  // Interior furniture in BOAT-LOCAL world coordinates (for shared props + collision)
  bed: {
    centerX: -0.96, // cabin-local X
    centerZ: -1.45, // boat-local Z (cabin center -0.9 + -0.55)
    width: 1.0,
    length: 2.05,
  },

  counter: {
    centerX: 1.07, // cabin-local X
    centerZ: -1.45, // boat-local Z (cabin center -0.9 + -0.55)
    width: 0.78,
    length: 1.85,
    height: 0.72, // top at world y = 1.17
  },

  // Rear trolling motor / Helm
  helm: {
    motorPos: [0, 0.45, 3.2] as [number, number, number],
    interactRadius: 1.5,
    standPos: { x: 0, z: 2.36 },
  },

  // Character collision radius
  player: {
    radius: 0.24,
    spawnPos: { x: 0, z: 1.35 },
  },
} as const;
