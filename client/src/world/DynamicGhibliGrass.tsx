import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { carPhysics, hubPlayerState } from "../store/hubState";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import {
  buildMeadowTextures,
  createWildflowerSpriteTexture,
  HEIGHT_MAX,
  HEIGHT_MIN,
} from "./meadowTextures";

// 116m x 116m patch gives wide 28m -> 55m organic noise-broken taper (ZERO hard wall cutoff!)
const GRASS_PATCH_SIZE = 116;
const GRASS_HALF_PATCH = GRASS_PATCH_SIZE / 2;
// 184 x 184 = 33,856 overlapping 3-blade fanned tufts desktop (120 x 120 = 14,400 mobile)
const GRASS_GRID_N = IS_MOBILE_GPU ? 120 : 184;

// 48m radius (96m x 96m patch): 78 x 78 = 6,084 crossed-card wildflowers desktop (54 x 54 = 2,916 mobile)
const FLOWER_PATCH_SIZE = 96;
const FLOWER_HALF_PATCH = FLOWER_PATCH_SIZE / 2;
const FLOWER_GRID_N = IS_MOBILE_GPU ? 54 : 78;

/**
 * 3-blade fanned, softly curved meadow tuft (15 triangles per tuft, 21 vertices).
 * Upward-biased velvet normals so sunlit grass merges seamlessly with the terrain
 * like a Kazuo Oga / Studio Ghibli gouache painting (zero spiky dark hairbrush roots!).
 */
function createThreeBladeTuftGeometry(): THREE.InstancedBufferGeometry {
  const bladeSpecs: Array<{
    ox: number;
    oz: number;
    yaw: number;
    tilt: number;
    heightMul: number;
    halfW: number;
  }> = [
    // Slimmer, gracefully tapered blades so close grass next to the SUV never looks chunky!
    { ox: -0.075, oz: 0.02, yaw: -0.45, tilt: 0.24, heightMul: 0.94, halfW: IS_MOBILE_GPU ? 0.068 : 0.046 },
    { ox: 0.0, oz: -0.035, yaw: 0.08, tilt: 0.16, heightMul: 1.0, halfW: IS_MOBILE_GPU ? 0.072 : 0.050 },
    { ox: 0.075, oz: 0.025, yaw: 0.52, tilt: 0.26, heightMul: 0.88, halfW: IS_MOBILE_GPU ? 0.065 : 0.044 },
  ];

  const vertsPerBlade = 7;
  const trisPerBlade = 5;
  const positions = new Float32Array(bladeSpecs.length * vertsPerBlade * 3);
  const normals = new Float32Array(bladeSpecs.length * vertsPerBlade * 3);
  const uvs = new Float32Array(bladeSpecs.length * vertsPerBlade * 2);
  const indices: number[] = [];

  for (let b = 0; b < bladeSpecs.length; b++) {
    const sp = bladeSpecs[b];
    const cy = Math.cos(sp.yaw);
    const sy = Math.sin(sp.yaw);
    const vBase = b * vertsPerBlade;

    const ringData: Array<[number, number, number, number, number]> = [
      // lx, ly, lz, u, v — graceful slim taper eliminating chunky triangle silhouettes
      [-sp.halfW, 0.0, 0.0, 0.0, 0.0],
      [sp.halfW, 0.0, 0.0, 1.0, 0.0],
      [-sp.halfW * 0.70, 0.36, 0.05 * sp.tilt * 4.0, 0.15, 0.36],
      [sp.halfW * 0.70, 0.36, 0.05 * sp.tilt * 4.0, 0.85, 0.36],
      [-sp.halfW * 0.36, 0.72, 0.15 * sp.tilt * 4.0, 0.30, 0.72],
      [sp.halfW * 0.36, 0.72, 0.15 * sp.tilt * 4.0, 0.70, 0.72],
      [0.0, 1.0, 0.28 * sp.tilt * 4.0, 0.5, 1.0],
    ];

    for (let k = 0; k < vertsPerBlade; k++) {
      const [lx, ly, lz, u, v] = ringData[k];
      const rx = lx * cy - lz * sy + sp.ox;
      const ry = ly * sp.heightMul;
      const rz = lx * sy + lz * cy + sp.oz;
      const vi = (vBase + k) * 3;
      positions[vi] = rx;
      positions[vi + 1] = ry;
      positions[vi + 2] = rz;

      // Velvet upward-biased normal (matches flat/rolling terrain normal so no dark seams!)
      const nx = (lx * cy) * 0.65;
      const ny = 1.0;
      const nz = (lx * sy) * 0.65;
      const nLen = Math.hypot(nx, ny, nz);
      normals[vi] = nx / nLen;
      normals[vi + 1] = ny / nLen;
      normals[vi + 2] = nz / nLen;

      const ui = (vBase + k) * 2;
      uvs[ui] = u;
      uvs[ui + 1] = v;
    }

    const bladeIdx = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6];
    for (let t = 0; t < trisPerBlade * 3; t++) {
      indices.push(vBase + bladeIdx[t]);
    }
  }

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Crossed-card (X shape) geometry for crisp 2D painted Ghibli wildflower sprites.
 */
function createCrossedCardGeometry(): THREE.InstancedBufferGeometry {
  const w = 0.50;
  const h = 1.05;
  const positions = new Float32Array([
    -w, 0, 0,  w, 0, 0,  w, h, 0, -w, h, 0,
    0, 0, -w,  0, 0, w,  0, h, w,  0, h, -w,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function populateGridAttributes(
  geo: THREE.InstancedBufferGeometry,
  gridN: number,
  patchSize: number,
  seedOffset: number
) {
  const count = gridN * gridN;
  const basePos = new Float32Array(count * 2);
  const randAttr = new Float32Array(count * 3); // x: yaw, y: heightRand, z: phase/colorRand
  const step = patchSize / gridN;

  let idx = 0;
  for (let iz = 0; iz < gridN; iz++) {
    for (let ix = 0; ix < gridN; ix++) {
      const h1 = ((Math.sin(ix * 127.1 + iz * 311.7 + seedOffset) * 43758.5453) % 1 + 1) % 1;
      const h2 = ((Math.sin(ix * 269.5 + iz * 183.3 + seedOffset) * 19283.1415) % 1 + 1) % 1;
      const h3 = ((Math.sin(ix * 419.2 + iz * 371.9 + seedOffset) * 31947.7213) % 1 + 1) % 1;
      basePos[idx * 2] = (ix + h1 * 0.92) * step;
      basePos[idx * 2 + 1] = (iz + h2 * 0.92) * step;
      randAttr[idx * 3] = h3 * Math.PI * 2;
      randAttr[idx * 3 + 1] = h1;
      randAttr[idx * 3 + 2] = h2;
      idx++;
    }
  }

  geo.setAttribute("aBasePos", new THREE.InstancedBufferAttribute(basePos, 2));
  geo.setAttribute("aRand", new THREE.InstancedBufferAttribute(randAttr, 3));
  geo.instanceCount = count;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2000);
}

const SHARED_GLSL_HELPERS = `
  uniform sampler2D uHeightTex;
  uniform sampler2D uMaskTex;
  uniform vec2 uHeightGridSize;
  uniform vec2 uWorldSize;
  uniform vec2 uWorldHalf;
  uniform float uHeightMin;
  uniform float uHeightSpan;
  uniform vec3 uCenter;
  uniform vec3 uCarPos;
  uniform float uTime;

  float gHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float gNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x),
      mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float decodeHeight(vec2 texUv) {
    vec4 s = texture2D(uHeightTex, texUv);
    float v16 = s.r * 255.0 * 256.0 + s.g * 255.0;
    return uHeightMin + (v16 / 65535.0) * uHeightSpan;
  }

  float sampleTerrainHeight(vec2 worldXZ) {
    vec2 norm = clamp((worldXZ + uWorldHalf) / uWorldSize, 0.0, 1.0);
    vec2 maxCoord = uHeightGridSize - vec2(1.0);
    vec2 grid = norm * maxCoord;
    vec2 f = fract(grid);
    vec2 i0 = floor(grid);
    vec2 i1 = min(i0 + vec2(1.0), maxCoord);
    vec2 inv = vec2(1.0) / uHeightGridSize;

    float h00 = decodeHeight((i0 + vec2(0.5)) * inv);
    float h10 = decodeHeight((vec2(i1.x, i0.y) + vec2(0.5)) * inv);
    float h01 = decodeHeight((vec2(i0.x, i1.y) + vec2(0.5)) * inv);
    float h11 = decodeHeight((i1 + vec2(0.5)) * inv);

    return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
  }
`;

interface GrassUniforms {
  uHeightTex: { value: THREE.DataTexture };
  uMaskTex: { value: THREE.CanvasTexture };
  uHeightGridSize: { value: THREE.Vector2 };
  uWorldSize: { value: THREE.Vector2 };
  uWorldHalf: { value: THREE.Vector2 };
  uHeightMin: { value: number };
  uHeightSpan: { value: number };
  uPatchSize: { value: number };
  uHalfPatch: { value: number };
  uCenter: { value: THREE.Vector3 };
  uCarPos: { value: THREE.Vector3 };
  uTime: { value: number };
  uIsNight: { value: number };
}

/**
 * Pass 2 — Ultra-Dense Velvet Knee-High Studio Ghibli Grass Meadow & 2D Wildflower Garden:
 *   - 32,400 desktop / 12,544 mobile 3-blade fanned tufts (15 tris/tuft) in 1 draw call
 *   - 75m x 75m patch fading invisibly at 30m -> 37m into strictly matched #a4d94c terrain
 *   - Native Three.js PCFSoft real tree cast shadow receiving + slow-drifting cloud shadows
 *   - Exact reference palette: #a4d94c -> #c6eb68 sunlit tips, #1d5d46 -> #2b784e cool shadows
 *   - 5,776 desktop / 2,704 mobile crossed-card painted 2D wildflowers (alphaTest: 0.5)
 */
export default function DynamicGhibliGrass() {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  const grassUniformsRef = useRef<GrassUniforms | null>(null);
  const flowerMatRef = useRef<THREE.ShaderMaterial | null>(null);

  const textures = useMemo(
    () => buildMeadowTextures(mapData),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [terrainVersion, mapData.roads, mapData.buildings]
  );
  const flowerSpriteTex = useMemo(() => createWildflowerSpriteTexture(), []);

  useEffect(() => {
    return () => {
      textures.dispose();
      flowerSpriteTex.dispose();
    };
  }, [textures, flowerSpriteTex]);

  const grassGeo = useMemo(() => {
    const g = createThreeBladeTuftGeometry();
    populateGridAttributes(g, GRASS_GRID_N, GRASS_PATCH_SIZE, 17.3);
    return g;
  }, []);

  const flowerGeo = useMemo(() => {
    const g = createCrossedCardGeometry();
    populateGridAttributes(g, FLOWER_GRID_N, FLOWER_PATCH_SIZE, 91.7);
    return g;
  }, []);

  useEffect(() => {
    return () => {
      grassGeo.dispose();
      flowerGeo.dispose();
    };
  }, [grassGeo, flowerGeo]);

  // MeshStandardMaterial + onBeforeCompile gives us native Three.js PCFSoft real tree shadows
  // AND upward-biased velvet Ghibli 2-step cel/painterly shading with zero dark roots!
  const { grassMaterial, grassUniforms } = useMemo(() => {
    const uniforms: GrassUniforms = {
      uHeightTex: { value: textures.heightTex },
      uMaskTex: { value: textures.maskTex },
      uHeightGridSize: { value: new THREE.Vector2(...textures.heightGridSize) },
      uWorldSize: { value: new THREE.Vector2(...textures.worldSize) },
      uWorldHalf: { value: new THREE.Vector2(...textures.worldHalf) },
      uHeightMin: { value: HEIGHT_MIN },
      uHeightSpan: { value: HEIGHT_MAX - HEIGHT_MIN },
      uPatchSize: { value: GRASS_PATCH_SIZE },
      uHalfPatch: { value: GRASS_HALF_PATCH },
      uCenter: { value: new THREE.Vector3(-416, 5, 100) },
      uCarPos: { value: new THREE.Vector3(-416, 5, 100) },
      uTime: { value: 0 },
      uIsNight: { value: 0 },
    };

    const mat = new THREE.MeshStandardMaterial({
      color: "#9cd645",
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    mat.envMapIntensity = 0.0;

    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);

      shader.vertexShader =
        `attribute vec2 aBasePos;
        attribute vec3 aRand;
        ${SHARED_GLSL_HELPERS}
        uniform float uPatchSize;
        uniform float uHalfPatch;
        varying float vBladeH;
        varying float vWave;
        varying vec2 vGrassWorldXZ;
        varying float vJitter;\n` +
        shader.vertexShader
          .replace(
            "#include <beginnormal_vertex>",
            `#include <beginnormal_vertex>
            // Force mostly upward velvet normal like the terrain underneath!
            objectNormal = normalize(vec3(normal.x * 0.14, 1.0, normal.z * 0.14));`
          )
          .replace(
            "#include <begin_vertex>",
            `vec2 rel = aBasePos - uCenter.xz;
            vec2 wrapped = mod(rel + uHalfPatch, uPatchSize) - uHalfPatch;
            vec2 worldXZ = uCenter.xz + wrapped;

            vec2 maskUv = clamp((worldXZ + uWorldHalf) / uWorldSize, 0.0, 1.0);
            vec4 maskData = texture2D(uMaskTex, maskUv);

            // Organic noise-broken height taper from 28m -> 55m (eliminates straight wall cutoff!)
            float distFromCenter = length(worldXZ - uCenter.xz);
            float edgeNoise = (gNoise(worldXZ * 0.085 + vec2(5.1, -3.4)) - 0.5) * 14.0
              + (gNoise(worldXZ * 0.21 + vec2(-2.3, 7.9)) - 0.5) * 5.0;
            float distFade = 1.0 - smoothstep(28.0, 55.0, distFromCenter + edgeNoise);

            // Feathery varied meadow height (0.40m -> 0.85m)
            float meadowNoise = gNoise(worldXZ * 0.038 + vec2(3.7, -2.1));
            float bladeHeight = mix(0.40, 0.85, clamp(meadowNoise * 0.65 + aRand.y * 0.45, 0.0, 1.0));
            bladeHeight *= mix(0.86, 1.12, maskData.b);

            // Strict road exclusion threshold (ZERO grass tufts bleeding onto grey asphalt!)
            float scaleMask = smoothstep(0.55, 0.90, maskData.r) * distFade;
            float groundY = sampleTerrainHeight(worldXZ) - 0.04;

            vec3 local = position;
            local.y *= bladeHeight * scaleMask;
            local.x *= mix(0.78, 1.24, aRand.z) * scaleMask;
            local.z *= mix(0.78, 1.24, aRand.z) * scaleMask;

            float cy = cos(aRand.x);
            float sy = sin(aRand.x);
            vec3 rotLocal = vec3(
              local.x * cy - local.z * sy,
              local.y,
              local.x * sy + local.z * cy
            );

            // Gentle rolling breeze wave across the meadow
            float waveBand = sin((worldXZ.x * 0.11 + worldXZ.y * 0.075) - uTime * 1.85);
            float waveSub = sin((worldXZ.x * 0.25 - worldXZ.y * 0.21) - uTime * 2.8 + aRand.x);
            float windStrength = (waveBand * 0.55 + 0.45) * 0.28 + waveSub * 0.07;
            float tipMask = uv.y * uv.y;

            vec2 windDir = normalize(vec2(0.84, 0.54));
            rotLocal.xz += windDir * windStrength * tipMask * scaleMask * bladeHeight;
            rotLocal.y -= abs(windStrength) * 0.09 * tipMask * scaleMask * bladeHeight;

            // Soft SUV grass parting
            vec2 toBlade = worldXZ - uCarPos.xz;
            float carDist = length(toBlade);
            float pushMask = (1.0 - smoothstep(0.7, 2.35, carDist)) * smoothstep(0.05, 0.35, carDist);
            vec2 pushDir = carDist > 0.01 ? toBlade / carDist : vec2(1.0, 0.0);
            rotLocal.xz += pushDir * pushMask * 0.85 * uv.y * scaleMask;
            rotLocal.y *= (1.0 - pushMask * 0.48 * uv.y);

            vec3 transformed = vec3(worldXZ.x + rotLocal.x, groundY + rotLocal.y, worldXZ.y + rotLocal.z);
            vBladeH = uv.y;
            vWave = clamp(waveBand * 0.5 + 0.5, 0.0, 1.0);
            vGrassWorldXZ = worldXZ;
            vJitter = aRand.z;`
          );

      shader.fragmentShader =
        `uniform float uTime;
        uniform float uIsNight;
        varying float vBladeH;
        varying float vWave;
        varying vec2 vGrassWorldXZ;
        varying float vJitter;
        float gmHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float gmNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(gmHash(i), gmHash(i + vec2(1.0, 0.0)), u.x),
            mix(gmHash(i + vec2(0.0, 1.0)), gmHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }\n` +
        shader.fragmentShader
          .replace(
            "#include <normal_fragment_begin>",
            `#include <normal_fragment_begin>
            // CRITICAL: DoubleSide flips normal downward on back-facing blades!
            // Override AFTER faceDirection flip to 90% world-up + 10% blade normal
            // so sunlit blades stay soft & velvety instead of striping dark green!
            vec3 gUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
            normal = normalize(mix(normal, gUpView, 0.90));`
          )
          .replace(
            "#include <lights_fragment_end>",
            `#include <lights_fragment_end>
            // Slow-drifting cloud shadows matching ForestTerrain 1:1
            vec2 cPos = vGrassWorldXZ * 0.011 + vec2(uTime * 0.018, uTime * 0.008);
            float cn = gmNoise(cPos) * 0.65 + gmNoise(cPos * 2.1 + vec2(3.4, -1.9)) * 0.35;
            float cloudLit = smoothstep(0.36, 0.60, cn);

            // Real native Three.js PCFSoft tree & SUV shadow detection
            float sunLum = dot(reflectedLight.directDiffuse, vec3(0.333));
            float realLit = smoothstep(0.05, 0.22, sunLum);
            float combinedLit = realLit * mix(0.32, 1.0, cloudLit);

            // Rich multi-tone Ghibli meadow palette (linear equivalents):
            //   #285936 / #1d4d42 deep forest-teal shadows ONLY inside cast shadows / cloud bands
            //   #6da341 natural painterly olive-green midtone
            //   #c9de68 warm sunlit golden-chartreuse highlights
            vec3 colShadowDeep = vec3(0.012, 0.075, 0.056);  // ~#1d4d42 cool shadow
            vec3 colShadowMid  = vec3(0.021, 0.100, 0.037);  // ~#285936 deep forest green
            vec3 colOliveMid   = vec3(0.153, 0.366, 0.053);  // ~#6da341 olive-green midtone
            vec3 colSunBase    = vec3(0.285, 0.562, 0.068);  // matches ForestTerrain sunlit base
            vec3 colSunTip     = vec3(0.584, 0.730, 0.138);  // ~#c9de68 golden-chartreuse tips

            // Organic macro patches across meadow for rich non-flat painterly depth
            float patchNoise = gmNoise(vGrassWorldXZ * 0.034 + vec2(-4.2, 2.8));
            vec3 baseTone = mix(colOliveMid, colSunBase, smoothstep(0.22, 0.78, patchNoise) * 0.75 + 0.25);

            float tipFactor = smoothstep(0.18, 0.96, vBladeH);
            vec3 sunCol = mix(baseTone, colSunTip, clamp(tipFactor * (0.58 + vWave * 0.38) + (vJitter - 0.5) * 0.08, 0.0, 1.0));
            vec3 shadowCol = mix(colShadowDeep, colShadowMid, tipFactor * 0.72 + vWave * 0.18);

            // Crisp sunlit blade-tip catch right along tree/SUV/pole shadow edges
            float edgeCatch = smoothstep(0.02, 0.18, sunLum) * (1.0 - smoothstep(0.18, 0.42, sunLum)) * smoothstep(0.56, 0.98, vBladeH);
            vec3 dayGrass = mix(shadowCol, sunCol, combinedLit);
            dayGrass = mix(dayGrass, colSunTip, edgeCatch * 0.68 * cloudLit);

            float dayWeight = 1.0 - uIsNight;
            reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, dayGrass, dayWeight);
            reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(0.0), dayWeight * 0.94);
            reflectedLight.directSpecular *= (1.0 - dayWeight);`
          );
    };
    mat.customProgramCacheKey = () => "ghibli-velvet-grass-v3";

    return { grassMaterial: mat, grassUniforms: uniforms };
  }, [textures]);

  const flowerMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        fog: true,
        uniforms: {
          ...THREE.UniformsLib.fog,
          uSpriteTex: { value: flowerSpriteTex },
          uHeightTex: { value: textures.heightTex },
          uMaskTex: { value: textures.maskTex },
          uHeightGridSize: { value: new THREE.Vector2(...textures.heightGridSize) },
          uWorldSize: { value: new THREE.Vector2(...textures.worldSize) },
          uWorldHalf: { value: new THREE.Vector2(...textures.worldHalf) },
          uHeightMin: { value: HEIGHT_MIN },
          uHeightSpan: { value: HEIGHT_MAX - HEIGHT_MIN },
          uPatchSize: { value: FLOWER_PATCH_SIZE },
          uHalfPatch: { value: FLOWER_HALF_PATCH },
          uCenter: { value: new THREE.Vector3(-416, 5, 100) },
          uCarPos: { value: new THREE.Vector3(-416, 5, 100) },
          uTime: { value: 0 },
          uTint: { value: new THREE.Color("#ffffff") },
        },
        vertexShader: `
          attribute vec2 aBasePos;
          attribute vec3 aRand;
          #include <fog_pars_vertex>
          ${SHARED_GLSL_HELPERS}
          uniform float uPatchSize;
          uniform float uHalfPatch;

          varying vec2 vUv;

          void main() {
            vec2 rel = aBasePos - uCenter.xz;
            vec2 wrapped = mod(rel + uHalfPatch, uPatchSize) - uHalfPatch;
            vec2 worldXZ = uCenter.xz + wrapped;

            vec2 maskUv = clamp((worldXZ + uWorldHalf) / uWorldSize, 0.0, 1.0);
            vec4 maskData = texture2D(uMaskTex, maskUv);

            // Densest along roadsides & around meadows (peeks clearly above 0.40-0.85m grass!)
            float nearRoad = maskData.g;
            float keepProb = mix(0.76, 1.0, nearRoad);
            float show = step(aRand.z, keepProb) * smoothstep(0.55, 0.88, maskData.r);

            float distFromCenter = length(worldXZ - uCenter.xz);
            float distFade = 1.0 - smoothstep(32.0, 47.0, distFromCenter);

            // Flower heads sit clearly at 0.55m -> 0.90m (well above knee-high grass tips!)
            float s = mix(0.84, 1.12, aRand.y) * show * distFade;
            float groundY = sampleTerrainHeight(worldXZ) + 0.08;

            float cy = cos(aRand.x);
            float sy = sin(aRand.x);
            vec3 local = position * s;
            vec3 rotLocal = vec3(
              local.x * cy - local.z * sy,
              local.y,
              local.x * sy + local.z * cy
            );

            // Matching gentle breeze sway
            float waveBand = sin((worldXZ.x * 0.11 + worldXZ.y * 0.075) - uTime * 1.85);
            float sway = (waveBand * 0.55 + 0.45) * 0.19 * uv.y * s;
            rotLocal.xz += vec2(0.84, 0.54) * sway;

            // Gentle vehicle parting
            vec2 toSprite = worldXZ - uCarPos.xz;
            float carDist = length(toSprite);
            float pushMask = (1.0 - smoothstep(0.65, 2.2, carDist)) * smoothstep(0.05, 0.35, carDist);
            vec2 pushDir = carDist > 0.01 ? toSprite / carDist : vec2(1.0, 0.0);
            rotLocal.xz += pushDir * pushMask * 0.55 * uv.y * s;

            vec3 finalWorld = vec3(worldXZ.x + rotLocal.x, groundY + rotLocal.y, worldXZ.y + rotLocal.z);
            vec4 mvPosition = viewMatrix * vec4(finalWorld, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            vUv = uv;
            #include <fog_vertex>
          }
        `,
        fragmentShader: `
          #include <fog_pars_fragment>
          uniform sampler2D uSpriteTex;
          uniform vec3 uTint;
          varying vec2 vUv;

          void main() {
            vec4 texCol = texture2D(uSpriteTex, vUv);
            if (texCol.a < 0.35) discard;
            gl_FragColor = vec4(texCol.rgb * uTint, 1.0);
            #include <fog_fragment>
          }
        `,
      }),
    [textures, flowerSpriteTex]
  );

  useEffect(() => {
    grassUniformsRef.current = grassUniforms;
    flowerMatRef.current = flowerMaterial;
    return () => {
      grassUniformsRef.current = null;
      flowerMatRef.current = null;
      grassMaterial.dispose();
      flowerMaterial.dispose();
    };
  }, [grassMaterial, grassUniforms, flowerMaterial]);

  useFrame((state) => {
    const gu = grassUniformsRef.current;
    const fm = flowerMatRef.current;
    if (!gu || !fm) return;

    const st = useBoatStore.getState();
    const t = state.clock.elapsedTime;
    const inCar = st.hubMode !== "ROAMING";
    const cx = inCar ? carPhysics.x : hubPlayerState.x;
    const cy = inCar ? carPhysics.y : hubPlayerState.y;
    const cz = inCar ? carPhysics.z : hubPlayerState.z;

    gu.uTime.value = t;
    gu.uCenter.value.set(cx, cy, cz);
    gu.uCarPos.value.set(carPhysics.x, carPhysics.y, carPhysics.z);
    gu.uIsNight.value = st.timeOfDay === "night" ? 1.0 : 0.0;

    fm.uniforms.uTime.value = t;
    fm.uniforms.uCenter.value.set(cx, cy, cz);
    fm.uniforms.uCarPos.value.set(carPhysics.x, carPhysics.y, carPhysics.z);
    fm.uniforms.uTint.value.set(
      st.timeOfDay === "night"
        ? "#526882"
        : st.timeOfDay === "sunset"
          ? "#ffe2bf"
          : "#ffffff"
    );
  });

  return (
    <group>
      {/* 32,400 desktop / 12,544 mobile velvet 3-blade knee-high tufts (receives real shadows, 1 draw call!) */}
      <mesh
        geometry={grassGeo}
        material={grassMaterial}
        receiveShadow
        castShadow={false}
        frustumCulled={false}
      />

      {/* 5,776 desktop / 2,704 mobile crisp 2D painted wildflowers (alphaTest: 0.5, 1 draw call!) */}
      <mesh geometry={flowerGeo} material={flowerMaterial} frustumCulled={false} />
    </group>
  );
}
