import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { Text, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  usePavingPBR,
  useWoodPBR,
} from "../hooks/usePBRTextures";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import { useAnimeWaterMaterial } from "./useAnimeWaterMaterial";
import { registerDrivableMesh } from "./colliderRegistry";
import { registerBoxObstacles } from "./obstacleColliders";
import type { BoxObstacle } from "./obstacleColliders";
import { TOWN_STREAM_POINTS, WISTERIA_RIVER_POINTS } from "./generateOpenWorldMap";
import { getTerrainHeight, sampleRoadSpline } from "./terrainUtils";
import { WETNESS_UNIFORM } from "./wetRoadShader";

export const HOUSE_TERRACOTTA_PATH = "/models/house_terracotta.glb";
export const HOUSE_TEAL_PATH = "/models/house_teal.glb";
export const HOUSE_VERANDA_PATH = "/models/house_jp_veranda.glb";
export const CAFE_MODEL_PATH = "/models/cafe_roast_pine.glb";
export const STREETLAMP_MODEL_PATH = "/models/streetlamp_town.glb";
export const TIMBER_BRIDGE_PATH = "/models/bridge_timber_arch.glb";

class TownAssetBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

interface TownPlacement {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
}

function updateWindowGlow(mats: THREE.MeshStandardMaterial[], delta: number): void {
  if (mats.length === 0) return;
  const st = useBoatStore.getState();
  const tod = st.timeOfDay;
  const isNight = tod === "night";
  const isSunset = tod === "sunset";
  const wet = WETNESS_UNIFORM.value;
  const a = 1 - Math.exp(-5.0 * Math.min(delta, 0.05));
  for (const m of mats) {
    const mn = m.name.toLowerCase();
    const isLantern = mn.includes("lantern") || mn.includes("bulb") || mn.includes("lamp");
    // Warm amber-cream glow (~1.2-1.6) preserving interior frame & masonry texture without clipping neon yellow!
    const target = isNight
      ? isLantern
        ? 1.75
        : 1.42
      : isSunset
        ? isLantern
          ? 1.35
          : 1.12
        : isLantern
          ? 0.06 + wet * 0.72
          : 0.04 + wet * 0.34;
    m.emissiveIntensity += (target - m.emissiveIntensity) * a;
    if (!isLantern) {
      m.color.set(isNight || isSunset ? "#f5dcc0" : wet > 0.35 ? "#8aa2b2" : "#5e788a");
    } else {
      m.color.set(isNight || isSunset || wet > 0.35 ? "#ffebc6" : "#e8e0cc");
    }
  }
}

function createInstancedInkMat(thickness: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: new THREE.Color("#242126") },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 extruded = position + normalize(normal) * uThickness;
        vec4 mvPosition = vec4(extruded, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });
}

/**
 * Multi-material InstancedMesh renderer for Batch 4 town buildings & streetlamps.
 */
function InstancedTownGLB({
  modelPath,
  items,
  castShadow = !IS_MOBILE_GPU,
  receiveShadow = true,
  outline = false,
}: {
  modelPath: string;
  items: TownPlacement[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  outline?: boolean;
}) {
  const gltf = useGLTF(modelPath, true);
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const outlineRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const outlineMat = useMemo(() => (outline ? createInstancedInkMat(0.016) : null), [outline]);

  const parts = useMemo(() => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const out: Array<{ key: string; geo: THREE.BufferGeometry; mat: THREE.Material; skipOutline: boolean }> = [];
    let idx = 0;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const m = rawMats[0];
      if (!m) return;
      const g = obj.geometry.clone();
      g.applyMatrix4(obj.matrixWorld);
      // Re-anchor HouseV_Lantern flush up beneath the engawa veranda roof soffit (zero floating gap!)
      if (obj.name.toLowerCase().includes("housev_lantern")) {
        g.translate(0, 0.26, 0);
      }
      g.computeBoundingSphere();
      const mat = m.clone() as THREE.MeshStandardMaterial;
      const mn = mat.name.toLowerCase();
      if (
        mat.isMeshStandardMaterial &&
        (mn.includes("window_glow") ||
          mn.includes("door_glow") ||
          mn.includes("lantern") ||
          mn.includes("lamp_bulb") ||
          mn.includes("bulb"))
      ) {
        // Override dim baked GLTF emissiveFactor with balanced warm amber-cream (#ffd194)
        mat.emissive.set("#ffd194");
        mat.toneMapped = true;
      }
      const skipOutline = mn.includes("glow") || mn.includes("light") || mn.includes("bulb") || mn.includes("lantern");
      out.push({ key: `${obj.uuid}-${idx++}`, geo: g, mat, skipOutline });
    });
    return out;
  }, [gltf.scene]);

  const winMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  useEffect(() => {
    const wins: THREE.MeshStandardMaterial[] = [];
    for (const p of parts) {
      const std = p.mat as THREE.MeshStandardMaterial;
      const mn = std.name.toLowerCase();
      if (
        std.isMeshStandardMaterial &&
        (mn.includes("window_glow") ||
          mn.includes("door_glow") ||
          mn.includes("lantern") ||
          mn.includes("lamp_bulb") ||
          mn.includes("bulb"))
      ) {
        wins.push(std);
      }
    }
    winMatsRef.current = wins;
    return () => {
      winMatsRef.current = [];
      outlineMat?.dispose();
      for (const p of parts) {
        p.geo.dispose();
        p.mat.dispose();
      }
    };
  }, [parts, outlineMat]);

  useFrame((_, delta) => {
    updateWindowGlow(winMatsRef.current, delta);
  });

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    parts.forEach((_, pi) => {
      const im = refs.current[pi];
      const om = outlineRefs.current[pi];
      if (!im) return;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.setScalar(it.scale);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        if (om) om.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      if (om) {
        om.instanceMatrix.needsUpdate = true;
        om.computeBoundingSphere();
      }
    });
  }, [parts, items]);

  if (items.length === 0 || parts.length === 0) return null;

  return (
    <group>
      {parts.map((p, i) => (
        <group key={p.key}>
          <instancedMesh
            ref={(el) => {
              refs.current[i] = el;
            }}
            args={[p.geo, p.mat, items.length]}
            castShadow={castShadow}
            receiveShadow={receiveShadow}
            frustumCulled={false}
          />
          {outline && outlineMat && !p.skipOutline && (
            <instancedMesh
              ref={(el) => {
                outlineRefs.current[i] = el;
              }}
              args={[p.geo, outlineMat, items.length]}
              castShadow={false}
              receiveShadow={false}
              frustumCulled={false}
            />
          )}
        </group>
      ))}
    </group>
  );
}

function GroundedGLBModel({
  modelPath,
  position,
  rotation = [0, 0, 0],
  scale = 1,
}: {
  modelPath: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
}) {
  const gltf = useGLTF(modelPath, true);
  const { scene: cloned, winMats } = useMemo(() => {
    const c = gltf.scene.clone(true);
    const wins: THREE.MeshStandardMaterial[] = [];
    c.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = !IS_MOBILE_GPU;
        obj.receiveShadow = true;
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedList = list.map((raw) => {
          const m = raw.clone() as THREE.MeshStandardMaterial;
          const mn = m.name.toLowerCase();
          if (
            m.isMeshStandardMaterial &&
            (mn.includes("window_glow") || mn.includes("door_glow") || mn.includes("lantern"))
          ) {
            m.emissive.set("#ffd194");
            m.toneMapped = true;
            wins.push(m);
          }
          return m;
        });
        obj.material = Array.isArray(obj.material) ? clonedList : clonedList[0];
      }
    });
    return { scene: c, winMats: wins };
  }, [gltf.scene]);

  const winMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  useEffect(() => {
    winMatsRef.current = winMats;
    return () => {
      winMatsRef.current = [];
    };
  }, [winMats]);

  useFrame((_, delta) => {
    updateWindowGlow(winMatsRef.current, delta);
  });

  return (
    <primitive
      object={cloned}
      position={position}
      rotation={rotation}
      scale={scale}
    />
  );
}

interface BridgePose {
  pos: [number, number, number];
  rotY: number;
  pitchX: number;
  euler: THREE.Euler;
  width: number;
  scale: [number, number, number];
  halfSpan: number;
}

function computeSplineBridgePose(
  mapData: ReturnType<typeof useForestMapStore.getState>["mapData"],
  roadId: string,
  targetX: number,
  targetZ: number,
  length: number,
  deckLift: number,
  sourceWidth = 14.4,
  scaleY = 1.0
): BridgePose {
  const road = mapData.roads.find((r) => r.id === roadId);
  if (!road) {
    return {
      pos: [targetX, getTerrainHeight(targetX, targetZ, mapData) + deckLift, targetZ],
      rotY: 0,
      pitchX: 0,
      euler: new THREE.Euler(0, 0, 0, "YXZ"),
      width: sourceWidth,
      scale: [1, scaleY, length / 28],
      halfSpan: length * 0.5,
    };
  }
  const pts = sampleRoadSpline(road, 2.0);
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - targetX, pts[i].z - targetZ);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  const cp = pts[bestIdx];
  const stepBack = Math.max(0, bestIdx - Math.round(length * 0.25));
  const stepFwd = Math.min(pts.length - 1, bestIdx + Math.round(length * 0.25));
  const pA = pts[stepBack];
  const pB = pts[stepFwd];
  const dx = pB.x - pA.x;
  const dz = pB.z - pA.z;
  const span = Math.max(1, Math.hypot(dx, dz));
  const rotY = Math.atan2(dx, dz);
  const pitchX = Math.atan2(pA.y - pB.y, span);
  const width = road.width + 1.4;
  return {
    pos: [cp.x, cp.y + deckLift, cp.z],
    rotY,
    pitchX,
    euler: new THREE.Euler(pitchX, rotY, 0, "YXZ"),
    width,
    scale: [width / sourceWidth, scaleY, length / 28],
    halfSpan: length * 0.5,
  };
}

/**
 * Compact Japanese timber arch bridge (/models/bridge_timber_arch.glb, 1,392 tris, 25.7 KB).
 * Origin (0,0,0) sits strictly at top-center of Bridge_Deck (span 28m along Z, clear width 14.4m along X).
 * Registers Bridge_Deck as a drivable mesh collider and both side railings as oriented BoxObstacles.
 */
function TimberArchBridge({
  pose,
  obstacleKey,
}: {
  pose: BridgePose;
  obstacleKey: string;
}) {
  const gltf = useGLTF(TIMBER_BRIDGE_PATH, true);
  const deckRef = useRef<THREE.Mesh | null>(null);

  const { scene: cloned, edgeGeos, edgeMat } = useMemo(() => {
    const c = gltf.scene.clone(true);
    const geos: THREE.EdgesGeometry[] = [];
    const inkMat = new THREE.LineBasicMaterial({ color: "#242126", transparent: true, opacity: 0.72 });

    c.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const isDeck = obj.name.toLowerCase().includes("bridge_deck");
      obj.castShadow = !IS_MOBILE_GPU && !isDeck;
      obj.receiveShadow = true;

      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextList = list.map((raw) => {
        const m = raw.clone() as THREE.MeshStandardMaterial;
        const mn = m.name.toLowerCase();
        if (m.isMeshStandardMaterial && mn.includes("moss")) {
          // Tone Blender bright moss cap down to a natural Ghibli olive-moss
          m.color.set("#4a6b39");
          m.roughness = 0.94;
        }
        return m;
      });
      obj.material = Array.isArray(obj.material) ? nextList : nextList[0];

      if (obj.geometry && !obj.name.toLowerCase().includes("abutment")) {
        const eg = new THREE.EdgesGeometry(obj.geometry, 36);
        geos.push(eg);
        const lines = new THREE.LineSegments(eg, inkMat);
        lines.raycast = () => {};
        obj.add(lines);
      }
    });

    return { scene: c, edgeGeos: geos, edgeMat: inkMat };
  }, [gltf.scene]);

  useEffect(() => {
    let foundDeck: THREE.Mesh | null = null;
    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.name.toLowerCase().includes("bridge_deck")) {
        foundDeck = obj;
      }
    });
    deckRef.current = foundDeck;
    const unregDeck = registerDrivableMesh(deckRef.current, "bridge");

    const cosY = Math.cos(pose.rotY);
    const sinY = Math.sin(pose.rotY);
    const railOffsetX = 6.96 * pose.scale[0];
    const railHalfZ = 14.0 * pose.scale[2];
    const railHalfX = 0.36;
    const [cx, , cz] = pose.pos;

    const railings: BoxObstacle[] = [
      {
        x: cx - railOffsetX * cosY,
        z: cz + railOffsetX * sinY,
        hx: railHalfX,
        hz: railHalfZ,
        cosY,
        sinY,
      },
      {
        x: cx + railOffsetX * cosY,
        z: cz - railOffsetX * sinY,
        hx: railHalfX,
        hz: railHalfZ,
        cosY,
        sinY,
      },
    ];
    const unregRails = registerBoxObstacles(obstacleKey, railings);

    return () => {
      unregDeck();
      unregRails();
      edgeGeos.forEach((g) => g.dispose());
      edgeMat.dispose();
    };
  }, [cloned, edgeGeos, edgeMat, obstacleKey, pose.pos, pose.rotY, pose.scale]);

  return (
    <primitive
      object={cloned}
      position={pose.pos}
      rotation={pose.euler}
      scale={pose.scale}
    />
  );
}

function buildWaterRibbon(
  points: [number, number][],
  y: number,
  width: number,
  segments = 110
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, y, z))
  );
  const samples = curve.getPoints(segments);
  const n = samples.length;
  const pos = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  const half = width / 2;
  let dist = 0;

  for (let i = 0; i < n; i++) {
    const p = samples[i];
    if (i > 0) {
      const prevD = samples[i - 1];
      dist += Math.hypot(p.x - prevD.x, p.z - prevD.z);
    }
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    pos[i * 6] = p.x - nx * half;
    pos[i * 6 + 1] = y;
    pos[i * 6 + 2] = p.z - nz * half;
    pos[i * 6 + 3] = p.x + nx * half;
    pos[i * 6 + 4] = y;
    pos[i * 6 + 5] = p.z + nz * half;

    uvs[i * 4] = 0;
    uvs[i * 4 + 1] = dist / 24;
    uvs[i * 4 + 2] = 1;
    uvs[i * 4 + 3] = dist / 24;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function createSoftGravelPadTexture(): THREE.CanvasTexture {
  const s = 256;
  const canvas = document.createElement("canvas");
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, s, s);
    const grad = ctx.createRadialGradient(s / 2, s / 2, s * 0.18, s / 2, s / 2, s * 0.49);
    grad.addColorStop(0, "rgba(182, 166, 134, 0.96)");
    grad.addColorStop(0.62, "rgba(166, 152, 122, 0.82)");
    grad.addColorStop(0.86, "rgba(148, 136, 108, 0.34)");
    grad.addColorStop(1, "rgba(148, 136, 108, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function ParkingBay({ x, y, z, color }: { x: number; y: number; z: number; color: string }) {
  const padTex = useMemo(() => createSoftGravelPadTexture(), []);
  useEffect(() => () => padTex.dispose(), [padTex]);

  return (
    <group position={[x, y + 0.09, z]}>
      {/* Soft-edged radial feathered gravel clearing blending seamlessly into meadow grass */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[10.5, 6.8]} />
        <meshStandardMaterial
          map={padTex}
          transparent
          depthWrite={false}
          roughness={0.94}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
      {/* Low rustic wooden wheel-stops */}
      {([-2.8, 2.8] as const).map((cx) => (
        <mesh key={cx} position={[cx, 0.08, -2.0]} castShadow receiveShadow>
          <boxGeometry args={[1.6, 0.16, 0.24]} />
          <meshStandardMaterial color="#6b4a2e" roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.1, 2.45, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.82} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Exact 1:1 Pinehaven Valley 1600x1000 Architecture & Stylized Anime Water Bodies:
 *   - Real Batch 4 GLB buildings (house_terracotta.glb, house_teal.glb, cafe_roast_pine.glb)
 *   - Instanced streetlamp_town.glb along avenues
 *   - Stylized anime water shader for Wisteria River, Town Stream & Hidden Waterfall Pool
 *   - 3 Bridges, Harbor stone breakwater jetty, central plaza & overlook campfire
 */
export default function TownProps() {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const timeOfDay = useBoatStore((s) => s.timeOfDay);
  const isRaining = useBoatStore((s) => s.isRaining);
  const isEveningOrWet = timeOfDay !== "day" || isRaining;
  const tripPrep = useBoatStore((s) => s.tripPrep);
  const woodPBR = useWoodPBR(2, 1);
  const pavingPBR = usePavingPBR(4, 4);
  const riverWaterMat = useAnimeWaterMaterial(true);

  const fairyRef = useRef<THREE.InstancedMesh>(null);
  const wisteriaRef = useRef<THREE.InstancedMesh>(null);
  const fireRef = useRef<THREE.Mesh>(null);

  const buildings = useMemo(() => mapData.buildings ?? [], [mapData.buildings]);
  const lamps = useMemo(() => mapData.streetlamps ?? [], [mapData.streetlamps]);
  const pois = useMemo(() => mapData.pois ?? [], [mapData.pois]);

  const coffeePOI = pois.find((p) => p.kind === "coffee");
  const groceryPOI = pois.find((p) => p.kind === "grocery");
  const gasPOI = pois.find((p) => p.kind === "gas");
  const picnicPOI = pois.find((p) => p.kind === "picnic");
  const overlookPOI = pois.find((p) => p.kind === "overlook");

  const { terracottaHouses, tealHouses, verandaHouses, lampPlacements } = useMemo(() => {
    const terra: TownPlacement[] = [];
    const teal: TownPlacement[] = [];
    const veranda: TownPlacement[] = [];
    const townRoads = mapData.roads.filter((r) => r.id.startsWith("town-"));
    const roadSamples = townRoads.map((r) => ({ halfW: r.width * 0.5, pts: sampleRoadSpline(r, 2.5) }));
    const spawn = mapData.landmarks.spawn;

    buildings.forEach((b, i) => {
      // Pull non-mission town houses gently closer to street edges (11m-13m from centerline), facing the road!
      let hx = b.x;
      let hz = b.z;
      let hRotY = b.rotY;
      let bestDist = Infinity;
      let bestPx = hx;
      let bestPz = hz;
      let bestHalfW = 5.0;

      for (let ri = 0; ri < roadSamples.length; ri++) {
        const rs = roadSamples[ri];
        for (let pi = 0; pi < rs.pts.length; pi++) {
          const sp = rs.pts[pi];
          const d = Math.hypot(hx - sp.x, hz - sp.z);
          if (d < bestDist) {
            bestDist = d;
            bestPx = sp.x;
            bestPz = sp.z;
            bestHalfW = rs.halfW;
          }
        }
      }

      if (bestDist > 13.0 && bestDist < 28) {
        const targetDist = Math.max(bestHalfW + 6.0, 11.0 + ((i * 7) % 5) * 0.5); // 11.0m..13.0m from centerline
        const dx = hx - bestPx;
        const dz = hz - bestPz;
        const candX = bestPx + (dx / bestDist) * targetDist;
        const candZ = bestPz + (dz / bestDist) * targetDist;
        const nearPOI =
          Math.hypot(candX - spawn.x, candZ - spawn.z) < 16 ||
          Math.hypot(candX + 300, candZ - 265) < 20 ||
          pois.some(
            (poi) =>
              (poi.kind === "coffee" || poi.kind === "grocery" || poi.kind === "gas") &&
              Math.hypot(candX - poi.x, candZ - poi.z) < 17
          );
        if (!nearPOI) {
          hx = candX;
          hz = candZ;
          hRotY = Math.atan2(bestPx - hx, bestPz - hz);
        }
      }

      const y = getTerrainHeight(hx, hz, mapData) - 0.12;
      const scale = Math.max(0.88, Math.min(1.40, Math.max(b.w, b.d) / 7.3));
      // Mix hero Japanese veranda 2-story homes generously around Café, Valley Mart & main street!
      const nearMainApproach =
        (coffeePOI && Math.hypot(hx - coffeePOI.x, hz - coffeePOI.z) < 62) ||
        (groceryPOI && Math.hypot(hx - groceryPOI.x, hz - groceryPOI.z) < 62);
      if ((nearMainApproach && i % 2 === 0) || i % 3 === 1) {
        // house_jp_veranda.glb front porch faces Blender -Y => Three.js +Z, matching hRotY!
        veranda.push({ x: hx, y, z: hz, rotY: hRotY, scale: scale * 0.96 });
      } else if (i % 2 === 0) {
        terra.push({ x: hx, y, z: hz, rotY: hRotY, scale });
      } else {
        teal.push({ x: hx, y, z: hz, rotY: hRotY, scale });
      }
    });
    const lp: TownPlacement[] = lamps.map((l) => ({
      x: l.x,
      y: getTerrainHeight(l.x, l.z, mapData) - 0.08,
      z: l.z,
      rotY: 0,
      scale: 1,
    }));
    return { terracottaHouses: terra, tealHouses: teal, verandaHouses: veranda, lampPlacements: lp };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildings, lamps, pois, mapData.roads, terrainVersion]);

  const fairyGeo = useMemo(() => new THREE.SphereGeometry(0.13, 6, 6), []);
  const wisteriaRiverGeo = useMemo(() => buildWaterRibbon(WISTERIA_RIVER_POINTS, 0.4, 42, 120), []);
  const townStreamGeo = useMemo(() => buildWaterRibbon(TOWN_STREAM_POINTS, 1.6, 26, 120), []);

  useEffect(() => {
    return () => {
      fairyGeo.dispose();
      wisteriaRiverGeo.dispose();
      townStreamGeo.dispose();
    };
  }, [fairyGeo, wisteriaRiverGeo, townStreamGeo]);

  const fairyPositions = useMemo(() => {
    const out: Array<[number, number, number]> = [];
    for (let s = 0; s < 5; s++) {
      const cx = -360 + s * 14;
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const z = 208 + t * 22;
        const sag = Math.sin(t * Math.PI) * 1.2;
        out.push([cx, getTerrainHeight(cx, z, mapData) + 5.3 - sag, z]);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainVersion]);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    if (fairyRef.current) {
      fairyPositions.forEach(([x, y, z], i) => {
        dummy.position.set(x, y, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        fairyRef.current!.setMatrixAt(i, dummy.matrix);
      });
      fairyRef.current.instanceMatrix.needsUpdate = true;
    }

    if (wisteriaRef.current) {
      const col = new THREE.Color();
      const palette = ["#c084fc", "#a855f7", "#e879f9", "#d8b4fe"];
      for (let i = 0; i < 84; i++) {
        const seg = i % (WISTERIA_RIVER_POINTS.length - 1);
        const t = (i * 0.618) % 1;
        const side = i % 2 === 0 ? -1 : 1;
        const [ax, az] = WISTERIA_RIVER_POINTS[seg];
        const [bx, bz] = WISTERIA_RIVER_POINTS[seg + 1];
        const x = ax + (bx - ax) * t + side * (17 + (i % 4) * 3.5);
        const z = az + (bz - az) * t + side * (10 + (i % 3) * 3.2);
        const y = getTerrainHeight(x, z, mapData) + 3.4 + (i % 4) * 1.1;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, i * 0.85, 0);
        dummy.scale.set(1.3, 2.2 + (i % 3) * 0.8, 1.3);
        dummy.updateMatrix();
        wisteriaRef.current.setMatrixAt(i, dummy.matrix);
        col.set(palette[i % palette.length]);
        wisteriaRef.current.setColorAt(i, col);
      }
      wisteriaRef.current.instanceMatrix.needsUpdate = true;
      if (wisteriaRef.current.instanceColor) wisteriaRef.current.instanceColor.needsUpdate = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fairyPositions, terrainVersion]);

  useFrame((state) => {
    const m = fireRef.current;
    if (!m) return;
    const t = state.clock.elapsedTime;
    const s = 0.92 + Math.sin(t * 7.5) * 0.1 + Math.sin(t * 13.2) * 0.06;
    m.scale.set(s, 0.9 + Math.cos(t * 9.0) * 0.18, s);
  });

  const coffeeY = coffeePOI ? getTerrainHeight(coffeePOI.x, coffeePOI.z, mapData) : 5;
  const groceryY = groceryPOI ? getTerrainHeight(groceryPOI.x, groceryPOI.z, mapData) : 5;
  const gasY = gasPOI ? getTerrainHeight(gasPOI.x, gasPOI.z, mapData) : 5;
  const picnicY = picnicPOI ? getTerrainHeight(picnicPOI.x, picnicPOI.z, mapData) : 15;
  const overlookY = overlookPOI ? getTerrainHeight(overlookPOI.x, overlookPOI.z, mapData) : 116;
  const plazaY = getTerrainHeight(-300, 265, mapData);

  // Timber arch bridges: top of Bridge_Deck sits dead-flush with approaching road ribbon (+0.048 / +0.028)
  // Exact YXZ Euler order so pitch tilts cleanly along bridge forward axis.
  const b1 = useMemo(() => computeSplineBridgePose(mapData, "main-highway", -159.33, 169.22, 28, 0.048, 14.4, 1.0), [mapData]);
  const b2 = useMemo(() => computeSplineBridgePose(mapData, "west-mountain-trail", -455.0, 45.0, 22, 0.028, 14.4, 0.92), [mapData]);
  const b3 = useMemo(() => computeSplineBridgePose(mapData, "coastal-road", 465.2, -97.2, 42, -0.42, 14.4, 1.0), [mapData]);

  const bridge3Ref = useRef<THREE.Mesh>(null);

  useEffect(() => registerDrivableMesh(bridge3Ref.current, "bridge"), [mapData]);

  return (
    <group>
      {/* Stylized anime flowing water ribbons for Wisteria River (y=0.4) & Town Stream (y=1.6) */}
      <mesh geometry={wisteriaRiverGeo} material={riverWaterMat} renderOrder={1} />
      <mesh geometry={townStreamGeo} material={riverWaterMat} renderOrder={1} />

      {/* Hidden Waterfall Pool + plunging curtain from y=44 cliff at (+176, -330) */}
      <group position={[176, 0, -330]}>
        <mesh position={[0, 0.44, 0]} rotation={[-Math.PI / 2, 0, 0]} material={riverWaterMat} renderOrder={1}>
          <circleGeometry args={[46, 28]} />
        </mesh>
        <mesh position={[0, 22, -26]} rotation={[0.16, 0, 0]}>
          <planeGeometry args={[24, 46]} />
          <meshBasicMaterial color="#e0f9ff" transparent opacity={0.82} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.6, -18]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[10, 22, 24]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.55} depthWrite={false} />
        </mesh>
      </group>

      {/* Bridge 1 & 2: Japanese Timber Arch Bridges spanning continuous Town Stream */}
      <TownAssetBoundary>
        <Suspense fallback={null}>
          <TimberArchBridge pose={b1} obstacleKey="bridge_timber_b1_railings" />
          <TimberArchBridge pose={b2} obstacleKey="bridge_timber_b2_railings" />
        </Suspense>
      </TownAssetBoundary>

      {/* Bridge 3: Coastal Harbor Stone Bridge — spline-aligned cleanly beneath asphalt */}
      <group position={b3.pos} rotation={b3.euler}>
        <mesh ref={bridge3Ref} position={[0, 0, 0]} receiveShadow>
          <boxGeometry args={[b3.width, 0.56, 42]} />
          <meshStandardMaterial color="#d8d4cc" map={pavingPBR.map} roughness={0.85} />
        </mesh>
        {([-b3.width * 0.5, b3.width * 0.5] as const).map((bx) => (
          <mesh key={bx} position={[bx, 0.82, 0]} castShadow={!IS_MOBILE_GPU}>
            <boxGeometry args={[0.48, 1.25, 42.2]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.68} />
          </mesh>
        ))}
        {/* Deep stone piers anchored cleanly into Wisteria River bed */}
        {([-10, 10] as const).map((pz) => (
          <mesh key={`p3-${pz}`} position={[0, -3.5, pz]}>
            <boxGeometry args={[b3.width - 0.6, 6.8, 2.4]} />
            <meshStandardMaterial color="#9e9b95" roughness={0.94} />
          </mesh>
        ))}
      </group>

      {/* Curved stone breakwater jetty protecting Harbor Cove */}
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = -0.8 + i * 0.28;
        const jx = 550 + Math.cos(a) * 44;
        const jz = -175 + Math.sin(a) * 48;
        return (
          <mesh key={`jet-${i}`} position={[jx, 0.8, jz]} rotation={[0, -a, 0]} receiveShadow>
            <boxGeometry args={[7.5, 2.8, 16]} />
            <meshStandardMaterial color="#78716c" roughness={0.94} flatShading />
          </mesh>
        );
      })}

      {/* Pinehaven Central Mini-Plaza Circle at (-300, +265) */}
      <group position={[-300, plazaY, 265]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <cylinderGeometry args={[7.8, 8.2, 0.24, 24]} />
          <meshStandardMaterial color="#e5ded3" map={pavingPBR.map} roughness={0.86} />
        </mesh>
        <mesh position={[0, 0.55, 0]} castShadow={!IS_MOBILE_GPU}>
          <cylinderGeometry args={[2.8, 3.0, 0.72, 16]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.88, 0]} rotation={[-Math.PI / 2, 0, 0]} material={riverWaterMat}>
          <circleGeometry args={[2.45, 18]} />
        </mesh>
        {/* Solid stone spout pedestal anchoring the fountain finial (no floating sphere!) */}
        <mesh position={[0, 1.25, 0]} castShadow={!IS_MOBILE_GPU} receiveShadow>
          <cylinderGeometry args={[0.24, 0.36, 0.92, 12]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.86} />
        </mesh>
        <mesh position={[0, 1.82, 0]}>
          <sphereGeometry args={[0.32, 12, 10]} />
          <meshStandardMaterial
            color={isEveningOrWet ? "#e0f2fe" : "#cbd5e1"}
            emissive="#7dd3fc"
            emissiveIntensity={timeOfDay !== "day" ? 0.9 : 0.0}
          />
        </mesh>
      </group>

      {/* Real Batch 4 GLB Town Houses & Streetlamps (replaces ALL boxy procedural town cubes!) */}
      <TownAssetBoundary>
        <Suspense fallback={null}>
          <InstancedTownGLB modelPath={HOUSE_TERRACOTTA_PATH} items={terracottaHouses} outline />
          <InstancedTownGLB modelPath={HOUSE_TEAL_PATH} items={tealHouses} outline />
          <InstancedTownGLB modelPath={HOUSE_VERANDA_PATH} items={verandaHouses} outline />
          <InstancedTownGLB
            modelPath={STREETLAMP_MODEL_PATH}
            items={lampPlacements}
            castShadow={false}
          />
        </Suspense>
      </TownAssetBoundary>

      {/* Roast & Pine Café — real cafe_roast_pine.glb */}
      {coffeePOI && (
        <group>
          <group position={[coffeePOI.x, coffeeY - 0.1, coffeePOI.z]} rotation={[0, coffeePOI.rotY, 0]}>
            <TownAssetBoundary>
              <Suspense fallback={null}>
                <GroundedGLBModel modelPath={CAFE_MODEL_PATH} position={[0, 0, -5.2]} scale={1.38} />
              </Suspense>
            </TownAssetBoundary>
            <Text
              position={[0, 11.4, -0.4]}
              rotation={[0, Math.PI, 0]}
              fontSize={0.78}
              fontWeight={800}
              color="#fcd34d"
              outlineWidth={0.08}
              outlineColor="#1e1b18"
              anchorX="center"
              anchorY="middle"
            >
              ROAST &amp; PINE
            </Text>
          </group>
          <ParkingBay x={coffeePOI.x} y={coffeeY} z={coffeePOI.z + 5.0} color={tripPrep.coffeePickedUp ? "#4ade80" : "#f59e0b"} />
        </group>
      )}

      {/* Valley Mart — real house_teal.glb styled as a welcoming coastal grocer */}
      {groceryPOI && (
        <group>
          <group position={[groceryPOI.x, groceryY - 0.1, groceryPOI.z]} rotation={[0, groceryPOI.rotY, 0]}>
            <TownAssetBoundary>
              <Suspense fallback={null}>
                <GroundedGLBModel modelPath={HOUSE_TEAL_PATH} position={[0, 0, -5.0]} scale={1.75} />
              </Suspense>
            </TownAssetBoundary>
            <Text position={[0, 9.6, -0.2]} fontSize={0.72} fontWeight={800} color="#6ee7b7" outlineWidth={0.08} outlineColor="#0f172a" anchorX="center" anchorY="middle">
              VALLEY MART
            </Text>
          </group>
          <ParkingBay x={groceryPOI.x} y={groceryY} z={groceryPOI.z - 5.0} color={tripPrep.groceriesBought ? "#4ade80" : "#2dd4bf"} />
        </group>
      )}

      {/* Gas & Rest Stop (-136, +360) */}
      {gasPOI && (
        <group position={[gasPOI.x, gasY, gasPOI.z]} rotation={[0, gasPOI.rotY, 0]}>
          {([-5.2, 5.2] as const).map((px) => (
            <mesh key={px} position={[px, 2.4, 0]}>
              <boxGeometry args={[0.6, 4.8, 0.6]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.6} />
            </mesh>
          ))}
          <mesh position={[0, 5.0, 0]}>
            <boxGeometry args={[13.6, 0.75, 7.6]} />
            <meshStandardMaterial color="#dc2626" roughness={0.55} />
          </mesh>
          <Text position={[0, 5.02, 3.88]} fontSize={0.52} fontWeight={800} color="#fef3c7" anchorX="center" anchorY="middle">
            GAS &amp; REST
          </Text>
        </group>
      )}

      {/* Forest Picnic Spot (+184, +90) */}
      {picnicPOI && (
        <group position={[picnicPOI.x, picnicY, picnicPOI.z]}>
          {([-3.2, 3.2] as const).map((px) => (
            <group key={px} position={[px, 0, 0]}>
              <mesh position={[0, 0.78, 0]}>
                <boxGeometry args={[2.8, 0.14, 1.4]} />
                <meshStandardMaterial color="#a47148" roughness={0.85} />
              </mesh>
              <mesh position={[0, 0.44, -0.95]}>
                <boxGeometry args={[2.8, 0.12, 0.45]} />
                <meshStandardMaterial color="#8d5b34" roughness={0.86} />
              </mesh>
              <mesh position={[0, 0.44, 0.95]}>
                <boxGeometry args={[2.8, 0.12, 0.45]} />
                <meshStandardMaterial color="#8d5b34" roughness={0.86} />
              </mesh>
            </group>
          ))}
          <Text position={[0, 2.6, 0]} fontSize={0.5} fontWeight={700} color="#fef3c7" anchorX="center" anchorY="middle">
            FOREST PICNIC SPOT
          </Text>
        </group>
      )}

      {/* Cloudpeak Sunset Overlook viewing deck & campfire (-256, -400) */}
      {overlookPOI && (
        <group position={[overlookPOI.x, overlookY, overlookPOI.z]}>
          <mesh position={[0, 0.16, 0]} receiveShadow>
            <boxGeometry args={[18, 0.32, 14]} />
            <meshStandardMaterial color="#9c6f44" map={woodPBR.map} roughness={0.85} />
          </mesh>
          <mesh position={[0, 0.35, 0]}>
            <cylinderGeometry args={[1.1, 1.25, 0.5, 9]} />
            <meshStandardMaterial color="#57534e" roughness={0.95} flatShading />
          </mesh>
          <mesh ref={fireRef} position={[0, 1.05, 0]}>
            <coneGeometry args={[0.62, 1.55, 7]} />
            <meshStandardMaterial color="#fef08a" emissive="#f97316" emissiveIntensity={2.6} toneMapped={false} />
          </mesh>
          <pointLight position={[0, 2.0, 0]} color="#fb923c" intensity={18} distance={28} decay={2} />
          {([-4.2, 4.2] as const).map((bx) => (
            <mesh key={bx} position={[bx, 0.56, 3.2]} rotation={[0, bx < 0 ? 0.45 : -0.45, 0]}>
              <boxGeometry args={[2.8, 0.42, 0.72]} />
              <meshStandardMaterial color="#784b2a" roughness={0.86} />
            </mesh>
          ))}
          <mesh position={[0, 0.36, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[3.6, 4.05, 28]} />
            <meshBasicMaterial color={tripPrep.overlookVisited ? "#4ade80" : "#fb7185"} transparent opacity={0.78} depthWrite={false} />
          </mesh>
        </group>
      )}

      {/* Subtle overhanging purple Wisteria accent clusters near Hidden Waterfall only */}
      <instancedMesh ref={wisteriaRef} args={[undefined, undefined, 84]} visible={false}>
        <coneGeometry args={[1.6, 2.2, 5]} />
        <meshStandardMaterial color="#ffffff" roughness={0.86} flatShading />
      </instancedMesh>

      {/* Stray unattached mid-air daytime orbs removed; keep warm anchored Café patio string strictly at dusk/night */}
      {fairyPositions.length > 0 && timeOfDay !== "day" && (
        <instancedMesh ref={fairyRef} args={[fairyGeo, undefined, fairyPositions.length]}>
          <meshStandardMaterial color="#fff7ed" emissive="#fdba74" emissiveIntensity={1.65} toneMapped={false} />
        </instancedMesh>
      )}
    </group>
  );
}

useGLTF.preload(HOUSE_TERRACOTTA_PATH, true);
useGLTF.preload(HOUSE_TEAL_PATH, true);
useGLTF.preload(HOUSE_VERANDA_PATH, true);
useGLTF.preload(CAFE_MODEL_PATH, true);
useGLTF.preload(STREETLAMP_MODEL_PATH, true);
useGLTF.preload(TIMBER_BRIDGE_PATH, true);
