import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import {
  KOMOREBI_GLSL_HELPERS,
  KOMOREBI_TIME_UNIFORM,
  TOWN_KOMOREBI_CENTER_X,
  TOWN_KOMOREBI_CENTER_Z,
} from "./komorebiShader";
import {
  registerBoxObstacles,
  registerCircleObstacles,
} from "./obstacleColliders";
import type { BoxObstacle, CircleObstacle } from "./obstacleColliders";
import { getTerrainHeight, sampleRoadSpline } from "./terrainUtils";
import type { RoadDef } from "./terrainUtils";
import { WETNESS_UNIFORM } from "./wetRoadShader";

export const GIANT_TREE_MODEL_PATH = "/models/tree_town_giant.glb";
export const HYDRANGEA_MODEL_PATH = "/models/bush_hydrangea.glb";
export const JP_WALL_MODEL_PATH = "/models/wall_town_jp.glb";
export const STONE_CURB_MODEL_PATH = "/models/curb_town_stone.glb";

export const VENDING_MODEL_PATH = "/models/prop_vending_jp.glb";
export const BICYCLE_MODEL_PATH = "/models/prop_bicycle_jp.glb";
export const ROAD_SIGN_MODEL_PATH = "/models/prop_road_sign_jp.glb";
export const POTTED_PLANTS_MODEL_PATH = "/models/prop_potted_plants.glb";

const TOWN_SUN_DIR_UNIFORM = { value: new THREE.Vector3(-68, 48, 34).normalize() };
const TOWN_NIGHT_UNIFORM = { value: 0 };

class CorridorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

interface CorridorInstance {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
}

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildBacklitCanopyMaterial(src: THREE.Material): THREE.MeshStandardMaterial {
  const std = src.clone() as THREE.MeshStandardMaterial;
  std.alphaTest = 0.48;
  std.transparent = false;
  std.depthWrite = true;
  std.side = THREE.DoubleSide;
  std.roughness = 0.88;
  std.metalness = 0.0;
  std.envMapIntensity = 0.0;
  std.color.set("#ffffff");

  std.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = KOMOREBI_TIME_UNIFORM;
    shader.uniforms.uSunDir = TOWN_SUN_DIR_UNIFORM;
    shader.uniforms.uIsNight = TOWN_NIGHT_UNIFORM;

    shader.vertexShader =
      `uniform float uWindTime;
      varying vec3 vCanWorldN;
      varying vec3 vCanWorldPos;
      varying float vCanHeight;\n` +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float hSw = clamp((position.y - 5.2) * 0.11, 0.0, 1.0);
          float ph = uWindTime * 1.15 + instanceMatrix[3][0] * 0.11 + instanceMatrix[3][2] * 0.09;
          transformed.x += sin(ph) * 0.18 * hSw;
          transformed.z += cos(ph * 0.83) * 0.14 * hSw;
          vCanHeight = clamp((position.y - 6.0) / 10.0, 0.0, 1.0);`
        )
        .replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
          vec4 canInstPos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            canInstPos = instanceMatrix * canInstPos;
          #endif
          vCanWorldPos = (modelMatrix * canInstPos).xyz;
          mat3 canRot = mat3(instanceMatrix);
          vCanWorldN = normalize(canRot * objectNormal);`
        );

    shader.fragmentShader =
      `uniform vec3 uSunDir;
      uniform float uIsNight;
      varying vec3 vCanWorldN;
      varying vec3 vCanWorldPos;
      varying float vCanHeight;\n` +
      shader.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        vec3 nW = normalize(vCanWorldN);
        vec3 sD = normalize(uSunDir);
        vec3 vD = normalize(cameraPosition - vCanWorldPos);

        float ndl = dot(nW, sD) * 0.5 + 0.5;
        float backLight = pow(clamp(dot(-vD, sD), 0.0, 1.0), 2.4);
        float rimGlow = pow(1.0 - abs(dot(nW, vD)), 1.6) * vCanHeight;
        float texBoost = clamp(dot(diffuseColor.rgb, vec3(0.333)) * 0.25 - 0.08, -0.06, 0.09);
        float shadeBand = clamp(ndl * 0.68 + vCanHeight * 0.30 + texBoost, 0.0, 1.0);

        vec3 colDeepTeal = vec3(0.010, 0.056, 0.052);
        vec3 colEmerald  = vec3(0.048, 0.258, 0.064);
        vec3 colChartreuse = vec3(0.578, 0.831, 0.098);

        vec3 leafCol = mix(colDeepTeal, colEmerald, smoothstep(0.20, 0.44, shadeBand));
        leafCol = mix(leafCol, colChartreuse, smoothstep(0.58, 0.82, shadeBand));
        leafCol = mix(leafCol, colChartreuse * 1.18, clamp(backLight * 0.52 + rimGlow * 0.28, 0.0, 0.68));

        float dayW = 1.0 - uIsNight;
        reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, leafCol, dayW);
        reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(0.0), dayW * 0.94);
        reflectedLight.directSpecular *= (1.0 - dayW);`
      );
  };
  std.customProgramCacheKey = () => "town-giant-backlit-canopy-v1";
  std.needsUpdate = true;
  return std;
}

function buildHydrangeaMaterial(src: THREE.Material): THREE.MeshStandardMaterial {
  const std = src.clone() as THREE.MeshStandardMaterial;
  std.alphaTest = 0.44;
  std.transparent = false;
  std.depthWrite = true;
  std.side = THREE.DoubleSide;
  std.roughness = 0.88;
  std.metalness = 0.0;
  std.envMapIntensity = 0.15;

  std.onBeforeCompile = (shader) => {
    shader.uniforms.uIsNight = TOWN_NIGHT_UNIFORM;
    shader.fragmentShader =
      `uniform float uIsNight;\n` +
      shader.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        float isBloom = clamp((diffuseColor.b - max(diffuseColor.g * 0.88, 0.08)) * 5.0, 0.0, 1.0);
        float dayW = 1.0 - uIsNight;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * (0.28 + 0.48 * isBloom) * dayW;`
      );
  };
  std.customProgramCacheKey = () => "town-hydrangea-bloom-v1";
  std.needsUpdate = true;
  return std;
}

function buildCurbKomorebiMaterial(src: THREE.Material): THREE.MeshStandardMaterial {
  const std = src.clone() as THREE.MeshStandardMaterial;
  std.roughness = 0.88;
  std.metalness = 0.0;
  std.envMapIntensity = 0.35;

  std.onBeforeCompile = (shader) => {
    shader.uniforms.uKomTime = KOMOREBI_TIME_UNIFORM;
    shader.uniforms.uIsNight = TOWN_NIGHT_UNIFORM;
    shader.vertexShader =
      `varying vec3 vCurbWorldPos;\n` +
      shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vec4 cwPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cwPos = instanceMatrix * cwPos;
        #endif
        vCurbWorldPos = (modelMatrix * cwPos).xyz;`
      );
    shader.fragmentShader =
      `varying vec3 vCurbWorldPos;
      uniform float uKomTime;
      uniform float uIsNight;
      ${KOMOREBI_GLSL_HELPERS}\n` +
      shader.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        float komLit = computeKomorebiLight(vCurbWorldPos.xz, uKomTime);
        float townFade = 1.0 - smoothstep(155.0, 225.0, length(vCurbWorldPos.xz - vec2(${TOWN_KOMOREBI_CENTER_X.toFixed(1)}, ${TOWN_KOMOREBI_CENTER_Z.toFixed(1)})));
        vec3 komShade = vec3(0.034, 0.074, 0.148);
        vec3 komSun   = vec3(0.880, 0.790, 0.576);
        float kW = townFade * (1.0 - uIsNight);
        reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, reflectedLight.directDiffuse * mix(komShade * 1.92, komSun * 1.32, komLit), kW * 0.82);`
      );
  };
  std.customProgramCacheKey = () => "town-curb-komorebi-v2";
  std.needsUpdate = true;
  return std;
}

function updateVendingGlow(mats: THREE.MeshStandardMaterial[], delta: number): void {
  if (mats.length === 0) return;
  const st = useBoatStore.getState();
  const isNight = st.timeOfDay === "night";
  const isSunset = st.timeOfDay === "sunset";
  const wet = WETNESS_UNIFORM.value;
  // Soft cool-cyan/cream backlit vending machine display popping cleanly at dusk, night & wet afternoons!
  const target = isNight ? 2.85 : isSunset ? 2.15 : 0.45 + wet * 0.75;
  const a = 1 - Math.exp(-5.0 * Math.min(delta, 0.05));
  for (const m of mats) {
    m.emissiveIntensity += (target - m.emissiveIntensity) * a;
  }
}

function updateCurbSheen(mats: THREE.MeshStandardMaterial[]): void {
  if (mats.length === 0) return;
  const w = WETNESS_UNIFORM.value;
  for (const m of mats) {
    m.roughness = 0.88 - w * 0.56;
    m.envMapIntensity = 0.35 + w * 0.95;
  }
}

type AssetMode = "giantTree" | "hydrangea" | "wall" | "curb" | "vending" | "prop";

function InstancedTownAsset({
  modelPath,
  items,
  mode,
  castShadow = !IS_MOBILE_GPU,
  receiveShadow = true,
}: {
  modelPath: string;
  items: CorridorInstance[];
  mode: AssetMode;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const gltf = useGLTF(modelPath, true);
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const vendMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const curbMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  const parts = useMemo(() => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const out: Array<{ key: string; geo: THREE.BufferGeometry; mat: THREE.Material }> = [];
    let idx = 0;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const base = rawMats[0];
      if (!base) return;
      const g = obj.geometry.clone();
      g.applyMatrix4(obj.matrixWorld);
      g.computeBoundingSphere();

      let mat: THREE.Material;
      const label = `${obj.name} ${base.name}`.toLowerCase();
      if (mode === "giantTree" && label.includes("foliage")) {
        mat = buildBacklitCanopyMaterial(base);
      } else if (mode === "hydrangea") {
        mat = buildHydrangeaMaterial(base);
      } else if (mode === "curb") {
        mat = buildCurbKomorebiMaterial(base);
      } else {
        const cloned = base.clone() as THREE.MeshStandardMaterial;
        if (label.includes("pot_leaf") || label.includes("leaves")) {
          cloned.alphaTest = 0.42;
          cloned.side = THREE.DoubleSide;
          cloned.transparent = false;
        }
        if (mode === "vending" && cloned.isMeshStandardMaterial && cloned.name === "Mat_Vend_Display") {
          // Override dim baked GLTF emissiveFactor ([0.35]) with crisp soft cyan-cream drink glow
          cloned.emissive.set("#d4f4ff");
          cloned.toneMapped = false;
        }
        cloned.roughness = mode === "giantTree" ? 0.94 : cloned.roughness ?? 0.85;
        cloned.envMapIntensity = label.includes("mirror_glass") ? 1.2 : 0.35;
        mat = cloned;
      }
      out.push({ key: `${mode}-${idx++}`, geo: g, mat });
    });
    return out;
  }, [gltf.scene, mode]);

  useEffect(() => {
    const vMats: THREE.MeshStandardMaterial[] = [];
    const cMats: THREE.MeshStandardMaterial[] = [];
    if (mode === "vending") {
      for (const p of parts) {
        const std = p.mat as THREE.MeshStandardMaterial;
        if (std.isMeshStandardMaterial && std.name === "Mat_Vend_Display") {
          vMats.push(std);
        }
      }
    } else if (mode === "curb") {
      for (const p of parts) {
        const std = p.mat as THREE.MeshStandardMaterial;
        if (std.isMeshStandardMaterial) cMats.push(std);
      }
    }
    vendMatsRef.current = vMats;
    curbMatsRef.current = cMats;
    return () => {
      vendMatsRef.current = [];
      curbMatsRef.current = [];
      for (const p of parts) {
        p.geo.dispose();
        p.mat.dispose();
      }
    };
  }, [parts, mode]);

  useFrame((_, delta) => {
    if (mode === "vending") updateVendingGlow(vendMatsRef.current, delta);
    if (mode === "curb") updateCurbSheen(curbMatsRef.current);
  });

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    parts.forEach((_, pi) => {
      const im = refs.current[pi];
      if (!im) return;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.setScalar(it.scale);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
    });
  }, [parts, items]);

  if (items.length === 0 || parts.length === 0) return null;

  return (
    <group>
      {parts.map((p, i) => (
        <instancedMesh
          key={p.key}
          ref={(el) => {
            refs.current[i] = el;
          }}
          args={[p.geo, p.mat, items.length]}
          castShadow={castShadow}
          receiveShadow={receiveShadow}
          frustumCulled={false}
        />
      ))}
    </group>
  );
}

/**
 * Single-draw-call tiny painted fallen yellow/green leaf specks hugging town stone curbs.
 */
function FallenCurbLeaves({ items }: { items: CorridorInstance[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(0.18, 0.12);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);

  useLayoutEffect(() => {
    const im = ref.current;
    if (!im || items.length === 0) return;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const palette = ["#e2c84f", "#c9b33e", "#95be42", "#d89d42", "#7ca63d"];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.setScalar(it.scale);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      col.set(palette[i % palette.length]);
      im.setColorAt(i, col);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }, [items]);

  if (items.length === 0) return null;

  return (
    <instancedMesh ref={ref} args={[geo, undefined, items.length]} frustumCulled={false}>
      <meshStandardMaterial roughness={0.92} polygonOffset polygonOffsetFactor={-3} />
    </instancedMesh>
  );
}

/**
 * Dense Studio Ghibli Town Corridor Layer (Steps 1 + 2):
 *   - Towering overarching canopy tunnel (tree_town_giant.glb, trunks 6.2-7.5m from centerline)
 *   - Continuous snapped Japanese compound walls (wall_town_jp.glb, 4.0m end-to-end)
 *   - Dense overlapping hydrangea hedges along & behind walls (bush_hydrangea.glb)
 *   - Stone street curbs with Komorebi dappled shadows (curb_town_stone.glb)
 *   - Lived-in street life: vending machines, mamachari bicycles, road signs + mirrors,
 *     potted terracotta plants & fallen curb leaves
 */
export default function TownCorridor() {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  useFrame((state) => {
    KOMOREBI_TIME_UNIFORM.value = state.clock.elapsedTime;
    TOWN_NIGHT_UNIFORM.value = useBoatStore.getState().timeOfDay === "night" ? 1.0 : 0.0;
  });

  const {
    giantTrees,
    hydrangeas,
    walls,
    curbs,
    vendingMachines,
    bicycles,
    roadSigns,
    pottedPlants,
    fallenLeaves,
    trunkColliders,
    wallColliders,
  } = useMemo(() => {
    const roads = mapData.roads;
    const townRoads: RoadDef[] = roads.filter((r) => r.id.startsWith("town-"));
    const mainHwy = roads.find((r) => r.id === "main-highway");
    const targetRoads: RoadDef[] = mainHwy ? [...townRoads, mainHwy] : townRoads;

    const sampledAll = roads.map((r) => ({ road: r, pts: sampleRoadSpline(r, 3.0) }));
    const pois = mapData.pois ?? [];
    const spawn = mapData.landmarks.spawn;
    const buildings = mapData.buildings ?? [];

    const nearBridge = (x: number, z: number): boolean =>
      Math.hypot(x + 159.1, z - 168.8) < 22 ||
      Math.hypot(x + 455.0, z - 45.0) < 18 ||
      Math.hypot(x - 465.2, z + 97.2) < 26;

    const nearMissionClearance = (x: number, z: number, extraPad = 0): boolean => {
      if (Math.hypot(x - spawn.x, z - spawn.z) < 14 + extraPad) return true;
      if (Math.hypot(x + 300, z - 265) < 18 + extraPad) return true;
      for (const poi of pois) {
        if (poi.kind === "coffee" || poi.kind === "grocery" || poi.kind === "gas") {
          if (Math.hypot(x - poi.x, z - poi.z) < 14.5 + extraPad) return true;
        }
      }
      return false;
    };

    const nearAnyOtherRoad = (x: number, z: number, ownerId: string, minPad: number): boolean => {
      for (let oi = 0; oi < sampledAll.length; oi++) {
        const other = sampledAll[oi];
        if (other.road.id === ownerId) continue;
        const limit = other.road.width * 0.5 + minPad;
        for (let k = 0; k < other.pts.length; k++) {
          const op = other.pts[k];
          if (Math.hypot(x - op.x, z - op.z) < limit) return true;
        }
      }
      return false;
    };

    const nearAnyBuilding = (x: number, z: number, minPad: number): boolean => {
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        if (Math.hypot(x - b.x, z - b.z) < minPad) return true;
      }
      return false;
    };

    const trees: CorridorInstance[] = [];
    const bushes: CorridorInstance[] = [];
    const wallItems: CorridorInstance[] = [];
    const curbItems: CorridorInstance[] = [];
    const vendItems: CorridorInstance[] = [];
    const bikeItems: CorridorInstance[] = [];
    const signItems: CorridorInstance[] = [];
    const potItems: CorridorInstance[] = [];
    const leafItems: CorridorInstance[] = [];
    const tCols: CircleObstacle[] = [];
    const wCols: BoxObstacle[] = [];

    const maxTrees = IS_MOBILE_GPU ? 48 : 88;
    const maxWalls = IS_MOBILE_GPU ? 155 : 265;
    const maxBushes = IS_MOBILE_GPU ? 240 : 420;
    const maxCurbs = IS_MOBILE_GPU ? 280 : 480;
    const maxBikes = IS_MOBILE_GPU ? 18 : 34;
    const maxSigns = IS_MOBILE_GPU ? 14 : 26;
    const maxPots = IS_MOBILE_GPU ? 28 : 54;
    const maxLeaves = IS_MOBILE_GPU ? 140 : 280;

    let seedIdx = 1;
    const addBushCluster = (cx: number, cz: number, count: number, spread: number, tall = false) => {
      for (let k = 0; k < count; k++) {
        if (bushes.length >= maxBushes) return;
        const rA = hash1(seedIdx * 3.7 + k * 11.3) * Math.PI * 2;
        const rD = hash1(seedIdx * 5.3 + k * 7.1) * spread;
        const bx = cx + Math.cos(rA) * rD;
        const bz = cz + Math.sin(rA) * rD;
        if (nearAnyOtherRoad(bx, bz, "", 1.1)) continue;
        const by = getTerrainHeight(bx, bz, mapData) - 0.14;
        const sc = (tall ? 1.05 : 0.88) + hash1(seedIdx * 2.9 + k * 6.7) * 0.50;
        bushes.push({
          x: bx,
          y: by,
          z: bz,
          rotY: hash1(seedIdx * 9.1 + k * 4.3) * Math.PI * 2,
          scale: sc,
        });
      }
      seedIdx++;
    };

    for (let ri = 0; ri < targetRoads.length; ri++) {
      const road = targetRoads[ri];
      const isTown = road.id.startsWith("town-");
      const pts = sampleRoadSpline(road, 2.0);
      const halfW = road.width * 0.5;

      let treeAccum = 3.0 + (ri % 3) * 2.5;
      let nextTreeDist = 11.5;
      let treeSide: 1 | -1 = ri % 2 === 0 ? 1 : -1;

      let wallAccum = 0;
      let curbAccum = 0;
      let leafAccum = 0;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        if (segLen < 0.01) continue;

        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const distTown = Math.hypot(mx - TOWN_KOMOREBI_CENTER_X, mz - TOWN_KOMOREBI_CENTER_Z);
        if (!isTown && distTown > 225) continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const tangentRotX = Math.atan2(-dz, dx);

        // 1. Stone Street Curbs (2.0m spacing, town streets) + Fallen Leaf Specks hugging curbs
        if (isTown) {
          curbAccum += segLen;
          if (curbAccum >= 1.98 && curbItems.length < maxCurbs) {
            curbAccum = 0;
            if (!nearBridge(mx, mz)) {
              for (const side of [-1, 1] as const) {
                const off = halfW + 0.14;
                const cx = mx + a.nx * side * off;
                const cz = mz + a.nz * side * off;
                if (nearAnyOtherRoad(cx, cz, road.id, 1.35)) continue;
                const outX = a.nx * side;
                const outZ = a.nz * side;
                const cy = getTerrainHeight(cx, cz, mapData) + 0.02;
                curbItems.push({
                  x: cx,
                  y: cy,
                  z: cz,
                  rotY: Math.atan2(-outX, -outZ),
                  scale: 1,
                });
              }
            }
          }

          leafAccum += segLen;
          if (leafAccum >= 3.2 && leafItems.length < maxLeaves) {
            leafAccum = 0;
            for (const side of [-1, 1] as const) {
              if (hash1(ri * 71 + i * 11 + side) > 0.65) continue;
              const off = halfW - 0.35 - hash1(i * 19 + ri * 7 + side) * 0.9;
              const lx = mx + a.nx * side * off;
              const lz = mz + a.nz * side * off;
              const ly = getTerrainHeight(lx, lz, mapData) + 0.11;
              leafItems.push({
                x: lx,
                y: ly,
                z: lz,
                rotY: hash1(i * 41 + ri) * Math.PI * 2,
                scale: 0.75 + hash1(i * 29 + side) * 0.9,
              });
            }
          }
        }

        // 2. Towering Overarching Giant Trees (trunks strictly 6.2m–7.5m from road centerline, OUTSIDE curb & walls!)
        treeAccum += segLen;
        if (treeAccum >= nextTreeDist && trees.length < maxTrees) {
          treeAccum = 0;
          const r = hash1(ri * 97 + i * 13);
          nextTreeDist = 11.4 + r * 4.6;
          const offsetFromCenter = isTown
            ? 6.35 + hash1(ri * 41 + i * 7) * 1.15 // strictly 6.35..7.50m inside town (outside curb!)
            : Math.max(halfW + 1.3, 7.6 + hash1(ri * 41 + i * 7) * 1.8);
          const tx = mx + a.nx * treeSide * offsetFromCenter;
          const tz = mz + a.nz * treeSide * offsetFromCenter;

          if (
            !nearBridge(tx, tz) &&
            !nearMissionClearance(tx, tz, 1.5) &&
            !nearAnyOtherRoad(tx, tz, road.id, 2.4) &&
            !nearAnyBuilding(tx, tz, 5.6) &&
            !trees.some((e) => Math.hypot(e.x - tx, e.z - tz) < 7.5)
          ) {
            const ty = getTerrainHeight(tx, tz, mapData) - 0.18;
            const scale = 0.95 + hash1(ri * 53 + i * 19) * 0.38;
            const toRoadX = -a.nx * treeSide;
            const toRoadZ = -a.nz * treeSide;
            const yawJitter = (hash1(i * 23 + ri) - 0.5) * 0.28;
            const rotY = Math.atan2(toRoadX, toRoadZ) + yawJitter;
            trees.push({ x: tx, y: ty, z: tz, rotY, scale });
            tCols.push({ x: tx, z: tz, r: 0.65 * scale });
            addBushCluster(tx - toRoadX * 1.0, tz - toRoadZ * 1.0, 2, 1.6, true);
          }
          treeSide = treeSide === 1 ? -1 : 1;
        }

        // 3. Continuous Japanese Town Compound Walls (4.0m end-to-end — clean openings ONLY at intersections/POIs!)
        if (isTown) {
          wallAccum += segLen;
          if (wallAccum >= 3.96 && wallItems.length < maxWalls) {
            wallAccum = 0;
            for (const side of [-1, 1] as const) {
              const wallOff = halfW + 1.08;
              const wx = mx + a.nx * side * wallOff;
              const wz = mz + a.nz * side * wallOff;
              if (
                nearBridge(wx, wz) ||
                nearMissionClearance(wx, wz, 2.2) ||
                nearAnyOtherRoad(wx, wz, road.id, 3.2) ||
                nearAnyBuilding(wx, wz, 4.2) ||
                wallItems.some((e) => Math.hypot(e.x - wx, e.z - wz) < 3.45)
              ) {
                continue;
              }
              const wy = getTerrainHeight(wx, wz, mapData) - 0.06;
              wallItems.push({ x: wx, y: wy, z: wz, rotY: tangentRotX, scale: 1 });
              wCols.push({
                x: wx,
                z: wz,
                hx: 2.0,
                hz: 0.20,
                cosY: Math.cos(tangentRotX),
                sinY: Math.sin(tangentRotX),
              });

              // Dense overlapping hydrangea & dark-green shrub borders BOTH along AND behind wall base!
              const baseOff = halfW + 0.68;
              const bx = mx + a.nx * side * baseOff;
              const bz = mz + a.nz * side * baseOff;
              if (hash1(ri * 19 + i * 31 + side) > 0.18) {
                addBushCluster(bx, bz, 2, 1.25, false);
              }
              // Tall lush filler hedge peeking over behind the wall so bare lawn never shows
              const backOff = halfW + 2.35;
              const rbx = mx + a.nx * side * backOff;
              const rbz = mz + a.nz * side * backOff;
              if (hash1(ri * 37 + i * 13 + side) > 0.30) {
                addBushCluster(rbx, rbz, 2, 1.65, true);
              }

              // Lean vintage mamachari commuter bicycles neatly along selected walls
              const faceRoadX = -a.nx * side;
              const faceRoadZ = -a.nz * side;
              if (
                bikeItems.length < maxBikes &&
                hash1(ri * 83 + i * 29 + side * 17) > 0.88 &&
                !nearAnyOtherRoad(wx + faceRoadX * 0.55, wz + faceRoadZ * 0.55, road.id, 1.8)
              ) {
                bikeItems.push({
                  x: wx + faceRoadX * 0.48,
                  y: wy + 0.05,
                  z: wz + faceRoadZ * 0.48,
                  rotY: tangentRotX + (hash1(i * 11 + ri) - 0.5) * 0.24,
                  scale: 0.96 + hash1(i * 5) * 0.12,
                });
              }

              // Occasional terracotta potted plant clusters along wall corners & fronts
              if (
                potItems.length < maxPots &&
                hash1(ri * 61 + i * 43 + side * 9) > 0.84
              ) {
                potItems.push({
                  x: wx + faceRoadX * 0.52,
                  y: wy + 0.05,
                  z: wz + faceRoadZ * 0.52,
                  rotY: hash1(i * 17 + ri) * Math.PI * 2,
                  scale: 0.95 + hash1(i * 7 + side) * 0.30,
                });
              }
            }
          }

          // 4. Japanese Neighborhood Road Sign + Orange Convex Street Mirror near town intersections!
          if (i > 1 && i % 9 === 0 && signItems.length < maxSigns) {
            const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
            const sx = mx + a.nx * side * (halfW + 0.82);
            const sz = mz + a.nz * side * (halfW + 0.82);
            if (
              !nearBridge(sx, sz) &&
              !signItems.some((e) => Math.hypot(e.x - sx, e.z - sz) < 26)
            ) {
              const nearCross = sampledAll.some(
                (o) =>
                  o.road.id !== road.id &&
                  o.pts.some((op) => Math.hypot(sx - op.x, sz - op.z) < 15.5)
              );
              if (nearCross) {
                const faceX = -a.tx;
                const faceZ = -a.tz;
                signItems.push({
                  x: sx,
                  y: getTerrainHeight(sx, sz, mapData) - 0.04,
                  z: sz,
                  rotY: Math.atan2(faceX, faceZ),
                  scale: 1,
                });
              }
            }
          }
        }
      }
    }

    // 5. Tuck 6 Japanese glowing Drink Vending Machines beside shops & main street curb lines
    const vendSpots: Array<[number, number, number]> = [
      [-349.5, 224.0, Math.PI * 0.22], // Beside Roast & Pine Café
      [-240.0, 265.0, -Math.PI * 0.78], // Beside Valley Mart
      [-144.0, 355.0, Math.PI * 0.22], // Beside Gas & Rest Stop
      [-308.0, 240.0, Math.PI * 0.72], // Near central town plaza
      [-382.0, 198.0, -Math.PI * 0.28], // Approach street near spawn
      [-334.0, 232.0, Math.PI * 0.22], // Right-side curb next to veranda homes
    ];
    for (const [vx, vz, vrot] of vendSpots) {
      if (nearAnyOtherRoad(vx, vz, "", 0.8)) continue;
      vendItems.push({
        x: vx,
        y: getTerrainHeight(vx, vz, mapData) - 0.04,
        z: vz,
        rotY: vrot,
        scale: 1.04,
      });
    }

    // Extra dense framing clusters on open lawns beside veranda houses along the main town street
    const lawnClusters: Array<[number, number, number]> = [
      [-328.0, 226.0, 0.38],
      [-318.0, 219.0, 0.38],
      [-282.0, 246.0, -0.58],
      [-270.0, 254.0, -0.58],
    ];
    for (const [lx, lz, lrot] of lawnClusters) {
      const ly = getTerrainHeight(lx, lz, mapData) - 0.05;
      addBushCluster(lx, lz, 4, 2.3, true);
      if (wallItems.length < maxWalls && !wallItems.some((w) => Math.hypot(w.x - lx, w.z - lz) < 3.4) && !nearAnyOtherRoad(lx, lz, "", 2.0)) {
        wallItems.push({ x: lx, y: ly, z: lz, rotY: lrot, scale: 1 });
        wCols.push({ x: lx, z: lz, hx: 2.0, hz: 0.2, cosY: Math.cos(lrot), sinY: Math.sin(lrot) });
      }
      if (bikeItems.length < maxBikes && !nearAnyOtherRoad(lx + 0.8, lz + 0.5, "", 1.5)) {
        bikeItems.push({ x: lx + 0.8, y: ly + 0.05, z: lz + 0.5, rotY: lrot + 0.12, scale: 1 });
      }
      if (potItems.length < maxPots && !nearAnyOtherRoad(lx - 0.7, lz + 0.4, "", 1.4)) {
        potItems.push({ x: lx - 0.7, y: ly + 0.05, z: lz + 0.4, rotY: lrot, scale: 1.12 });
      }
    }

    // Extra potted plants framing Café, Valley Mart & selected town house porches
    for (let bi = 0; bi < buildings.length; bi += 2) {
      const b = buildings[bi];
      const cs = Math.cos(b.rotY);
      const sn = Math.sin(b.rotY);
      const cx = b.x + cs * 3.8 + sn * 3.4;
      const cz = b.z - sn * 3.8 + cs * 3.4;
      addBushCluster(cx, cz, 2, 1.35, false);
      if (potItems.length < maxPots) {
        potItems.push({
          x: b.x + sn * 4.4,
          y: getTerrainHeight(b.x + sn * 4.4, b.z + cs * 4.4, mapData) - 0.04,
          z: b.z + cs * 4.4,
          rotY: b.rotY,
          scale: 1.05,
        });
      }
    }

    const lamps = mapData.streetlamps ?? [];
    for (let li = 0; li < lamps.length; li++) {
      const l = lamps[li];
      if (Math.hypot(l.x - TOWN_KOMOREBI_CENTER_X, l.z - TOWN_KOMOREBI_CENTER_Z) < 190) {
        addBushCluster(l.x + 1.0, l.z + 0.8, 1, 0.9, false);
      }
    }

    return {
      giantTrees: trees,
      hydrangeas: bushes,
      walls: wallItems,
      curbs: curbItems,
      vendingMachines: vendItems,
      bicycles: bikeItems,
      roadSigns: signItems,
      pottedPlants: potItems,
      fallenLeaves: leafItems,
      trunkColliders: tCols,
      wallColliders: wCols,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapData.roads, mapData.buildings, mapData.streetlamps, mapData.pois, terrainVersion]);

  useEffect(() => {
    const unregTrunks = registerCircleObstacles("town-giant-trunks", trunkColliders);
    const unregWalls = registerBoxObstacles("town-jp-walls", wallColliders);
    return () => {
      unregTrunks();
      unregWalls();
    };
  }, [trunkColliders, wallColliders]);

  return (
    <CorridorBoundary>
      <Suspense fallback={null}>
        <InstancedTownAsset modelPath={GIANT_TREE_MODEL_PATH} items={giantTrees} mode="giantTree" castShadow receiveShadow />
        <InstancedTownAsset modelPath={HYDRANGEA_MODEL_PATH} items={hydrangeas} mode="hydrangea" castShadow={!IS_MOBILE_GPU} receiveShadow />
        <InstancedTownAsset modelPath={JP_WALL_MODEL_PATH} items={walls} mode="wall" castShadow={!IS_MOBILE_GPU} receiveShadow />
        <InstancedTownAsset modelPath={STONE_CURB_MODEL_PATH} items={curbs} mode="curb" castShadow={false} receiveShadow />
        <InstancedTownAsset modelPath={VENDING_MODEL_PATH} items={vendingMachines} mode="vending" castShadow={!IS_MOBILE_GPU} receiveShadow />
        <InstancedTownAsset modelPath={BICYCLE_MODEL_PATH} items={bicycles} mode="prop" castShadow={false} receiveShadow />
        <InstancedTownAsset modelPath={ROAD_SIGN_MODEL_PATH} items={roadSigns} mode="prop" castShadow={!IS_MOBILE_GPU} receiveShadow />
        <InstancedTownAsset modelPath={POTTED_PLANTS_MODEL_PATH} items={pottedPlants} mode="prop" castShadow={false} receiveShadow />
        <FallenCurbLeaves items={fallenLeaves} />
      </Suspense>
    </CorridorBoundary>
  );
}

useGLTF.preload(GIANT_TREE_MODEL_PATH, true);
useGLTF.preload(HYDRANGEA_MODEL_PATH, true);
useGLTF.preload(JP_WALL_MODEL_PATH, true);
useGLTF.preload(STONE_CURB_MODEL_PATH, true);
useGLTF.preload(VENDING_MODEL_PATH, true);
useGLTF.preload(BICYCLE_MODEL_PATH, true);
useGLTF.preload(ROAD_SIGN_MODEL_PATH, true);
useGLTF.preload(POTTED_PLANTS_MODEL_PATH, true);
