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
  scaleXZ?: number;
  scaleY?: number;
  tiltZ?: number;
  tiltX?: number;
  tint?: string;
}

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Procedural 256x256 lacy serrated hanging ivy / vine card CanvasTexture
 * used to wrap house corners, lower walls, boundary walls, and utility poles.
 */
function createClimbingIvyTexture(): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, S, S);
    const cols = ["#173e34", "#24593e", "#3b8042", "#6aa842", "#9ec94f"];
    // Draw 9 hanging vine stems from top edge downward with small serrated leaves
    for (let s = 0; s < 9; s++) {
      let sx = 24 + s * 26 + (hash1(s * 7.1) - 0.5) * 14;
      const maxLen = 110 + hash1(s * 13.7) * 125;
      ctx.strokeStyle = "#222923";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      for (let y = 0; y < maxLen; y += 12) {
        sx += (hash1(s * 31 + y) - 0.5) * 10;
        ctx.lineTo(sx, y);
        const leaves = y < 40 ? 3 : 2;
        for (let l = 0; l < leaves; l++) {
          const lx = sx + (hash1(y * 3 + s + l * 17) - 0.5) * 26;
          const ly = y + (hash1(y * 5 + l) - 0.5) * 12;
          const rx = 5 + hash1(y + l * 11 + s) * 8;
          const ry = rx * (0.58 + hash1(s + y) * 0.25);
          const rot = hash1(y * 7 + s + l) * Math.PI;
          const cIdx = Math.min(4, Math.floor((1 - y / maxLen) * 2.2 + hash1(lx + ly) * 2.8));
          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(rot);
          ctx.fillStyle = cols[cIdx];
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural 256x256 delicate overhanging anime branch frond CanvasTexture
 * featuring dark thin twig silhouettes peeking through fine chartreuse/emerald leaves.
 */
function createOverhangBranchTexture(): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, S, S);
    // Dark organic main branch + 5 forked sub-twigs extending from left (x=0) to right (x=235)
    ctx.strokeStyle = "#1f211e";
    ctx.lineCap = "round";
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.quadraticCurveTo(85, 108, 175, 122);
    ctx.quadraticCurveTo(212, 130, 238, 118);
    ctx.stroke();

    const twigs: Array<[number, number, number, number]> = [
      [42, 118, 92, 52],
      [78, 114, 134, 62],
      [118, 115, 176, 56],
      [96, 117, 152, 184],
      [154, 122, 212, 176],
    ];
    ctx.lineWidth = 3.2;
    for (const [x0, y0, x1, y1] of twigs) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Fine serrated-look overlapping gouache leaves (small crisp ovals, never blobby!)
    const cols = ["#133b3b", "#205a41", "#3b8744", "#6fb245", "#b9e452", "#d6f266"];
    for (let i = 0; i < 165; i++) {
      const t = hash1(i * 17.3);
      const tx = 28 + t * 212;
      const spread = Math.sin(t * Math.PI) * 92 + 18;
      const ty = 122 + (hash1(i * 29.1) - 0.5) * 2.0 * spread;
      if (tx < 12 || tx > 246 || ty < 12 || ty > 244) continue;
      const rx = 5.5 + hash1(i * 7.7) * 9.5;
      const ry = rx * (0.48 + hash1(i * 3.3) * 0.34);
      const rot = hash1(i * 41.9) * Math.PI;
      const upperLit = (1 - ty / S) * 0.65 + (tx / S) * 0.35;
      const cIdx = Math.min(5, Math.max(0, Math.floor(upperLit * 4.5 + hash1(i * 11.1) * 1.9)));
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(rot);
      ctx.fillStyle = cols[cIdx];
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Upgraded Backlit Lacy Canopy Shader:
 *   - Fine serrated/gouache alpha cutout breakup (eliminates big smooth puff-ball ovals!)
 *   - Per-instance hue/value jitter (deep forest-teal -> emerald -> sunlit chartreuse)
 *   - Dark interior branch/twig shadow mottling peeking through canopy cores
 */
function buildBacklitCanopyMaterial(src: THREE.Material): THREE.MeshStandardMaterial {
  const std = src.clone() as THREE.MeshStandardMaterial;
  std.alphaTest = 0.46;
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
      varying vec3 vCanLocalPos;
      varying vec3 vCanInstTint;
      varying float vCanHeight;\n` +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float hSw = clamp((position.y - 4.8) * 0.11, 0.0, 1.0);
          float ph = uWindTime * 1.15 + instanceMatrix[3][0] * 0.11 + instanceMatrix[3][2] * 0.09;
          transformed.x += sin(ph) * 0.19 * hSw;
          transformed.z += cos(ph * 0.83) * 0.15 * hSw;
          vCanLocalPos = position;
          vCanHeight = clamp((position.y - 5.5) / 10.5, 0.0, 1.0);
          #ifdef USE_INSTANCING_COLOR
            vCanInstTint = instanceColor;
          #else
            vCanInstTint = vec3(1.0);
          #endif`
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
      varying vec3 vCanLocalPos;
      varying vec3 vCanInstTint;
      varying float vCanHeight;
      float canHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float canNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(canHash(i), canHash(i + vec2(1.0, 0.0)), u.x),
          mix(canHash(i + vec2(0.0, 1.0)), canHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }\n` +
      shader.fragmentShader
        .replace(
          "#include <alphatest_fragment>",
          `// High-frequency serrated/gouache leaf breakup (breaks smooth blobs into lacy sunlit sprigs!)
          float leafSerr = canNoise(vCanLocalPos.xy * 11.5 + vCanLocalPos.z * 7.2);
          float leafFine = canHash(floor(vCanLocalPos.xy * 26.0 + vCanLocalPos.z * 19.0));
          float edgeMask = 1.0 - smoothstep(0.45, 0.92, diffuseColor.a);
          diffuseColor.a -= edgeMask * (leafSerr * 0.28 + leafFine * 0.22);
          #include <alphatest_fragment>`
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          vec3 nW = normalize(vCanWorldN);
          vec3 sD = normalize(uSunDir);
          vec3 vD = normalize(cameraPosition - vCanWorldPos);

          float ndl = dot(nW, sD) * 0.5 + 0.5;
          float backLight = pow(clamp(dot(-vD, sD), 0.0, 1.0), 2.3);
          float rimGlow = pow(1.0 - abs(dot(nW, vD)), 1.65) * vCanHeight;
          // Interior dark branch/twig shadow mottling peeking through canopy depths
          float innerMottle = canNoise(vCanLocalPos.xz * 2.8 + vCanLocalPos.y * 1.9);
          float twigDark = smoothstep(0.18, 0.42, innerMottle) * 0.26 + 0.74;
          float texBoost = clamp(dot(diffuseColor.rgb, vec3(0.333)) * 0.28 - 0.09, -0.07, 0.11);
          float shadeBand = clamp(ndl * 0.65 + vCanHeight * 0.30 + texBoost, 0.0, 1.0);

          vec3 colDeepTeal = vec3(0.008, 0.050, 0.048);   // #133b3b deep forest-teal core
          vec3 colEmerald  = vec3(0.044, 0.242, 0.058);   // #3b8744 rich emerald mid
          vec3 colChartreuse = vec3(0.585, 0.840, 0.102); // #c8eb59 sunlit chartreuse rim

          vec3 leafCol = mix(colDeepTeal, colEmerald, smoothstep(0.22, 0.46, shadeBand));
          leafCol = mix(leafCol, colChartreuse, smoothstep(0.58, 0.82, shadeBand));
          leafCol *= twigDark * vCanInstTint;
          leafCol = mix(leafCol, colChartreuse * 1.15 * vCanInstTint, clamp(backLight * 0.50 + rimGlow * 0.30, 0.0, 0.66));

          float dayW = 1.0 - uIsNight;
          reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, leafCol, dayW);
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(0.0), dayW * 0.94);
          reflectedLight.directSpecular *= (1.0 - dayW);`
        );
  };
  std.customProgramCacheKey = () => "town-giant-lacy-canopy-v2";
  std.needsUpdate = true;
  return std;
}

/**
 * Adds fine gouache stipple micro-detail + bottom ground-contact & under-cap crevice AO to JP boundary walls.
 */
function buildWallStippleMaterial(src: THREE.Material): THREE.MeshStandardMaterial {
  const std = src.clone() as THREE.MeshStandardMaterial;
  std.roughness = 0.92;
  std.metalness = 0.0;
  std.envMapIntensity = 0.22;

  std.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `varying vec3 vWallLocalPos;
      varying vec3 vWallWorldPos;\n` +
      shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vWallLocalPos = position;
        vec4 wwPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wwPos = instanceMatrix * wwPos;
        #endif
        vWallWorldPos = (modelMatrix * wwPos).xyz;`
      );
    shader.fragmentShader =
      `varying vec3 vWallLocalPos;
      varying vec3 vWallWorldPos;
      float wStipHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float wStipNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(wStipHash(i), wStipHash(i + vec2(1.0, 0.0)), u.x),
          mix(wStipHash(i + vec2(0.0, 1.0)), wStipHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }\n` +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float g1 = wStipNoise(vWallWorldPos.xy * 4.5 + vWallWorldPos.zy * 4.5);
        float g2 = wStipNoise(vWallWorldPos.xz * 13.0 + vWallWorldPos.y * 9.0);
        float stipple = 0.86 + (g1 * 0.6 + g2 * 0.4) * 0.24;
        // Ground-contact AO (0..0.38m) & subtle under-cap crevice AO (0.64..0.74m)
        float baseAO = smoothstep(0.0, 0.36, vWallLocalPos.y) * 0.34 + 0.66;
        float capAO = 1.0 - (1.0 - smoothstep(0.60, 0.72, vWallLocalPos.y)) * smoothstep(0.76, 0.72, vWallLocalPos.y) * 0.22;
        diffuseColor.rgb *= stipple * baseAO * capAO;`
      );
  };
  std.customProgramCacheKey = () => "town-wall-stipple-ao-v1";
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
  // Balanced drink glow so colorful cans stay crisp & readable at night
  const target = isNight ? 1.75 : isSunset ? 1.35 : 0.42 + wet * 0.65;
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
    const out: Array<{ key: string; geo: THREE.BufferGeometry; mat: THREE.Material; tintable: boolean }> = [];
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
      let tintable = false;
      const label = `${obj.name} ${base.name}`.toLowerCase();
      if (mode === "giantTree" && label.includes("foliage")) {
        mat = buildBacklitCanopyMaterial(base);
        tintable = true;
      } else if (mode === "hydrangea") {
        mat = buildHydrangeaMaterial(base);
      } else if (mode === "wall") {
        mat = buildWallStippleMaterial(base);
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
          cloned.emissive.set("#d4f4ff");
          cloned.toneMapped = true;
        }
        cloned.roughness = mode === "giantTree" ? 0.94 : cloned.roughness ?? 0.85;
        cloned.envMapIntensity = label.includes("mirror_glass") ? 1.2 : 0.35;
        mat = cloned;
      }
      out.push({ key: `${mode}-${idx++}`, geo: g, mat, tintable });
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
    const col = new THREE.Color();
    parts.forEach((p, pi) => {
      const im = refs.current[pi];
      if (!im) return;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.tiltX ?? 0, it.rotY, it.tiltZ ?? 0);
        const sxz = it.scaleXZ ?? it.scale;
        const sy = it.scaleY ?? it.scale;
        dummy.scale.set(sxz, sy, sxz);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        if (p.tintable && it.tint) {
          col.set(it.tint);
          im.setColorAt(i, col);
        }
      }
      im.instanceMatrix.needsUpdate = true;
      if (p.tintable && im.instanceColor) im.instanceColor.needsUpdate = true;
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
          frustumCulled
        />
      ))}
    </group>
  );
}

/**
 * 1-draw-call vertical climbing ivy/vine cards draping house corners, eaves, walls & poles.
 */
function ClimbingIvyCards({ items }: { items: CorridorInstance[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const tex = useMemo(() => createClimbingIvyTexture(), []);
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(2.8, 3.2, 1, 1);
    g.translate(0, -1.5, 0); // Pivot at top edge so vines drape cleanly downward
    return g;
  }, []);
  useEffect(() => () => {
    tex.dispose();
    geo.dispose();
  }, [tex, geo]);

  useLayoutEffect(() => {
    const im = ref.current;
    if (!im || items.length === 0) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.set(it.scaleXZ ?? it.scale, it.scaleY ?? it.scale, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }, [items]);

  if (items.length === 0) return null;

  return (
    <instancedMesh ref={ref} args={[geo, undefined, items.length]} frustumCulled>
      <meshStandardMaterial
        map={tex}
        alphaTest={0.44}
        side={THREE.DoubleSide}
        roughness={0.88}
        envMapIntensity={0.12}
      />
    </instancedMesh>
  );
}

/**
 * 1-draw-call delicate overhanging branch cards (4.6m–8.0m) framing town road edges like anime tunnels.
 */
function OverhangingBranchCards({ items }: { items: CorridorInstance[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const tex = useMemo(() => createOverhangBranchTexture(), []);
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(5.6, 3.4, 1, 1);
    g.translate(2.6, 0, 0); // Pivot at trunk/edge side extending inward across street
    return g;
  }, []);
  useEffect(() => () => {
    tex.dispose();
    geo.dispose();
  }, [tex, geo]);

  useLayoutEffect(() => {
    const im = ref.current;
    if (!im || items.length === 0) return;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.tiltX ?? 0.25, it.rotY, it.tiltZ ?? -0.14);
      dummy.scale.set(it.scaleXZ ?? it.scale, it.scaleY ?? it.scale, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      if (it.tint) {
        col.set(it.tint);
        im.setColorAt(i, col);
      }
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }, [items]);

  if (items.length === 0) return null;

  return (
    <instancedMesh ref={ref} args={[geo, undefined, items.length]} frustumCulled>
      <meshStandardMaterial
        map={tex}
        alphaTest={0.44}
        side={THREE.DoubleSide}
        roughness={0.86}
        envMapIntensity={0.08}
      />
    </instancedMesh>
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
    <instancedMesh ref={ref} args={[geo, undefined, items.length]} frustumCulled>
      <meshStandardMaterial roughness={0.92} polygonOffset polygonOffsetFactor={-3} />
    </instancedMesh>
  );
}

/**
 * Dense Studio Ghibli Town Corridor Layer:
 *   - 4 mixed height/spread overlapping canopy variants (12m–22m) with serrated lacy edges
 *   - Climbing ivy/vine cards enveloping houses, walls & utility poles
 *   - Overhanging low-altitude branch fronds (4.6m–8.0m) framing town road edges
 *   - Continuous JP walls with stipple micro-detail & crevice AO, hydrangea hedges, curbs,
 *     vending machines, bicycles, street mirrors, potted plants & fallen curb leaves
 */
export default function TownCorridor() {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const quality = useBoatStore((s) => s.graphicsQuality);

  useFrame((state) => {
    KOMOREBI_TIME_UNIFORM.value = state.clock.elapsedTime;
    TOWN_NIGHT_UNIFORM.value = useBoatStore.getState().timeOfDay === "night" ? 1.0 : 0.0;
  });

  const isLite = IS_MOBILE_GPU || quality === "lite";

  const {
    giantTrees,
    hydrangeas,
    walls,
    curbs,
    vendingMachines,
    bicycles,
    roadSigns,
    pottedPlants,
    ivyCards,
    overhangFronds,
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
    const ivyItems: CorridorInstance[] = [];
    const frondItems: CorridorInstance[] = [];
    const leafItems: CorridorInstance[] = [];
    const tCols: CircleObstacle[] = [];
    const wCols: BoxObstacle[] = [];

    const maxTrees = isLite ? 68 : 128;
    const maxWalls = isLite ? 155 : 265;
    const maxBushes = isLite ? 280 : 520;
    const maxCurbs = isLite ? 280 : 480;
    const maxBikes = isLite ? 18 : 34;
    const maxSigns = isLite ? 14 : 26;
    const maxPots = isLite ? 28 : 54;
    const maxIvy = isLite ? 95 : 190;
    const maxFronds = isLite ? 60 : 125;
    const maxLeaves = isLite ? 140 : 280;

    // 4 distinct canopy height/spread profiles (12m–22m tall, overlapping crowns!)
    const TREE_VARIANTS: ReadonlyArray<{ xz: number; y: number; tilt: number }> = [
      { xz: 0.92, y: 1.32, tilt: 0.04 },  // Tall slender arch (~21m)
      { xz: 1.36, y: 0.86, tilt: 0.07 },  // Wide spreading umbrella (~14m)
      { xz: 1.14, y: 1.08, tilt: 0.05 },  // Lush medium crown (~17m)
      { xz: 1.28, y: 1.38, tilt: 0.03 },  // Towering sentinel (~22m)
    ];
    const TREE_TINTS = ["#eaf5d8", "#d6efd0", "#f4f6cf", "#cde7d5", "#e2f1c6"];

    let seedIdx = 1;
    const addBushCluster = (cx: number, cz: number, count: number, spread: number, tall = false) => {
      for (let k = 0; k < count; k++) {
        if (bushes.length >= maxBushes) return;
        const rA = hash1(seedIdx * 3.7 + k * 11.3) * Math.PI * 2;
        const rD = hash1(seedIdx * 5.3 + k * 7.1) * spread;
        const bx = cx + Math.cos(rA) * rD;
        const bz = cz + Math.sin(rA) * rD;
        if (nearAnyOtherRoad(bx, bz, "", 1.05)) continue;
        const by = getTerrainHeight(bx, bz, mapData) - 0.14;
        const baseS = (tall ? 1.15 : 0.94) + hash1(seedIdx * 2.9 + k * 6.7) * 0.62;
        bushes.push({
          x: bx,
          y: by,
          z: bz,
          rotY: hash1(seedIdx * 9.1 + k * 4.3) * Math.PI * 2,
          scale: baseS,
          scaleXZ: baseS * (0.9 + hash1(seedIdx + k * 3.1) * 0.25),
          scaleY: baseS * (0.95 + hash1(seedIdx + k * 4.7) * 0.3),
        });
      }
      seedIdx++;
    };

    for (let ri = 0; ri < targetRoads.length; ri++) {
      const road = targetRoads[ri];
      const isTown = road.id.startsWith("town-");
      const pts = sampleRoadSpline(road, 2.0);
      const halfW = road.width * 0.5;

      let treeAccum = 2.0 + (ri % 3) * 1.8;
      let nextTreeDist = 8.4;
      let treeSide: 1 | -1 = ri % 2 === 0 ? 1 : -1;

      let wallAccum = 0;
      let curbAccum = 0;
      let leafAccum = 0;
      let frondAccum = 0;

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

        // 1. Stone Street Curbs + Fallen Leaf Specks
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
                curbItems.push({ x: cx, y: cy, z: cz, rotY: Math.atan2(-outX, -outZ), scale: 1 });
              }
            }
          }

          leafAccum += segLen;
          if (leafAccum >= 3.0 && leafItems.length < maxLeaves) {
            leafAccum = 0;
            for (const side of [-1, 1] as const) {
              if (hash1(ri * 71 + i * 11 + side) > 0.68) continue;
              const off = halfW - 0.32 - hash1(i * 19 + ri * 7 + side) * 0.9;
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

          // Low-altitude overhanging branch fronds (4.6m–8.0m) framing town streets without blocking SUV/camera!
          frondAccum += segLen;
          if (frondAccum >= 8.2 && frondItems.length < maxFronds) {
            frondAccum = 0;
            if (!nearBridge(mx, mz) && !nearMissionClearance(mx, mz, 1.0)) {
              const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
              const fx = mx + a.nx * side * (halfW + 1.15);
              const fz = mz + a.nz * side * (halfW + 1.15);
              const fy = getTerrainHeight(fx, fz, mapData) + 4.8 + hash1(ri * 13 + i * 19) * 3.1;
              const toRoadX = -a.nx * side;
              const toRoadZ = -a.nz * side;
              // Local +X points along toRoadX/Z -> rotY = atan2(-toRoadZ, toRoadX)
              const fRotY = Math.atan2(-toRoadZ, toRoadX) + (hash1(i * 29 + ri) - 0.5) * 0.45;
              const fs = 0.85 + hash1(i * 17 + ri) * 0.48;
              frondItems.push({
                x: fx,
                y: fy,
                z: fz,
                rotY: fRotY,
                scale: fs,
                scaleXZ: fs,
                scaleY: fs * (0.88 + hash1(i * 5) * 0.3),
                tiltX: (hash1(i * 23) - 0.5) * 0.32,
                tiltZ: -0.10 - hash1(i * 31) * 0.14,
                tint: TREE_TINTS[(i + ri) % TREE_TINTS.length],
              });
            }
          }
        }

        // 2. Multi-Variety Overlapping Canopy Tunnel (4 profiles, 12m–22m tall, tighter 7.8m–11.8m spacing!)
        treeAccum += segLen;
        if (treeAccum >= nextTreeDist && trees.length < maxTrees) {
          treeAccum = 0;
          const r = hash1(ri * 97 + i * 13);
          nextTreeDist = 7.8 + r * 4.0;
          const offsetFromCenter = isTown
            ? 6.3 + hash1(ri * 41 + i * 7) * 1.4 // strictly outside curb & wall line!
            : Math.max(halfW + 1.3, 7.6 + hash1(ri * 41 + i * 7) * 1.9);
          const tx = mx + a.nx * treeSide * offsetFromCenter;
          const tz = mz + a.nz * treeSide * offsetFromCenter;

          if (
            !nearBridge(tx, tz) &&
            !nearMissionClearance(tx, tz, 1.5) &&
            !nearAnyOtherRoad(tx, tz, road.id, 2.3) &&
            !nearAnyBuilding(tx, tz, 5.2) &&
            !trees.some((e) => Math.hypot(e.x - tx, e.z - tz) < 5.6)
          ) {
            const ty = getTerrainHeight(tx, tz, mapData) - 0.2;
            const variant = TREE_VARIANTS[(ri + i) % TREE_VARIANTS.length];
            const jitter = 0.92 + hash1(ri * 53 + i * 19) * 0.18;
            const sxz = variant.xz * jitter;
            const sy = variant.y * jitter;
            const toRoadX = -a.nx * treeSide;
            const toRoadZ = -a.nz * treeSide;
            const yawJitter = (hash1(i * 23 + ri) - 0.5) * 0.34;
            const rotY = Math.atan2(toRoadX, toRoadZ) + yawJitter;
            trees.push({
              x: tx,
              y: ty,
              z: tz,
              rotY,
              scale: sxz,
              scaleXZ: sxz,
              scaleY: sy,
              tiltX: (hash1(i * 17 + ri) - 0.5) * variant.tilt,
              tiltZ: (hash1(i * 31 + ri) - 0.5) * variant.tilt,
              tint: TREE_TINTS[(ri * 3 + i) % TREE_TINTS.length],
            });
            tCols.push({ x: tx, z: tz, r: 0.65 * Math.min(1.15, sxz) });
            addBushCluster(tx - toRoadX * 0.9, tz - toRoadZ * 0.9, 3, 1.8, true);
          }
          treeSide = treeSide === 1 ? -1 : 1;
        }

        // 3. Continuous Japanese Town Boundary Walls + Climbing Ivy + Dense Hydrangea Enveloping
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
                hz: 0.2,
                cosY: Math.cos(tangentRotX),
                sinY: Math.sin(tangentRotX),
              });

              const faceRoadX = -a.nx * side;
              const faceRoadZ = -a.nz * side;

              // Dense overlapping shrubs along AND behind every wall
              if (hash1(ri * 19 + i * 31 + side) > 0.14) {
                addBushCluster(mx + a.nx * side * (halfW + 0.68), mz + a.nz * side * (halfW + 0.68), 2, 1.3, false);
              }
              if (hash1(ri * 37 + i * 13 + side) > 0.24) {
                addBushCluster(mx + a.nx * side * (halfW + 2.35), mz + a.nz * side * (halfW + 2.35), 2, 1.75, true);
              }

              // Climbing ivy cards draping down road-facing wall tops (~35% coverage)
              if (ivyItems.length < maxIvy && hash1(ri * 47 + i * 11 + side) > 0.56) {
                ivyItems.push({
                  x: wx + faceRoadX * 0.18,
                  y: wy + 1.48,
                  z: wz + faceRoadZ * 0.18,
                  rotY: Math.atan2(faceRoadX, faceRoadZ),
                  scale: 1,
                  scaleXZ: 0.9 + hash1(i * 13) * 0.45,
                  scaleY: 0.48 + hash1(i * 21) * 0.22,
                });
              }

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

              if (potItems.length < maxPots && hash1(ri * 61 + i * 43 + side * 9) > 0.84) {
                potItems.push({
                  x: wx + faceRoadX * 0.52,
                  y: wy + 0.05,
                  z: wz + faceRoadZ * 0.52,
                  rotY: hash1(i * 17 + ri) * Math.PI * 2,
                  scale: 0.95 + hash1(i * 7 + side) * 0.3,
                });
              }
            }
          }

          if (i > 1 && i % 9 === 0 && signItems.length < maxSigns) {
            const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
            const sx = mx + a.nx * side * (halfW + 0.82);
            const sz = mz + a.nz * side * (halfW + 0.82);
            if (!nearBridge(sx, sz) && !signItems.some((e) => Math.hypot(e.x - sx, e.z - sz) < 26)) {
              const nearCross = sampledAll.some(
                (o) =>
                  o.road.id !== road.id &&
                  o.pts.some((op) => Math.hypot(sx - op.x, sz - op.z) < 15.5)
              );
              if (nearCross) {
                signItems.push({
                  x: sx,
                  y: getTerrainHeight(sx, sz, mapData) - 0.04,
                  z: sz,
                  rotY: Math.atan2(-a.tx, -a.tz),
                  scale: 1,
                });
              }
            }
          }
        }
      }
    }

    // 5. Vending machines tucked neatly along shops & veranda curb line
    const vendSpots: Array<[number, number, number]> = [
      [-349.5, 224.0, Math.PI * 0.22],
      [-240.0, 265.0, -Math.PI * 0.78],
      [-144.0, 355.0, Math.PI * 0.22],
      [-308.0, 240.0, Math.PI * 0.72],
      [-382.0, 198.0, -Math.PI * 0.28],
      [-334.0, 232.0, Math.PI * 0.22],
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

    // Extra dense right-side veranda neighborhood framing clusters
    const lawnClusters: Array<[number, number, number]> = [
      [-328.0, 226.0, 0.38],
      [-318.0, 219.0, 0.38],
      [-282.0, 246.0, -0.58],
      [-270.0, 254.0, -0.58],
    ];
    for (const [lx, lz, lrot] of lawnClusters) {
      const ly = getTerrainHeight(lx, lz, mapData) - 0.05;
      addBushCluster(lx, lz, 4, 2.4, true);
      if (
        wallItems.length < maxWalls &&
        !wallItems.some((w) => Math.hypot(w.x - lx, w.z - lz) < 3.4) &&
        !nearAnyOtherRoad(lx, lz, "", 2.0)
      ) {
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

    // 6. Envelop EVERY house corner & eave with layered shrubs + climbing ivy (~25–40% framing!)
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      const cs = Math.cos(b.rotY);
      const sn = Math.sin(b.rotY);
      const by = getTerrainHeight(b.x, b.z, mapData);
      const cx1 = b.x + cs * 3.9 + sn * 3.2;
      const cz1 = b.z - sn * 3.9 + cs * 3.2;
      const cx2 = b.x - cs * 3.9 + sn * 3.1;
      const cz2 = b.z + sn * 3.9 + cs * 3.1;
      addBushCluster(cx1, cz1, 2, 1.45, bi % 2 === 0);
      if (bi % 2 === 0) addBushCluster(cx2, cz2, 2, 1.4, true);

      if (ivyItems.length < maxIvy && bi % 2 === 0) {
        ivyItems.push({
          x: cx1,
          y: by + 4.4,
          z: cz1,
          rotY: b.rotY + 0.4,
          scale: 1,
          scaleXZ: 0.95 + hash1(bi * 7.3) * 0.45,
          scaleY: 1.05 + hash1(bi * 3.1) * 0.35,
        });
      }
      if (ivyItems.length < maxIvy && bi % 3 === 1) {
        ivyItems.push({
          x: cx2,
          y: by + 4.1,
          z: cz2,
          rotY: b.rotY - 0.4,
          scale: 1,
          scaleXZ: 0.9 + hash1(bi * 11.7) * 0.4,
          scaleY: 0.95 + hash1(bi * 5.9) * 0.35,
        });
      }
      if (bi % 2 === 0 && potItems.length < maxPots) {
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
        addBushCluster(l.x + 1.0, l.z + 0.8, 2, 1.0, false);
        if (ivyItems.length < maxIvy && li % 2 === 0) {
          ivyItems.push({
            x: l.x + 0.25,
            y: getTerrainHeight(l.x, l.z, mapData) + 3.1,
            z: l.z + 0.25,
            rotY: hash1(li * 19.3) * Math.PI * 2,
            scale: 1,
            scaleXZ: 0.42,
            scaleY: 0.85,
          });
        }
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
      ivyCards: ivyItems,
      overhangFronds: frondItems,
      fallenLeaves: leafItems,
      trunkColliders: tCols,
      wallColliders: wCols,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapData.roads, mapData.buildings, mapData.streetlamps, mapData.pois, terrainVersion, isLite]);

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
        <InstancedTownAsset modelPath={HYDRANGEA_MODEL_PATH} items={hydrangeas} mode="hydrangea" castShadow={!isLite} receiveShadow />
        <InstancedTownAsset modelPath={JP_WALL_MODEL_PATH} items={walls} mode="wall" castShadow={!isLite} receiveShadow />
        <InstancedTownAsset modelPath={STONE_CURB_MODEL_PATH} items={curbs} mode="curb" castShadow={false} receiveShadow />
        <InstancedTownAsset modelPath={VENDING_MODEL_PATH} items={vendingMachines} mode="vending" castShadow={!isLite} receiveShadow />
        <InstancedTownAsset modelPath={BICYCLE_MODEL_PATH} items={bicycles} mode="prop" castShadow={false} receiveShadow />
        <InstancedTownAsset modelPath={ROAD_SIGN_MODEL_PATH} items={roadSigns} mode="prop" castShadow={!isLite} receiveShadow />
        <InstancedTownAsset modelPath={POTTED_PLANTS_MODEL_PATH} items={pottedPlants} mode="prop" castShadow={false} receiveShadow />
        <ClimbingIvyCards items={ivyCards} />
        <OverhangingBranchCards items={overhangFronds} />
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
