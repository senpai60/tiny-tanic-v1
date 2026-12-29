import * as THREE from "three";
import { getTerrainHeight, sampleRoadSpline } from "../world/terrainUtils";
import type { ForestMapData, RoadDef } from "../world/terrainUtils";

// Realistic sparse open-world density (Forza Horizon / Japanese countryside feel!)
// Plenty of breathing room to cruise & overtake cleanly — ZERO bumper-to-bumper parades!
export const TRAFFIC_POOL_HIGH = 10;
export const TRAFFIC_POOL_LITE = 6;

const MAX_CARS_PER_ROAD = 2;    // Never pile a traffic jam onto one street!
const SPAWN_MIN_DIST_M = 58;    // Always spawn comfortably ahead / far away (no pop-in!)
const SPAWN_MAX_DIST_M = 148;
const DESPAWN_DIST_M = 175;
const MIN_SPAWN_SEP_M = 46;     // Wide open overtaking gaps between same-lane cars!
const HARD_MIN_GAP_M = 12.0;    // Hard emergency stop gap behind another car
const FOLLOW_DIST_M = 28.0;
const YIELD_DIST_M = 12.5;      // Brake cleanly if player stands directly in lane

export interface TrafficSlot {
  active: boolean;
  roadIdx: number;
  /** 0 = forward along road (+1), 1 = reverse along road (-1) */
  laneIndex: 0 | 1;
  s: number;
  speed: number;
  desiredSpeed: number;
  variant: 0 | 1;
  brakeFactor: number;
}

export interface DynamicTrafficObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface TrafficMeshVariant {
  meshes: Array<THREE.InstancedMesh | null>;
  headMats?: THREE.MeshStandardMaterial[];
  tailMats?: THREE.MeshStandardMaterial[];
}

interface CorridorSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  dist: number;
}

interface RoadConnection {
  toRoadIdx: number;
  enterAtStart: boolean; // true -> start at s = 0 going +1, false -> start at s = totalLength going -1
}

interface RoadCorridor {
  id: string;
  isTown: boolean;
  samples: CorridorSample[];
  totalLength: number;
  halfWidth: number;
  /** Connected roads reachable from end (s = totalLength) */
  endExits: RoadConnection[];
  /** Connected roads reachable from start (s = 0) */
  startExits: RoadConnection[];
}

const ELIGIBLE_ROAD_IDS = [
  "main-highway",
  "south-highway",
  "coastal-road",
  "town-u0",
  "town-u1",
  "town-u2",
  "town-v0",
  "town-v1",
  "town-v2",
  "north-connector",
  "umihama-ridge-drive",
  "umihama-slope",
];

// Reusable scratch objects (zero GC allocations per frame!)
const _camPos = new THREE.Vector3();
const _projScreen = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _probePt = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _sample = { x: 0, y: 0, z: 0, tx: 0, tz: 0, nx: 0, nz: 0 };
const _sampleAhead = { x: 0, y: 0, z: 0, tx: 0, tz: 0, nx: 0, nz: 0 };

function hashRand(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Sparse Open-World Road-Graph AI Traffic Engine (Forza Horizon / Japanese countryside style).
 * - Cars traverse the entire connected road graph, turning cleanly at intersections.
 * - Max 2 cars per road segment with 46m+ overtaking gaps -> wide, enjoyable driving!
 * - Zero raycasts, zero React state, zero GC allocations in useFrame.
 */
export class TrafficEngine {
  private mapData: ForestMapData | null = null;
  private corridors: RoadCorridor[] = [];
  private slots: TrafficSlot[] = [];
  private variants: TrafficMeshVariant[] = [];
  private activePoolSize = TRAFFIC_POOL_HIGH;
  private rngCursor = 3.14;
  private spawnCounter = 0;
  private variantCounts: number[] = [];
  private laneIndicesBuf: number[] = [];

  constructor() {
    this.slots = Array.from({ length: TRAFFIC_POOL_HIGH }, () => ({
      active: false,
      roadIdx: 0,
      laneIndex: 0,
      s: 0,
      speed: 0,
      desiredSpeed: 10,
      variant: 0,
      brakeFactor: 0,
    }));
  }

  private rand(): number {
    this.rngCursor += 1.73;
    return hashRand(this.rngCursor);
  }

  public setMapData(mapData: ForestMapData): void {
    this.mapData = mapData;
    const built: RoadCorridor[] = [];
    for (const id of ELIGIBLE_ROAD_IDS) {
      const road: RoadDef | undefined = mapData.roads.find((r) => r.id === id);
      if (!road || road.points.length < 2) continue;
      const raw = sampleRoadSpline(road, 4.0);
      if (raw.length < 4) continue;

      let acc = 0;
      const samples: CorridorSample[] = [];
      for (let i = 0; i < raw.length; i++) {
        const p = raw[i];
        if (i > 0) acc += Math.hypot(p.x - raw[i - 1].x, p.z - raw[i - 1].z);
        const len = Math.hypot(p.tx, p.tz) || 1;
        samples.push({
          x: p.x,
          y: Math.max(p.y, getTerrainHeight(p.x, p.z, mapData)) + 0.04,
          z: p.z,
          tx: p.tx / len,
          tz: p.tz / len,
          dist: acc,
        });
      }
      if (acc > 35) {
        built.push({
          id,
          isTown: id.startsWith("town-"),
          samples,
          totalLength: acc,
          halfWidth: road.width * 0.5,
          startExits: [],
          endExits: [],
        });
      }
    }

    // Build road-endpoint intersection graph so cars smoothly turn onto connected streets!
    const SNAP_R = 18.0;
    for (let i = 0; i < built.length; i++) {
      const a = built[i];
      const aStart = a.samples[0];
      const aEnd = a.samples[a.samples.length - 1];
      for (let j = 0; j < built.length; j++) {
        if (i === j) continue;
        const b = built[j];
        const bStart = b.samples[0];
        const bEnd = b.samples[b.samples.length - 1];

        if (Math.hypot(aEnd.x - bStart.x, aEnd.z - bStart.z) < SNAP_R) {
          a.endExits.push({ toRoadIdx: j, enterAtStart: true });
        }
        if (Math.hypot(aEnd.x - bEnd.x, aEnd.z - bEnd.z) < SNAP_R) {
          a.endExits.push({ toRoadIdx: j, enterAtStart: false });
        }
        if (Math.hypot(aStart.x - bStart.x, aStart.z - bStart.z) < SNAP_R) {
          a.startExits.push({ toRoadIdx: j, enterAtStart: true });
        }
        if (Math.hypot(aStart.x - bEnd.x, aStart.z - bEnd.z) < SNAP_R) {
          a.startExits.push({ toRoadIdx: j, enterAtStart: false });
        }
      }
    }

    this.corridors = built;
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].active = false;
    }
  }

  public setTrafficMeshes(variants: TrafficMeshVariant[]): void {
    this.variants = variants;
    this.variantCounts = new Array(variants.length).fill(0);
  }

  private sampleCorridor(corridor: RoadCorridor, sIn: number, out: typeof _sample): void {
    const s = Math.max(0, Math.min(corridor.totalLength, sIn));
    const arr = corridor.samples;
    let lo = 0;
    let hi = arr.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].dist <= s) lo = mid;
      else hi = mid;
    }
    const a = arr[lo];
    const b = arr[hi];
    const span = Math.max(1e-4, b.dist - a.dist);
    const t = (s - a.dist) / span;
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;

    const tx = a.tx + (b.tx - a.tx) * t;
    const tz = a.tz + (b.tz - a.tz) * t;
    const tLen = Math.hypot(tx, tz) || 1;
    out.tx = tx / tLen;
    out.tz = tz / tLen;
    out.nx = -out.tz;
    out.nz = out.tx;
  }

  private getLaneOffset(corridor: RoadCorridor, dirSign: 1 | -1): number {
    // Slightly toward outer shoulder edge of left-hand lane -> leaves wide overtaking corridor!
    const laneMag = Math.max(2.35, Math.min(3.45, corridor.halfWidth * 0.56));
    return -dirSign * laneMag;
  }

  private countCarsOnRoad(roadIdx: number): number {
    let n = 0;
    for (let i = 0; i < this.activePoolSize; i++) {
      if (this.slots[i].active && this.slots[i].roadIdx === roadIdx) n++;
    }
    return n;
  }

  /**
   * Attempts to spawn a car organically on an under-populated nearby road segment
   * strictly 58m..148m away from the player with wide 46m+ spacing!
   */
  private trySpawnSlot(
    slot: TrafficSlot,
    anchorX: number,
    anchorZ: number,
    obstacles: DynamicTrafficObstacle[]
  ): void {
    const numRoads = this.corridors.length;
    if (numRoads === 0) return;

    const minR2 = SPAWN_MIN_DIST_M * SPAWN_MIN_DIST_M;
    const maxR2 = SPAWN_MAX_DIST_M * SPAWN_MAX_DIST_M;

    // Try up to 14 random candidate road points to find an uncluttered natural spot
    for (let attempt = 0; attempt < 14; attempt++) {
      const roadIdx = Math.floor(this.rand() * numRoads);
      if (this.countCarsOnRoad(roadIdx) >= MAX_CARS_PER_ROAD) continue;

      const corridor = this.corridors[roadIdx];
      const s = 12 + this.rand() * Math.max(10, corridor.totalLength - 24);
      const lane: 0 | 1 = this.rand() < 0.5 ? 0 : 1;
      const dirSign: 1 | -1 = lane === 0 ? 1 : -1;

      this.sampleCorridor(corridor, s, _sample);
      const off = this.getLaneOffset(corridor, dirSign);
      const wx = _sample.x + _sample.nx * off;
      const wz = _sample.z + _sample.nz * off;

      const d2 = (wx - anchorX) * (wx - anchorX) + (wz - anchorZ) * (wz - anchorZ);
      if (d2 < minR2 || d2 > maxR2) continue;

      // Stay well clear of both player & Hero SUV
      let tooCloseObs = false;
      for (let oi = 0; oi < obstacles.length; oi++) {
        const o = obstacles[oi];
        if (Math.hypot(wx - o.x, wz - o.z) < SPAWN_MIN_DIST_M * 0.75) {
          tooCloseObs = true;
          break;
        }
      }
      if (tooCloseObs) continue;

      // Enforce wide 46m+ spacing from ANY existing car on the same road so traffic never clusters!
      let crowded = false;
      for (let i = 0; i < this.activePoolSize; i++) {
        const other = this.slots[i];
        if (!other.active || other === slot || other.roadIdx !== roadIdx) continue;
        if (Math.abs(other.s - s) < MIN_SPAWN_SEP_M) {
          crowded = true;
          break;
        }
      }
      if (crowded) continue;

      // Comfortable natural cruise speed (town: 24–34 km/h, highway: 34–48 km/h!)
      const desired = corridor.isTown
        ? 6.6 + this.rand() * 2.8
        : 9.4 + this.rand() * 3.9;

      slot.active = true;
      slot.roadIdx = roadIdx;
      slot.laneIndex = lane;
      slot.s = s;
      slot.desiredSpeed = desired;
      slot.speed = desired;
      slot.variant = (this.spawnCounter++ % Math.max(1, this.variants.length || 2)) as 0 | 1;
      slot.brakeFactor = 0;
      return;
    }

    slot.active = false;
  }

  public step(
    dt: number,
    camera: THREE.Camera,
    isLite: boolean,
    timeOfDay: "day" | "sunset" | "night",
    obstacles: DynamicTrafficObstacle[]
  ): void {
    if (this.corridors.length === 0) return;
    this.activePoolSize = isLite ? TRAFFIC_POOL_LITE : TRAFFIC_POOL_HIGH;

    camera.getWorldPosition(_camPos);
    const anchorX = obstacles.length > 0 ? obstacles[0].x : _camPos.x;
    const anchorZ = obstacles.length > 0 ? obstacles[0].z : _camPos.z;
    const despawnR2 = DESPAWN_DIST_M * DESPAWN_DIST_M;

    // 1. Deactivate cars exceeding active pool cap (if toggled HIGH -> LITE) or far beyond 175m
    for (let i = this.activePoolSize; i < this.slots.length; i++) {
      this.slots[i].active = false;
    }

    for (let i = 0; i < this.activePoolSize; i++) {
      const slot = this.slots[i];
      if (!slot.active) {
        this.trySpawnSlot(slot, anchorX, anchorZ, obstacles);
        continue;
      }
      const corridor = this.corridors[slot.roadIdx];
      this.sampleCorridor(corridor, slot.s, _sample);
      const d2 = (_sample.x - anchorX) * (_sample.x - anchorX) + (_sample.z - anchorZ) * (_sample.z - anchorZ);
      if (d2 > despawnR2) {
        slot.active = false;
        this.trySpawnSlot(slot, anchorX, anchorZ, obstacles);
      }
    }

    // 2. Drive smoothly along connected road graph + yield cleanly to player/SUV & leading cars
    for (let i = 0; i < this.activePoolSize; i++) {
      const a = this.slots[i];
      if (!a.active) continue;
      const corridor = this.corridors[a.roadIdx];
      const dirSign: 1 | -1 = a.laneIndex === 0 ? 1 : -1;

      let targetSpeed = a.desiredSpeed;
      let braking = 0;

      this.sampleCorridor(corridor, a.s, _sample);
      const laneOff = this.getLaneOffset(corridor, dirSign);
      const carX = _sample.x + _sample.nx * laneOff;
      const carZ = _sample.z + _sample.nz * laneOff;
      const fwdX = _sample.tx * dirSign;
      const fwdZ = _sample.tz * dirSign;

      // Yield cleanly if player or Hero SUV is directly inside this car's lane ahead
      for (let oi = 0; oi < obstacles.length; oi++) {
        const obs = obstacles[oi];
        const dx = obs.x - carX;
        const dz = obs.z - carZ;
        const ahead = dx * fwdX + dz * fwdZ;
        const lat = Math.abs(-dx * fwdZ + dz * fwdX);
        if (lat < obs.radius + 1.15 && ahead > -1.0 && ahead < YIELD_DIST_M) {
          if (ahead < obs.radius + 3.0) {
            targetSpeed = 0;
            braking = 1.0;
          } else {
            const t = (ahead - (obs.radius + 3.0)) / (YIELD_DIST_M - (obs.radius + 3.0));
            targetSpeed = Math.min(targetSpeed, a.desiredSpeed * t);
            braking = Math.max(braking, 1.0 - t);
          }
        }
      }

      // Same-road, same-lane headway braking
      for (let j = 0; j < this.activePoolSize; j++) {
        if (i === j) continue;
        const b = this.slots[j];
        if (!b.active || b.roadIdx !== a.roadIdx || b.laneIndex !== a.laneIndex) continue;
        const aheadDist = (b.s - a.s) * dirSign;
        if (aheadDist > 0.1 && aheadDist < FOLLOW_DIST_M) {
          if (aheadDist <= HARD_MIN_GAP_M) {
            targetSpeed = 0;
            braking = 1.0;
          } else {
            const factor = (aheadDist - HARD_MIN_GAP_M) / (FOLLOW_DIST_M - HARD_MIN_GAP_M);
            const matched = Math.min(a.desiredSpeed, b.speed + factor * 4.0);
            if (matched < targetSpeed) {
              targetSpeed = matched;
              braking = Math.max(braking, 1.0 - factor);
            }
          }
        }
      }

      const rate = targetSpeed < a.speed ? 5.2 : 2.6;
      a.speed += (targetSpeed - a.speed) * Math.min(1, dt * rate);
      if (targetSpeed === 0 && a.speed < 0.1) a.speed = 0;
      a.brakeFactor += (braking - a.brakeFactor) * Math.min(1, dt * 7.0);
      a.s += a.speed * dirSign * dt;

      // Turn naturally onto connected road at intersections instead of vanishing/reversing!
      if (a.s > corridor.totalLength - 2) {
        if (corridor.endExits.length > 0) {
          const pick = corridor.endExits[Math.floor(this.rand() * corridor.endExits.length)];
          const next = this.corridors[pick.toRoadIdx];
          a.roadIdx = pick.toRoadIdx;
          a.laneIndex = pick.enterAtStart ? 0 : 1;
          a.s = pick.enterAtStart ? 4 : next.totalLength - 4;
        } else {
          // Graceful U-turn at dead-end rural vista
          a.laneIndex = 1;
          a.s = corridor.totalLength - 4;
        }
      } else if (a.s < 2) {
        if (corridor.startExits.length > 0) {
          const pick = corridor.startExits[Math.floor(this.rand() * corridor.startExits.length)];
          const next = this.corridors[pick.toRoadIdx];
          a.roadIdx = pick.toRoadIdx;
          a.laneIndex = pick.enterAtStart ? 0 : 1;
          a.s = pick.enterAtStart ? 4 : next.totalLength - 4;
        } else {
          a.laneIndex = 0;
          a.s = 4;
        }
      }
    }

    // 3. Hard bumper-to-bumper safety clamp on any shared road & lane
    for (let rIdx = 0; rIdx < this.corridors.length; rIdx++) {
      for (const lane of [0, 1] as const) {
        const dirSign: 1 | -1 = lane === 0 ? 1 : -1;
        const indices = this.laneIndicesBuf;
        indices.length = 0;
        for (let i = 0; i < this.activePoolSize; i++) {
          const sl = this.slots[i];
          if (sl.active && sl.roadIdx === rIdx && sl.laneIndex === lane) {
            indices.push(i);
          }
        }
        if (indices.length < 2) continue;
        indices.sort((ia, ib) => (this.slots[ib].s - this.slots[ia].s) * dirSign);
        for (let k = 1; k < indices.length; k++) {
          const front = this.slots[indices[k - 1]];
          const back = this.slots[indices[k]];
          const gap = (front.s - back.s) * dirSign;
          if (gap < HARD_MIN_GAP_M) {
            back.s = front.s - dirSign * HARD_MIN_GAP_M;
            if (back.speed > front.speed) back.speed = front.speed;
            back.brakeFactor = 1.0;
          }
        }
      }
    }

    // 4. Write only visible frustum-culled cars into decoupled InstancedMesh pools
    this.updateInstances(camera, timeOfDay, dt);
  }

  public updateInstances(
    camera?: THREE.Camera,
    timeOfDay: "day" | "sunset" | "night" = "day",
    dt = 0.016
  ): void {
    if (this.variants.length === 0) return;

    const counts = this.variantCounts;
    for (let v = 0; v < counts.length; v++) counts[v] = 0;

    let maxBrake = 0;
    let useFrustum = false;
    if (camera) {
      camera.updateMatrixWorld();
      _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_projScreen);
      camera.getWorldPosition(_camPos);
      useFrustum = true;
    }

    const maxDistSq = DESPAWN_DIST_M * DESPAWN_DIST_M;

    for (let i = 0; i < this.activePoolSize; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;
      if (slot.brakeFactor > maxBrake) maxBrake = slot.brakeFactor;

      const corridor = this.corridors[slot.roadIdx];
      if (!corridor) continue;
      const vIdx = slot.variant % this.variants.length;
      const variant = this.variants[vIdx];
      const slotIdx = counts[vIdx];
      const capacity = variant.meshes[0]?.instanceMatrix.count ?? 0;
      if (slotIdx >= capacity) continue;

      this.sampleCorridor(corridor, slot.s, _sample);
      const dirSign: 1 | -1 = slot.laneIndex === 0 ? 1 : -1;
      const laneOffset = this.getLaneOffset(corridor, dirSign);
      const wx = _sample.x + _sample.nx * laneOffset;
      const wz = _sample.z + _sample.nz * laneOffset;

      if (this.mapData) {
        const groundY = getTerrainHeight(wx, wz, this.mapData);
        if (Math.abs(_sample.y - groundY) > 1.6) continue;
      }

      if (useFrustum) {
        const dx = wx - _camPos.x;
        const dz = wz - _camPos.z;
        if (dx * dx + dz * dz > maxDistSq) continue;
        _probePt.set(wx, _sample.y + 0.9, wz);
        if (!_frustum.containsPoint(_probePt)) continue;
      }

      const fwdX = _sample.tx * dirSign;
      const fwdZ = _sample.tz * dirSign;
      const yaw = Math.atan2(-fwdX, -fwdZ);

      this.sampleCorridor(corridor, slot.s + dirSign * 2.5, _sampleAhead);
      const slopeDist = Math.max(0.5, Math.hypot(_sampleAhead.x - _sample.x, _sampleAhead.z - _sample.z));
      const pitch = THREE.MathUtils.clamp(Math.atan2(_sampleAhead.y - _sample.y, slopeDist), -0.45, 0.45);

      _dummy.position.set(wx, _sample.y, wz);
      _dummy.rotation.order = "YXZ";
      _dummy.rotation.set(pitch, yaw, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();

      for (const m of variant.meshes) {
        if (!m) continue;
        m.setMatrixAt(slotIdx, _dummy.matrix);
      }
      counts[vIdx] = slotIdx + 1;
    }

    const isNight = timeOfDay === "night";
    const isSunset = timeOfDay === "sunset";
    const targetHead = isNight ? 2.6 : isSunset ? 1.55 : 0.2;
    const targetTail = (isNight ? 1.9 : isSunset ? 1.25 : 0.22) + maxBrake * 1.15;
    const la = 1 - Math.exp(-4.5 * dt);

    for (let v = 0; v < this.variants.length; v++) {
      const variant = this.variants[v];
      for (const m of variant.meshes) {
        if (!m) continue;
        m.count = counts[v];
        m.instanceMatrix.needsUpdate = true;
      }
      if (variant.headMats) {
        for (const hm of variant.headMats) {
          hm.emissiveIntensity += (targetHead - hm.emissiveIntensity) * la;
        }
      }
      if (variant.tailMats) {
        for (const tm of variant.tailMats) {
          tm.emissiveIntensity += (targetTail - tm.emissiveIntensity) * la;
        }
      }
    }
  }
}
