import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  useAsphaltPBR,
  useSandPBR,
} from "../hooks/usePBRTextures";
import { getThrottleInput } from "../store/boatInput";
import { carPhysics } from "../store/hubState";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import { registerDrivableMesh } from "./colliderRegistry";
import {
  KOMOREBI_GLSL_HELPERS,
  KOMOREBI_TIME_UNIFORM,
  TOWN_KOMOREBI_CENTER_X,
  TOWN_KOMOREBI_CENTER_Z,
} from "./komorebiShader";
import { getRawTerrainHeight, getTerrainHeight, sampleRoadSpline } from "./terrainUtils";
import type { ForestMapData, RoadDef, RoadSurface } from "./terrainUtils";
import {
  WETNESS_UNIFORM,
  WET_CAR_BRAKE_UNIFORM,
  WET_CAR_FWD_UNIFORM,
  WET_CAR_POS_UNIFORM,
  WET_ROAD_GLSL_HELPERS,
  WET_SUN_DIR_UNIFORM,
  WET_TIME_UNIFORM,
} from "./wetRoadShader";

export const GUARDRAIL_MODEL_PATH = "/models/guardrail_coastal.glb";
export const UTILITY_POLE_MODEL_PATH = "/models/utility_pole.glb";

class RoadAssetBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Crisp transparent overlay ribbon with painted white side lines, subtle worn
 * center markings, and soft warm dirt/grass edge shoulder blending layered
 * cleanly over asphalt_anime_diff.webp!
 */
function createLaneOverlayTexture(kind: "asphalt_yellow" | "alpine_tarmac"): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // Wide dusty beige-tan gravel shoulder transition (#9e937c) fading organically over outer 12%
    const leftGrad = ctx.createLinearGradient(0, 0, 32, 0);
    leftGrad.addColorStop(0, "rgba(158, 147, 124, 0.90)");
    leftGrad.addColorStop(0.50, "rgba(148, 136, 112, 0.42)");
    leftGrad.addColorStop(1, "rgba(148, 136, 112, 0)");
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 0, 32, h);

    const rightGrad = ctx.createLinearGradient(w, 0, w - 32, 0);
    rightGrad.addColorStop(0, "rgba(158, 147, 124, 0.90)");
    rightGrad.addColorStop(0.50, "rgba(148, 136, 112, 0.42)");
    rightGrad.addColorStop(1, "rgba(148, 136, 112, 0)");
    ctx.fillStyle = rightGrad;
    ctx.fillRect(w - 32, 0, 32, h);

    if (kind === "asphalt_yellow") {
      // Rough, faded painted white edge lines (hand-painted worn anime edges!)
      for (let y = 0; y < h; y += 16) {
        const wearL = 0.42 + (((y * 13) % 11) / 28);
        const wearR = 0.40 + (((y * 19) % 11) / 28);
        ctx.fillStyle = `rgba(232, 234, 224, ${Math.min(0.72, wearL).toFixed(2)})`;
        ctx.fillRect(20 + ((y * 7) % 3) - 1, y, 5.2, 14);
        ctx.fillStyle = `rgba(232, 234, 224, ${Math.min(0.72, wearR).toFixed(2)})`;
        ctx.fillRect(w - 25.2 + ((y * 11) % 3) - 1, y, 5.2, 14);
      }

      // Muted painted ochre-gold centerlines (#d9aa43) — warm Ghibli feel, zero neon yellow!
      ctx.fillStyle = "#d9aa43";
      for (let y = 0; y < h; y += 64) {
        const wear = 0.62 + (((y * 17) % 10) / 32);
        ctx.globalAlpha = Math.min(0.84, wear);
        ctx.fillRect(w / 2 - 4.8, y + 3, 3.0, 56);
        ctx.fillRect(w / 2 + 1.8, y + 2, 3.0, 58);
      }
      ctx.globalAlpha = 1;
    } else {
      // Alpine mountain tarmac: softened white edge lines + worn dashed center line
      ctx.fillStyle = "rgba(238, 240, 236, 0.74)";
      ctx.fillRect(18, 0, 5.5, h);
      ctx.fillRect(w - 23.5, 0, 5.5, h);

      ctx.fillStyle = "rgba(236, 238, 232, 0.58)";
      for (let y = 12; y < h; y += 128) {
        ctx.fillRect(w / 2 - 2.5, y, 5, 56);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createChevronSignTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#facc15";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 22;
    ctx.lineCap = "square";
    ctx.beginPath();
    ctx.moveTo(26, 16);
    ctx.lineTo(86, 64);
    ctx.lineTo(26, 112);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Clear bridge openings carved out of road ribbons so real timber arch decks & curved ribs
// show cleanly with ZERO grey asphalt hanging through the arch span and ZERO gap at either end!
const BRIDGE_DECK_OPENINGS: ReadonlyArray<{ roadId: string; x: number; z: number; halfSpan: number }> = [
  { roadId: "main-highway", x: -159.33, z: 169.22, halfSpan: 11.4 },
  { roadId: "west-mountain-trail", x: -455.0, z: 45.0, halfSpan: 8.6 },
];

function isPointInsideBridgeOpening(roadId: string, x: number, z: number): boolean {
  for (let i = 0; i < BRIDGE_DECK_OPENINGS.length; i++) {
    const o = BRIDGE_DECK_OPENINGS[i];
    if (o.roadId === roadId && Math.hypot(x - o.x, z - o.z) < o.halfSpan) return true;
  }
  return false;
}

function buildRoadRibbon(road: RoadDef, mapData: ForestMapData, extraHalfWidth = 0): THREE.BufferGeometry {
  const pts = sampleRoadSpline(road, 2.5);
  const n = pts.length;
  // Deepened skirt (1.4m) keeps EVERY road edge anchored cleanly into steep hills with zero slivers!
  const positions = new Float32Array(n * 4 * 3);
  const uvs = new Float32Array(n * 4 * 2);
  const indices: number[] = [];
  const half = road.width / 2 + extraHalfWidth;
  const skirtDrop = 1.4;
  // Layer separation: gravel sits slightly under asphalt so dirt trails tuck smoothly at junctions!
  const surfLift = road.surface === "gravel" ? 0.02 : 0.045;
  let dist = 0;

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (i > 0) {
      const prev = pts[i - 1];
      dist += Math.hypot(p.x - prev.x, p.z - prev.z);
    }
    const lx = p.x - p.nx * half;
    const lz = p.z - p.nz * half;
    const rx = p.x + p.nx * half;
    const rz = p.z + p.nz * half;
    const y = Math.max(p.y, getRawTerrainHeight(p.x, p.z, mapData)) + surfLift;

    const vBase = i * 12;
    positions[vBase] = lx;      positions[vBase + 1] = y - skirtDrop; positions[vBase + 2] = lz;
    positions[vBase + 3] = lx;  positions[vBase + 4] = y;             positions[vBase + 5] = lz;
    positions[vBase + 6] = rx;  positions[vBase + 7] = y;             positions[vBase + 8] = rz;
    positions[vBase + 9] = rx;  positions[vBase + 10] = y - skirtDrop; positions[vBase + 11] = rz;

    const uBase = i * 8;
    const v = dist / 9.5;
    uvs[uBase] = 0;     uvs[uBase + 1] = v;
    uvs[uBase + 2] = 0; uvs[uBase + 3] = v;
    uvs[uBase + 4] = 1; uvs[uBase + 5] = v;
    uvs[uBase + 6] = 1; uvs[uBase + 7] = v;

    if (i < n - 1) {
      const mx = (p.x + pts[i + 1].x) * 0.5;
      const mz = (p.z + pts[i + 1].z) * 0.5;
      if (isPointInsideBridgeOpening(road.id, mx, mz)) continue;
      const r0 = i * 4;
      const r1 = (i + 1) * 4;
      // Left skirt
      indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
      // Road top surface
      indices.push(r0 + 1, r0 + 2, r1 + 1, r0 + 2, r1 + 2, r1 + 1);
      // Right skirt
      indices.push(r0 + 2, r0 + 3, r1 + 2, r0 + 3, r1 + 3, r1 + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a terrain-conforming draped junction pad with downward edge skirt so intersections
 * on hillsides NEVER float as flat grey pancakes or get cut in half by green slopes!
 */
function buildJunctionPadGeometry(
  cx: number,
  cz: number,
  radius: number,
  centerY: number,
  mapData: ForestMapData
): THREE.BufferGeometry {
  const segs = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Vertex 0: center hub
  positions.push(cx, centerY, cz);
  uvs.push(0.5, 0.5);

  // Outer top ring (1..segs) & downward skirt ring (segs+1..2*segs)
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const vx = cx + Math.cos(a) * radius;
    const vz = cz + Math.sin(a) * radius;
    const ty = getRawTerrainHeight(vx, vz, mapData) + 0.032;
    // Blend smoothly between terrain rim and center plane so intersections sit dead-flush!
    const y = THREE.MathUtils.lerp(centerY, ty, 0.85);
    positions.push(vx, y, vz);
    uvs.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
  }
  for (let i = 0; i < segs; i++) {
    const topIdx = 1 + i;
    const vx = positions[topIdx * 3];
    const vy = positions[topIdx * 3 + 1];
    const vz = positions[topIdx * 3 + 2];
    positions.push(vx, vy - 0.95, vz);
    uvs.push(uvs[topIdx * 2], uvs[topIdx * 2 + 1]);
  }

  for (let i = 0; i < segs; i++) {
    const ni = (i + 1) % segs;
    const t0 = 1 + i;
    const t1 = 1 + ni;
    const s0 = 1 + segs + i;
    const s1 = 1 + segs + ni;
    // Top fan (CCW facing +Y)
    indices.push(0, t1, t0);
    // Skirt band facing outward
    indices.push(t0, t1, s1, t0, s1, s0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface Placement {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale?: number;
}

interface EdgeSegment {
  x: number;
  y: number;
  z: number;
  rotY: number;
  len: number;
}

function lerpNightUniform(mat: THREE.MeshStandardMaterial | null, targetN: number, dt: number): void {
  if (!mat || !mat.userData.isNightU) return;
  mat.userData.isNightU.value += (targetN - mat.userData.isNightU.value) * (1 - Math.exp(-3.0 * dt));
}

function updateRoadPropMaterials(
  lampMats: THREE.MeshStandardMaterial[],
  metalMats: THREE.MeshStandardMaterial[],
  delta: number
): void {
  const st = useBoatStore.getState();
  const dt = Math.min(delta, 0.05);
  const a = 1 - Math.exp(-4.0 * dt);
  if (lampMats.length > 0) {
    const tod = st.timeOfDay;
    const wet = WETNESS_UNIFORM.value;
    const target = tod === "night" ? 1.85 : tod === "sunset" ? 1.35 : 0.05 + wet * 0.72;
    for (const m of lampMats) {
      m.emissiveIntensity += (target - m.emissiveIntensity) * a;
    }
  }
  if (metalMats.length > 0) {
    const w = WETNESS_UNIFORM.value;
    for (const m of metalMats) {
      m.roughness = 0.58 - w * 0.34;
      m.envMapIntensity = 0.45 + w * 0.95;
    }
  }
}

/**
 * Multi-part instanced GLB prop renderer tailored for roadside guardrails & utility poles.
 */
function InstancedRoadGLB({
  modelPath,
  items,
  castShadow = !IS_MOBILE_GPU,
  receiveShadow = true,
}: {
  modelPath: string;
  items: Placement[];
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const gltf = useGLTF(modelPath, true);
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const lampMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const metalMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  const parts = useMemo(() => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const out: Array<{ key: string; geo: THREE.BufferGeometry; mat: THREE.Material }> = [];
    let idx = 0;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const m = rawMats[0];
      if (!m) return;
      const g = obj.geometry.clone();
      g.applyMatrix4(obj.matrixWorld);
      g.computeBoundingSphere();
      const mat = m.clone();
      const std = mat as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial) {
        const mn = std.name.toLowerCase();
        if (mn.includes("lamp_glow") || mn.includes("bulb")) {
          std.emissive.set("#ffd194");
          std.toneMapped = true;
        }
      }
      out.push({ key: `${obj.uuid}-${idx++}`, geo: g, mat });
    });
    return out;
  }, [gltf.scene]);

  useEffect(() => {
    const lamps: THREE.MeshStandardMaterial[] = [];
    const metals: THREE.MeshStandardMaterial[] = [];
    for (const p of parts) {
      const std = p.mat as THREE.MeshStandardMaterial;
      if (!std.isMeshStandardMaterial) continue;
      const mn = std.name.toLowerCase();
      if (mn.includes("lamp_glow") || mn.includes("bulb")) {
        lamps.push(std);
      } else if (modelPath.includes("guardrail")) {
        metals.push(std);
      }
    }
    lampMatsRef.current = lamps;
    metalMatsRef.current = metals;
    return () => {
      lampMatsRef.current = [];
      metalMatsRef.current = [];
      for (const p of parts) {
        p.geo.dispose();
        p.mat.dispose();
      }
    };
  }, [parts, modelPath]);

  useFrame((_, delta) => {
    updateRoadPropMaterials(lampMatsRef.current, metalMatsRef.current, delta);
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
        dummy.scale.setScalar(it.scale ?? 1);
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
 * Single-draw-call sagging dark catenary power lines connecting consecutive utility poles.
 */
function PowerLines({ poles }: { poles: Placement[] }) {
  const geo = useMemo(() => {
    const segs = 10;
    const verts: number[] = [];

    const addCatenary = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      sagFactor: number
    ) => {
      const dist = Math.hypot(bx - ax, bz - az);
      const sagMax = Math.min(2.3, dist * sagFactor);
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        const sag0 = Math.sin(t0 * Math.PI) * sagMax;
        const sag1 = Math.sin(t1 * Math.PI) * sagMax;
        verts.push(
          ax + (bx - ax) * t0,
          ay + (by - ay) * t0 - sag0,
          az + (bz - az) * t0,
          ax + (bx - ax) * t1,
          ay + (by - ay) * t1 - sag1,
          az + (bz - az) * t1
        );
      }
    };

    for (let i = 0; i < poles.length; i++) {
      const a = poles[i];
      if (i < poles.length - 1) {
        const b = poles[i + 1];
        const dist = Math.hypot(b.x - a.x, b.z - a.z);
        if (dist <= 62 && dist >= 6) {
          // 3 parallel sagging high-voltage wires along consecutive poles
          for (const wireOff of [-0.72, 0.0, 0.72] as const) {
            const ax = a.x + Math.sin(a.rotY) * wireOff;
            const az = a.z + Math.cos(a.rotY) * wireOff;
            const bx = b.x + Math.sin(b.rotY) * wireOff;
            const bz = b.z + Math.cos(b.rotY) * wireOff;
            addCatenary(ax, a.y + 7.55, az, bx, b.y + 7.55, bz, wireOff === 0 ? 0.036 : 0.044);
          }
        }
      }

      // Crisscrossing overhead Japanese town service-drop cables across streets!
      const inTown =
        Math.hypot(a.x - TOWN_KOMOREBI_CENTER_X, a.z - TOWN_KOMOREBI_CENTER_Z) < 185;
      if (inTown && i % 2 === 0) {
        let bestJ = -1;
        let bestD = 32;
        for (let j = i + 2; j < poles.length; j++) {
          const b = poles[j];
          const d = Math.hypot(b.x - a.x, b.z - a.z);
          if (d > 11 && d < bestD) {
            bestD = d;
            bestJ = j;
          }
        }
        if (bestJ >= 0) {
          const b = poles[bestJ];
          addCatenary(a.x, a.y + 6.95, a.z, b.x, b.y + 6.85, b.z, 0.052);
          addCatenary(a.x, a.y + 6.35, a.z, b.x, b.y + 6.25, b.z, 0.058);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    return g;
  }, [poles]);

  useEffect(() => () => geo.dispose(), [geo]);

  if (poles.length < 2) return null;

  return (
    <lineSegments geometry={geo}>
      <lineBasicMaterial color="#1a202c" transparent opacity={0.82} />
    </lineSegments>
  );
}

function buildGhibliAsphaltMaterial(
  map: THREE.Texture,
  polygonOffsetFactor: number,
  cacheKey: string
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: "#c5ccd8",
    map,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor,
    polygonOffsetUnits: polygonOffsetFactor,
  });
  const isNightU = { value: 0 };
  m.userData.isNightU = isNightU;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uIsNight = isNightU;
    shader.uniforms.uKomTime = KOMOREBI_TIME_UNIFORM;
    shader.uniforms.uWetness = WETNESS_UNIFORM;
    shader.uniforms.uWetTime = WET_TIME_UNIFORM;
    shader.uniforms.uCarPos = WET_CAR_POS_UNIFORM;
    shader.uniforms.uCarFwd = WET_CAR_FWD_UNIFORM;
    shader.uniforms.uCarBrake = WET_CAR_BRAKE_UNIFORM;
    shader.uniforms.uSunDir = WET_SUN_DIR_UNIFORM;

    shader.vertexShader =
      `varying vec3 vRoadWorldPos;\n` +
      shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader =
      `varying vec3 vRoadWorldPos;
      uniform float uIsNight;
      uniform float uKomTime;
      uniform float uWetness;
      uniform float uWetTime;
      uniform vec3 uCarPos;
      uniform vec3 uCarFwd;
      uniform float uCarBrake;
      uniform vec3 uSunDir;
      ${KOMOREBI_GLSL_HELPERS}
      ${WET_ROAD_GLSL_HELPERS}\n` +
      shader.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        float rSunLum = dot(reflectedLight.directDiffuse, vec3(0.333));
        float rShadow = 1.0 - smoothstep(0.05, 0.24, rSunLum);
        vec3 coolSlate = vec3(0.024, 0.058, 0.112); // linear ~ #2b445e
        float rDayW = (1.0 - uIsNight) * rShadow;
        reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, coolSlate * 2.2, rDayW * 0.72);

        // Animated Komorebi dappled leaf shadows across town streets (HIGH & LITE modes!)
        float townFade = 1.0 - smoothstep(155.0, 225.0, length(vRoadWorldPos.xz - vec2(${TOWN_KOMOREBI_CENTER_X.toFixed(1)}, ${TOWN_KOMOREBI_CENTER_Z.toFixed(1)})));
        float komLit = computeKomorebiLight(vRoadWorldPos.xz, uKomTime);
        vec3 komShade = vec3(0.034, 0.074, 0.148);
        vec3 komSun   = vec3(0.880, 0.790, 0.576);
        float kMask = townFade * (1.0 - uIsNight) * (1.0 - rShadow * 0.65) * (1.0 - uWetness * 0.48);
        vec3 komMod = mix(komShade * 1.92, komSun * 1.32, komLit);
        reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, reflectedLight.directDiffuse * komMod, kMask * 0.86);
        reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, komShade * 1.55, kMask * (1.0 - komLit) * 0.70);

        // Wet Asphalt darkening + multi-octave puddle mask + vivid amber/crimson evening reflections!
        if (uWetness > 0.01) {
          float pNoise = wetFbm(vRoadWorldPos.xz * 0.095 + vec2(2.4, -5.1));
          float pDetail = wetNoise(vRoadWorldPos.xz * 0.28 + vec2(-1.7, 3.6));
          float puddleMask = smoothstep(0.38, 0.60, pNoise * 0.74 + pDetail * 0.26) * uWetness;

          vec3 wetDark = vec3(0.026, 0.036, 0.054);
          float dampMix = uWetness * (0.48 + puddleMask * 0.34);
          reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, wetDark * 1.9, dampMix * 0.68);
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, wetDark * 1.4, dampMix * 0.55);

          vec3 vDirW = normalize(cameraPosition - vRoadWorldPos);
          float fresnel = pow(1.0 - clamp(vDirW.y, 0.0, 1.0), 2.2) * 0.62 + 0.38;
          vec3 reflCol = computeAnimeWetReflection(
            vRoadWorldPos, vDirW, uSunDir,
            uCarPos, uCarFwd, uCarBrake,
            uIsNight, uWetTime, puddleMask
          );
          float eveningBoost = 1.0 + uIsNight * 0.32;
          float reflAmt = clamp((puddleMask * fresnel * 0.92 + uWetness * 0.18 * fresnel) * eveningBoost, 0.0, 0.90);
          reflectedLight.directSpecular = mix(reflectedLight.directSpecular, reflCol, reflAmt);
          reflectedLight.directDiffuse *= (1.0 - reflAmt * 0.32);
        }`
      );
  };
  m.customProgramCacheKey = () => cacheKey;
  return m;
}

function RoadMesh({
  road,
  asphaltOverlay,
  tarmacOverlay,
}: {
  road: RoadDef;
  asphaltOverlay: THREE.CanvasTexture;
  tarmacOverlay: THREE.CanvasTexture;
}) {
  const asphaltPBR = useAsphaltPBR(1, 1);
  const sandPBR = useSandPBR(1, 1);
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const roadMeshRef = useRef<THREE.Mesh>(null);

  const geo = useMemo(
    () => buildRoadRibbon(road, mapData, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [road, terrainVersion]
  );
  // Subtle 0.35m dusty warm-beige dirt edge strip hugging both outer asphalt borders!
  const shoulderGeo = useMemo(
    () => buildRoadRibbon(road, mapData, 0.35),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [road, terrainVersion]
  );
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => shoulderGeo.dispose(), [shoulderGeo]);
  // Register real road ribbon mesh with the wheel-raycast ColliderRegistry
  useEffect(() => registerDrivableMesh(roadMeshRef.current, "road"), [geo]);

  const surface: RoadSurface = road.surface;
  const isGravel = surface === "gravel";
  const overlayTex = surface === "asphalt_yellow" ? asphaltOverlay : tarmacOverlay;

  const roadMat = useMemo(() => {
    if (isGravel) {
      return new THREE.MeshStandardMaterial({
        color: "#e6d2b5",
        map: sandPBR.map,
        roughness: 0.92,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
    }
    return buildGhibliAsphaltMaterial(asphaltPBR.map, -3, "ghibli-road-komorebi-wet-v5");
  }, [isGravel, sandPBR.map, asphaltPBR.map]);

  useEffect(() => {
    matRef.current = roadMat;
    return () => {
      matRef.current = null;
      roadMat.dispose();
    };
  }, [roadMat]);

  useFrame((_, delta) => {
    const m = matRef.current;
    if (!m) return;
    const st = useBoatStore.getState();
    const raining = st.isRaining;
    const alpha = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    const dryR = road.surface === "gravel" ? 0.92 : 0.85;
    const wetR = road.surface === "gravel" ? 0.5 : 0.34;
    const targetR = raining ? wetR : dryR;
    const targetEnv = raining ? 1.15 : 0.65;
    m.roughness += (targetR - m.roughness) * alpha;
    m.envMapIntensity += (targetEnv - m.envMapIntensity) * alpha;
    if (m.userData.isNightU) {
      const targetN = st.timeOfDay === "night" ? 1.0 : st.timeOfDay === "sunset" ? 0.52 : 0.0;
      m.userData.isNightU.value += (targetN - m.userData.isNightU.value) * (1 - Math.exp(-3.0 * Math.min(delta, 0.05)));
    }
  });

  return (
    <group>
      {!isGravel && (
        <mesh geometry={shoulderGeo} position={[0, -0.015, 0]} receiveShadow>
          <meshStandardMaterial
            color="#7d735e"
            roughness={0.96}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      <mesh ref={roadMeshRef} geometry={geo} material={roadMat} receiveShadow />
      {!isGravel && (
        <mesh geometry={geo} receiveShadow>
          <meshStandardMaterial
            map={overlayTex}
            transparent
            depthWrite={false}
            roughness={0.86}
            polygonOffset
            polygonOffsetFactor={-5}
            polygonOffsetUnits={-5}
          />
        </mesh>
      )}
    </group>
  );
}

/**
 * Generates smooth spline road ribbons (crisp painted white side lines, subtle
 * worn center markings, soft edge blend), instanced coastal guardrails
 * (/models/guardrail_coastal.glb), instanced utility poles (/models/utility_pole.glb)
 * with sagging catenary power lines, stone retaining walls & curve chevrons.
 */
export default function RoadSystem({ roads }: { roads: RoadDef[] }) {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const asphaltPadPBR = useAsphaltPBR(2, 2);
  const junctionMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const junctionMat = useMemo(
    () => buildGhibliAsphaltMaterial(asphaltPadPBR.map, -3, "ghibli-road-komorebi-wet-junc-v5"),
    [asphaltPadPBR.map]
  );
  useEffect(() => {
    junctionMatRef.current = junctionMat;
    return () => {
      junctionMatRef.current = null;
      junctionMat.dispose();
    };
  }, [junctionMat]);
  const asphaltOverlay = useMemo(() => createLaneOverlayTexture("asphalt_yellow"), []);
  const tarmacOverlay = useMemo(() => createLaneOverlayTexture("alpine_tarmac"), []);
  const chevronMap = useMemo(() => createChevronSignTexture(), []);

  // Smoothly animate global DRY <-> WET uniforms (zero frame hitch!)
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const st = useBoatStore.getState();
    const targetWet = st.isRaining ? 1.0 : 0.0;
    WETNESS_UNIFORM.value += (targetWet - WETNESS_UNIFORM.value) * (1 - Math.exp(-2.8 * dt));
    WET_TIME_UNIFORM.value = state.clock.elapsedTime;
    WET_CAR_POS_UNIFORM.value.set(carPhysics.x, carPhysics.y, carPhysics.z);
    WET_CAR_FWD_UNIFORM.value.set(-Math.sin(carPhysics.rotY), 0, -Math.cos(carPhysics.rotY));
    const braking = getThrottleInput() < -0.1 && carPhysics.speed > 0.4;
    WET_CAR_BRAKE_UNIFORM.value += ((braking ? 1.0 : 0.0) - WET_CAR_BRAKE_UNIFORM.value) * (1 - Math.exp(-8 * dt));
    if (st.timeOfDay === "sunset") {
      WET_SUN_DIR_UNIFORM.value.set(64, 34, -88).normalize();
    } else if (st.timeOfDay === "night") {
      WET_SUN_DIR_UNIFORM.value.set(-28, 40, -90).normalize();
    } else {
      WET_SUN_DIR_UNIFORM.value.set(-68, 48, 34).normalize();
    }
    const targetN = st.timeOfDay === "night" ? 1.0 : st.timeOfDay === "sunset" ? 0.52 : 0.0;
    lerpNightUniform(junctionMatRef.current, targetN, dt);
  });

  useEffect(() => {
    return () => {
      asphaltOverlay.dispose();
      tarmacOverlay.dispose();
      chevronMap.dispose();
    };
  }, [asphaltOverlay, tarmacOverlay, chevronMap]);

  const { guardrails, poles, stoneWalls, chevrons, junctions } = useMemo(() => {
    const gr: Placement[] = [];
    const pl: Placement[] = [];
    const sw: EdgeSegment[] = [];
    const ch: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    const junc: Array<{ x: number; y: number; z: number; r: number }> = [];

    const allSampled = roads.map((road) => ({
      road,
      pts: sampleRoadSpline(road, 4.0), // Exact 4.0m spacing matches guardrail_coastal.glb X-length!
    }));

    const hitsBridge = (x: number, z: number): boolean =>
      Math.hypot(x + 159.1, z - 168.8) < 20 ||
      Math.hypot(x + 455.0, z - 45.0) < 16 ||
      Math.hypot(x - 465.2, z + 97.2) < 25;

    const hitsAnyOtherRoad = (x: number, z: number, ownerIdx: number): boolean => {
      if (hitsBridge(x, z)) return true;
      for (let oi = 0; oi < allSampled.length; oi++) {
        if (oi === ownerIdx) continue;
        const other = allSampled[oi];
        const minClear = other.road.width * 0.68 + 5.2;
        for (let k = 0; k < other.pts.length; k++) {
          const op = other.pts[k];
          if (Math.hypot(x - op.x, z - op.z) < minClear) return true;
        }
      }
      return false;
    };

    // Hide coastal-road's east-side W-beam guardrail along Umihama Seaside Promenade
    // (Z = -66..+124) where our crisp white-and-blue Japanese picket railing already sits!
    const inPromenadeGuardrailZone = (roadId: string, x: number, z: number, roadMidX: number) =>
      roadId === "coastal-road" && z >= -66 && z <= 124 && x > roadMidX;

    for (let a = 0; a < allSampled.length; a++) {
      for (let b = a + 1; b < allSampled.length; b++) {
        const ga = allSampled[a];
        const gb = allSampled[b];
        // Skip gravel-only intersections so grey asphalt discs never drop onto dirt trails
        if (ga.road.surface === "gravel" && gb.road.surface === "gravel") continue;
        for (let i = 0; i < ga.pts.length; i += 2) {
          const pa = ga.pts[i];
          for (let j = 0; j < gb.pts.length; j += 2) {
            const pb = gb.pts[j];
            if (Math.hypot(pa.x - pb.x, pa.z - pb.z) < 7.5) {
              const mx = (pa.x + pb.x) / 2;
              const mz = (pa.z + pb.z) / 2;
              if (!junc.some((existing) => Math.hypot(existing.x - mx, existing.z - mz) < 16)) {
                const rad = Math.max(ga.road.width, gb.road.width) * 0.56 + 0.6;
                const cy = Math.max((pa.y + pb.y) / 2, getRawTerrainHeight(mx, mz, mapData)) + 0.032;
                junc.push({
                  x: mx,
                  y: cy,
                  z: mz,
                  r: rad,
                });
              }
            }
          }
        }
      }
    }

    for (let rIdx = 0; rIdx < allSampled.length; rIdx++) {
      const { road, pts } = allSampled[rIdx];
      const off = road.width / 2 + 0.58;
      const isPoleRoad =
        road.id.includes("coastal") ||
        road.id.includes("town") ||
        road.id.includes("main");

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const midX = (a.x + b.x) / 2;
        const midZ = (a.z + b.z) / 2;
        const midY = Math.max((a.y + b.y) / 2, getRawTerrainHeight(midX, midZ, mapData));
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz) + 0.12;
        const rotZ = Math.atan2(dx, dz);
        // guardrail_coastal.glb spans 4.0m along local +X axis -> rotY = atan2(-dz, dx)
        const rotX = Math.atan2(-dz, dx);

        const lx = midX - a.nx * off;
        const lz = midZ - a.nz * off;
        if (!hitsAnyOtherRoad(lx, lz, rIdx) && !inPromenadeGuardrailZone(road.id, lx, lz, midX)) {
          if (road.leftEdge === "guardrail") {
            gr.push({ x: lx, y: midY - 0.04, z: lz, rotY: rotX });
          } else if (road.leftEdge === "stone_wall") {
            sw.push({
              x: midX - a.nx * (off + 0.15),
              y: midY + 0.58,
              z: midZ - a.nz * (off + 0.15),
              rotY: rotZ,
              len: segLen,
            });
          }
        }

        const rx = midX + a.nx * off;
        const rz = midZ + a.nz * off;
        if (!hitsAnyOtherRoad(rx, rz, rIdx) && !inPromenadeGuardrailZone(road.id, rx, rz, midX)) {
          if (road.rightEdge === "guardrail") {
            gr.push({ x: rx, y: midY - 0.04, z: rz, rotY: rotX + Math.PI });
          } else if (road.rightEdge === "stone_wall") {
            sw.push({
              x: midX + a.nx * (off + 0.15),
              y: midY + 0.58,
              z: midZ + a.nz * (off + 0.15),
              rotY: rotZ,
              len: segLen,
            });
          }
        }

        // Line town streets densely (~20m spacing) & coastal stretches (~40m spacing) with utility poles
        const isTownRoad = road.id.startsWith("town-");
        const poleStep = isTownRoad ? 5 : 10; // 5 * 4m = 20m inside town!
        const poleCap = IS_MOBILE_GPU ? 68 : 130;
        if (isPoleRoad && i > 1 && i % poleStep === 0 && pl.length < poleCap) {
          const poleSide = isTownRoad && (rIdx % 2 === 1) ? 1 : -1;
          const px = midX + a.nx * poleSide * (road.width / 2 + 1.85);
          const pz = midZ + a.nz * poleSide * (road.width / 2 + 1.85);
          const py = getTerrainHeight(px, pz, mapData);
          if (py > 1.2 && !hitsAnyOtherRoad(px, pz, rIdx)) {
            pl.push({ x: px, y: py - 0.1, z: pz, rotY: rotX });
          }
        }

        if (road.chevrons && i > 0 && i % 2 === 0 && i < pts.length - 2) {
          const prev = pts[i - 1];
          const cross = prev.tx * a.tz - prev.tz * a.tx;
          const dot = prev.tx * a.tx + prev.tz * a.tz;
          const turnAngle = Math.atan2(cross, dot);
          if (Math.abs(turnAngle) > 0.085) {
            const outerSide = turnAngle > 0 ? -1 : 1;
            const signOff = road.width / 2 + 1.25;
            const sx = a.x + a.nx * outerSide * signOff;
            const sz = a.z + a.nz * outerSide * signOff;
            if (!hitsAnyOtherRoad(sx, sz, rIdx)) {
              ch.push({
                x: sx,
                y: Math.max(a.y, getRawTerrainHeight(sx, sz, mapData)) + 1.45,
                z: sz,
                rotY: Math.atan2(-a.tx, -a.tz),
              });
            }
          }
        }
      }
    }

    return { guardrails: gr, poles: pl, stoneWalls: sw, chevrons: ch, junctions: junc };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roads, terrainVersion]);

  const swRef = useRef<THREE.InstancedMesh>(null);
  const chRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    if (swRef.current) {
      stoneWalls.forEach((s, i) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(1, 1, s.len);
        dummy.updateMatrix();
        swRef.current!.setMatrixAt(i, dummy.matrix);
      });
      swRef.current.instanceMatrix.needsUpdate = true;
    }
    if (chRef.current) {
      chevrons.forEach((s, i) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        chRef.current!.setMatrixAt(i, dummy.matrix);
      });
      chRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [stoneWalls, chevrons]);

  const junctionGeos = useMemo(
    () => junctions.map((jc) => buildJunctionPadGeometry(jc.x, jc.z, jc.r, jc.y, mapData)),
    [junctions, mapData]
  );

  useEffect(() => {
    return () => {
      for (const g of junctionGeos) g.dispose();
    };
  }, [junctionGeos]);

  return (
    <group>
      {roads.map((road) => (
        <RoadMesh
          key={road.id}
          road={road}
          asphaltOverlay={asphaltOverlay}
          tarmacOverlay={tarmacOverlay}
        />
      ))}

      {junctionGeos.map((geo, i) => (
        <mesh
          key={`junc-${i}`}
          geometry={geo}
          material={junctionMat}
          receiveShadow
        />
      ))}

      {/* Real coastal W-beam guardrails & utility poles — always cast crisp diagonal shadows! */}
      <RoadAssetBoundary>
        <Suspense fallback={null}>
          <InstancedRoadGLB
            modelPath={GUARDRAIL_MODEL_PATH}
            items={guardrails}
            castShadow
            receiveShadow
          />
          <InstancedRoadGLB
            modelPath={UTILITY_POLE_MODEL_PATH}
            items={poles}
            castShadow
            receiveShadow
          />
        </Suspense>
      </RoadAssetBoundary>

      {/* Subtle sagging dark catenary power lines between utility poles */}
      <PowerLines poles={poles} />

      {stoneWalls.length > 0 && (
        <instancedMesh ref={swRef} args={[undefined, undefined, stoneWalls.length]} castShadow receiveShadow>
          <boxGeometry args={[0.68, 1.25, 1]} />
          <meshStandardMaterial color="#68645e" roughness={0.96} flatShading />
        </instancedMesh>
      )}

      {chevrons.length > 0 && (
        <instancedMesh ref={chRef} args={[undefined, undefined, chevrons.length]}>
          <boxGeometry args={[1.05, 1.05, 0.08]} />
          <meshStandardMaterial map={chevronMap} roughness={0.5} />
        </instancedMesh>
      )}
    </group>
  );
}

useGLTF.preload(GUARDRAIL_MODEL_PATH, true);
useGLTF.preload(UTILITY_POLE_MODEL_PATH, true);
