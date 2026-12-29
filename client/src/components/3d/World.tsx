import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment, Stars } from "@react-three/drei";
import { Water } from "three/examples/jsm/objects/Water.js";
import { getChunksForRoute } from "../../config/chunksConfig";
import type {
  BuoyConfig,
  ChunkBridge,
  ChunkDock,
  ChunkDriftwood,
  ChunkRock,
  ChunkRockArch,
  ChunkWaterfall,
  RiverChunkConfig,
  SupplyDropConfig,
} from "../../config/chunksConfig";
import InstancedGLBForest from "./InstancedGLBForest";
import {
  AnimeSkyDome,
  FloatingPetals,
  GlidingBirds,
} from "./AnimeEffects";
import { IS_MOBILE_GPU } from "../../utils/device";
import { boatPhysics } from "../../store/boatInput";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import type { TimeOfDay, WorldMap } from "../../store/useBoatStore";
import { createSeamlessWaterNormalMap } from "../../utils/waterNormalTexture";
import {
  useRockPBR,
  useWoodPBR,
} from "../../hooks/usePBRTextures";

class EnvErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

interface TimePreset {
  bg: string;
  skyTop: string;
  fog: string;
  fogDensity: { hub: number; builder: number; river: number };
  ambient: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  lightPos: [number, number, number];
  lightIntensity: number;
  lightColor: string;
  sunColor: string;
  sunDiscColor: string;
  envPreset: "park" | "sunset" | "night";
  envIntensity: number;
}

const TIME_PRESETS: Record<TimeOfDay, TimePreset> = {
  day: {
    bg: "#7db2eb",
    skyTop: "#146ee0",
    fog: "#75a9d9", // Smooth atmospheric blue distance haze matching painted mountains
    fogDensity: { hub: 0.00095, builder: 0.0025, river: 0.0028 },
    ambient: 0.28,
    hemiSky: "#74baff", // Cool slate-blue sky fill for crisp shadows
    hemiGround: "#1d4d42", // Deep cool emerald-teal ground bounce
    hemiIntensity: 0.88,
    lightPos: [-68, 48, 34], // Dramatic upper-left ~32° sunlight casting long diagonal shadows right!
    lightIntensity: 3.05,
    lightColor: "#ffeed0", // Warm golden-hour-tilted Studio Ghibli key light
    sunColor: "#fff4d6",
    sunDiscColor: "#fffcf0",
    envPreset: "park",
    envIntensity: 0.56,
  },
  sunset: {
    bg: "#c7d4e6",
    skyTop: "#253e70",
    fog: "#dfd0bd",
    fogDensity: { hub: 0.00125, builder: 0.003, river: 0.0034 },
    ambient: 0.32,
    hemiSky: "#7ba7d6",
    hemiGround: "#2e3f3d",
    hemiIntensity: 0.88,
    lightPos: [64, 34, -88],
    lightIntensity: 2.4,
    lightColor: "#ffd2a0",
    sunColor: "#ffe0b5",
    sunDiscColor: "#fff4d6",
    envPreset: "sunset",
    envIntensity: 0.58,
  },
  night: {
    bg: "#0a1733",
    skyTop: "#04091b",
    fog: "#162d54",
    fogDensity: { hub: 0.0022, builder: 0.0044, river: 0.0048 },
    ambient: 0.24,
    hemiSky: "#3b82f6",
    hemiGround: "#0c2230",
    hemiIntensity: 0.65,
    lightPos: [-28, 40, -90],
    lightIntensity: 0.95,
    lightColor: "#bae6fd",
    sunColor: "#7dd3fc",
    sunDiscColor: "#f0f9ff",
    envPreset: "night",
    envIntensity: 0.38,
  },
};

const WATER_COLORS: Record<WorldMap, Record<TimeOfDay, string>> = {
  canyon: {
    day: "#14b8c4",    // Crystal-clear turquoise Ghibli river
    sunset: "#168aa0",
    night: "#0b2c47",
  },
  waterfall: {
    day: "#22d3ee",
    sunset: "#1895ab",
    night: "#0a2f4a",
  },
  night_lake: {
    day: "#0ea5c6",
    sunset: "#125c7d",
    night: "#081f38",
  },
};

function ridgeHash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function ridgeNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = ridgeHash(ix, iy);
  const b = ridgeHash(ix + 1, iy);
  const c = ridgeHash(ix, iy + 1);
  const d = ridgeHash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function ridgeFbm(x: number, y: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    v += amp * ridgeNoise(x * freq, y * freq);
    freq *= 2.05;
    amp *= 0.48;
  }
  return v;
}

/**
 * Smooth, layered, rolling anime mountain range ring (replaces sharp ConeGeometry pyramids).
 * Subdivided FBM-displaced ridge ribbon with painterly vertex colors:
 * sunlit emerald/yellow-green slopes (#6eb846), deep teal crevices (#1d524c),
 * and hazy distant blue-indigo peaks (#4d88c4).
 */
function buildMountainRidgeRing(
  innerR: number,
  outerR: number,
  maxHeight: number,
  seed: number,
  isFarLayer: boolean,
  isNight: boolean
): THREE.BufferGeometry {
  const segTheta = isFarLayer ? 128 : 144;
  const segRad = 12;
  const vertCount = (segTheta + 1) * (segRad + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const cSunlit = new THREE.Color(isNight ? "#1a3c4a" : isFarLayer ? "#69a5d4" : "#6eb846");
  const cCrevice = new THREE.Color(isNight ? "#0d1f33" : isFarLayer ? "#38689e" : "#1d524c");
  const cPeak = new THREE.Color(isNight ? "#243b66" : "#4d88c4");
  const tmp = new THREE.Color();

  for (let it = 0; it <= segTheta; it++) {
    const u = it / segTheta;
    const angle = u * Math.PI * 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    // Keep eastern ocean horizon slightly lower/open so coastal vista gleams
    const eastOpen = 0.28 + 0.72 * THREE.MathUtils.smoothstep(Math.abs(Math.atan2(sinA, cosA)) - 0.15, 0, 1.35);

    const n1 = ridgeFbm(cosA * 2.2 + seed, sinA * 2.2 + seed * 0.7);
    const n2 = ridgeFbm(cosA * 5.0 - seed * 0.4, sinA * 5.0 + seed);
    const ridgeCrest = (0.35 + Math.pow(n1, 1.2) * 0.75 + n2 * 0.25) * maxHeight * eastOpen;

    for (let ir = 0; ir <= segRad; ir++) {
      const v = ir / segRad;
      const r = THREE.MathUtils.lerp(innerR, outerR, v);
      // Smooth rounded rolling profile (zero sharp cone spikes!)
      const arch = Math.sin(v * Math.PI);
      const slopeWave = ridgeFbm(cosA * 4.5 + v * 2.1 + seed, sinA * 4.5 + v * 1.9);
      const y = arch * ridgeCrest * (0.72 + slopeWave * 0.42) - 3.5;

      const idx = it * (segRad + 1) + ir;
      positions[idx * 3] = cosA * r;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = sinA * r;

      // Painterly vertex shading (sunlit slopes, deep teal crevices, hazy blue peaks)
      const hNorm = THREE.MathUtils.clamp((y + 2) / Math.max(1, maxHeight * 0.92), 0, 1);
      const sunFacing = THREE.MathUtils.clamp(cosA * 0.55 - sinA * 0.65 + 0.5, 0, 1);
      const litFactor = THREE.MathUtils.clamp(sunFacing * 0.7 + slopeWave * 0.35, 0, 1);
      tmp.copy(cCrevice).lerp(cSunlit, litFactor);
      if (isFarLayer) {
        tmp.lerp(cPeak, 0.35 + hNorm * 0.45);
      } else {
        tmp.lerp(cPeak, THREE.MathUtils.smoothstep(hNorm, 0.58, 1.0) * 0.68);
      }
      colors[idx * 3] = tmp.r;
      colors[idx * 3 + 1] = tmp.g;
      colors[idx * 3 + 2] = tmp.b;
    }
  }

  for (let it = 0; it < segTheta; it++) {
    for (let ir = 0; ir < segRad; ir++) {
      const a = it * (segRad + 1) + ir;
      const b = (it + 1) * (segRad + 1) + ir;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildMountainShader(isFar: boolean, isNight: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(-68, 48, 34).normalize() },
      uRidgeLit: { value: new THREE.Color(isNight ? "#1b3a4a" : "#46825c") },
      uValleyShade: { value: new THREE.Color(isNight ? "#0d1f33" : "#234d59") },
      uHazeColor: { value: new THREE.Color(isNight ? "#162d54" : "#75a9d9") },
      uHazeAmount: { value: isFar ? 0.62 : 0.28 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uRidgeLit;
      uniform vec3 uValleyShade;
      uniform vec3 uHazeColor;
      uniform float uHazeAmount;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      float mHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float mNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x),
          mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // Brushstroke-like forested canopy bump pattern across ridges & valleys
        vec2 bp = vWorldPos.xz * 0.028 + vec2(vWorldPos.y * 0.014, -vWorldPos.y * 0.008);
        float brush = mNoise(bp) * 0.6 + mNoise(bp * 2.4 + vec2(4.1, -2.7)) * 0.4;
        float canopyDabs = mNoise(bp * 6.5) * 0.16 - 0.08;

        float ndl = dot(normalize(vWorldNormal), normalize(uSunDir)) * 0.5 + 0.5;
        float slopeSun = clamp(ndl * 0.85 + brush * 0.25 + canopyDabs, 0.0, 1.0);
        // Subtle painterly 2.5-tone transition between sunlit emerald-pine & cool teal-indigo valleys
        float band = smoothstep(0.32, 0.58, slopeSun);
        vec3 col = mix(uValleyShade, uRidgeLit, band);
        // Slight sunlit upper crest warmth
        float crest = smoothstep(0.68, 0.90, slopeSun);
        col = mix(col, uRidgeLit * vec3(1.18, 1.15, 0.95), crest * 0.42);

        // Smooth atmospheric blue distance haze blending straight into towering cumulus horizon
        float hFade = smoothstep(-4.0, 140.0, vWorldPos.y);
        float haze = clamp(uHazeAmount + (1.0 - hFade) * 0.26, 0.0, 0.84);
        col = mix(col, uHazeColor, haze);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function DistantMountains({ isNight }: { isNight: boolean }) {
  const { nearGeo, farGeo } = useMemo(
    () => ({
      nearGeo: buildMountainRidgeRing(138, 225, 52, 3.1, false, isNight),
      farGeo: buildMountainRidgeRing(210, 320, 78, 11.7, true, isNight),
    }),
    [isNight]
  );

  const nearMat = useMemo(() => buildMountainShader(false, isNight), [isNight]);
  const farMat = useMemo(() => buildMountainShader(true, isNight), [isNight]);

  useEffect(() => {
    return () => {
      nearGeo.dispose();
      farGeo.dispose();
      nearMat.dispose();
      farMat.dispose();
    };
  }, [nearGeo, farGeo, nearMat, farMat]);

  return (
    <group>
      <mesh geometry={nearGeo} material={nearMat} receiveShadow={false} />
      <mesh geometry={farGeo} material={farMat} receiveShadow={false} />
    </group>
  );
}

/**
 * Dynamic follow-cam directional sun light so tight +/-55m PCFSoft shadows stay
 * razor-sharp around the SUV / player across the entire 1600x1000 valley.
 */
function SunLightRig({
  lightPos,
  intensity,
  color,
  shadowSize,
}: {
  lightPos: [number, number, number];
  intensity: number;
  color: string;
  shadowSize: number;
}) {
  const dirRef = useRef<THREE.DirectionalLight>(null);
  const { scene } = useThree();
  const targetOffsetRef = useRef(new THREE.Vector3(...lightPos));
  const curOffsetRef = useRef(new THREE.Vector3(...lightPos));
  const targetColorRef = useRef(new THREE.Color(color));
  const targetIntensityRef = useRef(intensity);
  const targetObj = useMemo(() => new THREE.Object3D(), []);
  const smoothTargetRef = useRef(new THREE.Vector3(0, 0, 0));

  useEffect(() => {
    targetOffsetRef.current.set(...lightPos);
    targetColorRef.current.set(color);
    targetIntensityRef.current = intensity;
  }, [lightPos, color, intensity]);

  useEffect(() => {
    scene.add(targetObj);
    const d = dirRef.current;
    if (d) {
      d.target = targetObj;
    }
    return () => {
      scene.remove(targetObj);
    };
  }, [scene, targetObj]);

  useFrame((_, delta) => {
    const d = dirRef.current;
    if (!d) return;
    const st = useBoatStore.getState();
    const dt = Math.min(delta, 0.05);
    const smooth = 1 - Math.exp(-8 * dt);
    const lightLerp = 1 - Math.exp(-3.0 * dt);

    let tx = 0;
    let ty = 0;
    let tz = 0;
    if (st.gamePhase === "HUB_FOREST") {
      if (st.hubMode !== "ROAMING") {
        tx = carPhysics.x;
        ty = carPhysics.y;
        tz = carPhysics.z;
      } else {
        tx = hubPlayerState.x;
        ty = hubPlayerState.y;
        tz = hubPlayerState.z;
      }
    }

    const cur = smoothTargetRef.current;
    cur.x += (tx - cur.x) * smooth;
    cur.y += (ty - cur.y) * smooth;
    cur.z += (tz - cur.z) * smooth;

    const wetDim = st.isRaining && st.timeOfDay === "day" ? 0.78 : st.isRaining ? 0.88 : 1.0;
    curOffsetRef.current.lerp(targetOffsetRef.current, lightLerp);
    d.color.lerp(targetColorRef.current, lightLerp);
    d.intensity += (targetIntensityRef.current * wetDim - d.intensity) * lightLerp;

    targetObj.position.copy(cur);
    targetObj.updateMatrixWorld();
    d.position.set(
      cur.x + curOffsetRef.current.x,
      cur.y + curOffsetRef.current.y,
      cur.z + curOffsetRef.current.z
    );
  });

  return (
    <directionalLight
      ref={dirRef}
      position={lightPos}
      intensity={intensity}
      color={color}
      castShadow
      shadow-mapSize={[shadowSize, shadowSize]}
      shadow-camera-left={-65}
      shadow-camera-right={65}
      shadow-camera-top={65}
      shadow-camera-bottom={-65}
      shadow-camera-near={1}
      shadow-camera-far={240}
      shadow-bias={-0.0003}
      shadow-normalBias={0.035}
    />
  );
}

// Deterministic hash so adjacent cliff faces displace identically without cracks
function hash3(x: number, y: number, z: number, seed: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return (h - Math.floor(h)) * 2 - 1;
}

function createJaggedRockGeometry(
  scale: [number, number, number],
  seed: number,
  detail: number
): THREE.BufferGeometry {
  const base = new THREE.DodecahedronGeometry(1, detail);
  const nonIndexed = base.index ? base.toNonIndexed() : base;
  if (nonIndexed !== base) base.dispose();

  const pos = nonIndexed.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const qx = Math.round(x * 1000) / 1000;
    const qy = Math.round(y * 1000) / 1000;
    const qz = Math.round(z * 1000) / 1000;

    // Multi-layered strata ledges + rugged vertical canyon silhouettes
    const strata = Math.sin(y * 6.5 + seed) * 0.08;
    const jitter = 0.8 + (hash3(qx, qy, qz, seed) * 0.5 + 0.5) * 0.42 + strata;
    const ny = y > 0.58 ? 0.58 + (y - 0.58) * 0.45 : y;

    pos.setXYZ(i, x * jitter * scale[0], ny * jitter * scale[1], z * jitter * scale[2]);
  }

  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function JaggedRock({
  position,
  scale,
  rotation = [0, 0, 0],
  color,
  seed,
  detail = 1,
}: {
  position: [number, number, number];
  scale: [number, number, number];
  rotation?: [number, number, number];
  color: string;
  seed: number;
  detail?: number;
}) {
  const rockPBR = useRockPBR(2, 2);
  const geometry = useMemo(
    () => createJaggedRockGeometry(scale, seed, detail),
    [scale, seed, detail]
  );

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh position={position} rotation={rotation} geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial
        color={color}
        map={rockPBR.map}
        roughness={0.95}
      />
    </mesh>
  );
}

function OverheadTimberBridge({ bridge }: { bridge: ChunkBridge }) {
  const { z, height, span } = bridge;
  const bridgeWood = useWoodPBR(6, 1);
  return (
    <group position={[0, height, z]}>
      {/* Main wooden bridge span overhead */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[span + 6, 0.9, 4.2]} />
        <meshStandardMaterial
          color="#b8987c"
          map={bridgeWood.map}
          roughness={0.85}
        />
      </mesh>
      {/* Side guardrails */}
      {([-1.95, 1.95] as const).map((dz) => (
        <mesh key={dz} position={[0, 1.15, dz]}>
          <boxGeometry args={[span + 6, 0.26, 0.22]} />
          <meshStandardMaterial color="#3b2618" roughness={0.92} />
        </mesh>
      ))}
      {/* Trestle vertical support piers flanking the channel */}
      {([-span * 0.42, span * 0.42] as const).map((px) =>
        ([-1.5, 1.5] as const).map((dz) => (
          <mesh key={`${px}-${dz}`} position={[px, -height / 2, dz]} castShadow>
            <boxGeometry args={[0.9, height + 1.5, 0.9]} />
            <meshStandardMaterial color="#3b2618" roughness={0.94} />
          </mesh>
        ))
      )}
      {/* Diagonal cross-bracing */}
      {([-span * 0.42, span * 0.42] as const).map((px) => (
        <mesh
          key={`br-${px}`}
          position={[px > 0 ? px - 2.6 : px + 2.6, -2.8, 0]}
          rotation={[0, 0, px > 0 ? -0.68 : 0.68]}
        >
          <boxGeometry args={[0.55, 7.8, 2.8]} />
          <meshStandardMaterial color="#4a2e1b" roughness={0.92} />
        </mesh>
      ))}
      {/* Warm hanging bridge lanterns */}
      {([-6, 0, 6] as const).map((lx) => (
        <group key={lx} position={[lx, -1.2, 2.15]}>
          <mesh>
            <sphereGeometry args={[0.24, 10, 10]} />
            <meshStandardMaterial
              color="#fff3c4"
              emissive="#fbbf24"
              emissiveIntensity={2.6}
            />
          </mesh>
          <pointLight color="#fbbf24" intensity={10} distance={22} decay={2} />
        </group>
      ))}
    </group>
  );
}

function CanyonRockArch({ arch }: { arch: ChunkRockArch }) {
  const { z, height, span, color } = arch;
  const archRock = useRockPBR(3, 2);
  return (
    <group position={[0, 0, z]}>
      {/* Massive curved stone arch spanning high over the river */}
      <mesh position={[0, 0, 0]} rotation={[0, 0, 0]} castShadow receiveShadow>
        <torusGeometry args={[span * 0.56, 3.8, 7, 16, Math.PI]} />
        <meshStandardMaterial
          color={color}
          map={archRock.map}
          roughness={0.96}
        />
      </mesh>
      {/* Heavy pillar buttresses grounding the arch into both riverbanks */}
      {([-1, 1] as const).map((side) => (
        <mesh
          key={side}
          position={[side * (span * 0.56), height * 0.14, 0]}
          scale={[5.2, height * 0.36, 5.2]}
          castShadow
          receiveShadow
        >
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial
            color={color}
            map={archRock.map}
            roughness={0.96}
          />
        </mesh>
      ))}
    </group>
  );
}

function DriftwoodLogs({ logs }: { logs: ChunkDriftwood[] }) {
  return (
    <group>
      {logs.map((log) => (
        <mesh
          key={log.id}
          position={log.position}
          rotation={[0, log.rotY, Math.PI / 2]}
          castShadow
          receiveShadow
        >
          <cylinderGeometry args={[0.26, 0.34, log.length, 7]} />
          <meshStandardMaterial color="#5c4632" roughness={0.95} flatShading />
        </mesh>
      ))}
    </group>
  );
}

function InstancedReeds({
  zStart,
  zEnd,
  halfWidth,
  count,
}: {
  zStart: number;
  zEnd: number;
  halfWidth: number;
  count: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const r1 = (Math.sin(i * 19.3 + zStart) * 0.5 + 0.5);
      const r2 = (Math.cos(i * 27.1 + zEnd) * 0.5 + 0.5);
      const x = side * (halfWidth + 0.4 + r1 * 2.2);
      const z = zStart + (zEnd - zStart) * (i / count);
      const h = 0.7 + r2 * 1.1;
      dummy.position.set(x, h * 0.45, z);
      dummy.rotation.set((r1 - 0.5) * 0.25, r2 * Math.PI, (r2 - 0.5) * 0.25);
      dummy.scale.set(0.14, h, 0.14);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [zStart, zEnd, halfWidth, count]);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <coneGeometry args={[0.6, 1.5, 4]} />
      <meshStandardMaterial color="#3b5e35" roughness={0.95} flatShading />
    </instancedMesh>
  );
}

function WoodenDock({ dock }: { dock: ChunkDock }) {
  const [x, y, z] = dock.position;
  const { width, length, hasCamp } = dock;
  const pileOffsetX = width / 2 - 0.35;
  const pileOffsetZ = length / 2 - 0.3;
  const dockWood = useWoodPBR(2, 1);
  const flameRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!flameRef.current) return;
    const flicker = 0.85 + Math.sin(state.clock.elapsedTime * 12) * 0.2;
    flameRef.current.scale.set(flicker, 0.9 + (flicker - 0.85) * 1.4, flicker);
  });

  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, y, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, 0.14, length]} />
        <meshStandardMaterial
          color="#c8a684"
          map={dockWood.map}
          roughness={0.85}
        />
      </mesh>
      <mesh position={[0, y + 0.04, length / 2 - 0.08]}>
        <boxGeometry args={[width, 0.12, 0.16]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.88} />
      </mesh>
      <mesh position={[0, y + 0.04, -length / 2 + 0.08]}>
        <boxGeometry args={[width, 0.12, 0.16]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.88} />
      </mesh>
      {(
        [
          [-pileOffsetX, -pileOffsetZ],
          [0, -pileOffsetZ],
          [pileOffsetX, -pileOffsetZ],
          [-pileOffsetX, pileOffsetZ],
          [0, pileOffsetZ],
          [pileOffsetX, pileOffsetZ],
        ] as const
      ).map(([px, pz], i) => (
        <mesh key={i} position={[px, 0.1, pz]} castShadow>
          <cylinderGeometry args={[0.14, 0.16, 1.6, 8]} />
          <meshStandardMaterial color="#4a2e1b" roughness={0.95} flatShading />
        </mesh>
      ))}
      <mesh position={[width / 2 - 0.25, y + 0.65, length / 2 - 0.25]} castShadow>
        <cylinderGeometry args={[0.05, 0.06, 1.3, 6]} />
        <meshStandardMaterial color="#3b2618" roughness={0.9} />
      </mesh>
      <mesh position={[width / 2 - 0.25, y + 1.32, length / 2 - 0.25]}>
        <sphereGeometry args={[0.15, 10, 10]} />
        <meshStandardMaterial
          color="#ffe0a3"
          emissive="#ffb347"
          emissiveIntensity={2.8}
        />
      </mesh>
      <pointLight
        position={[width / 2 - 0.25, y + 1.32, length / 2 - 0.25]}
        color="#ffb347"
        intensity={12}
        distance={14}
        decay={2}
      />

      {hasCamp && (
        <group position={[dock.side === "left" ? -5.8 : 5.8, 1.55, 0.5]}>
          <mesh position={[0, 0.08, 0]}>
            <torusGeometry args={[0.6, 0.13, 6, 10]} />
            <meshStandardMaterial color="#57534e" roughness={0.95} flatShading />
          </mesh>
          <mesh position={[0, 0.16, 0]} rotation={[0, 0.4, Math.PI / 2]}>
            <cylinderGeometry args={[0.08, 0.09, 0.9, 6]} />
            <meshStandardMaterial color="#4a2e1b" roughness={0.95} />
          </mesh>
          <mesh position={[0, 0.16, 0]} rotation={[0, -0.7, Math.PI / 2]}>
            <cylinderGeometry args={[0.08, 0.09, 0.9, 6]} />
            <meshStandardMaterial color="#3b2416" roughness={0.95} />
          </mesh>
          <mesh ref={flameRef} position={[0, 0.52, 0]}>
            <coneGeometry args={[0.32, 0.82, 6]} />
            <meshStandardMaterial
              color="#fdba74"
              emissive="#f97316"
              emissiveIntensity={3.4}
              flatShading
            />
          </mesh>
          <pointLight
            position={[0, 0.9, 0]}
            color="#ff9f43"
            intensity={20}
            distance={18}
            decay={2}
          />
          <mesh position={[dock.side === "left" ? -2.0 : 2.0, 0.85, -2.8]} rotation={[0, 0.4, 0]} castShadow>
            <coneGeometry args={[1.6, 1.85, 4]} />
            <meshStandardMaterial color="#d97706" roughness={0.92} flatShading />
          </mesh>
        </group>
      )}
    </group>
  );
}

/**
 * Giant cascading waterfall with animated shimmer + rising mist spray particles at the base!
 */
function CoveWaterfall({ waterfall }: { waterfall: ChunkWaterfall }) {
  const ribbonMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const mistRefs = useRef<(THREE.Mesh | null)[]>([]);
  const mistCount = waterfall.mistCount ?? 16;

  const mistSeeds = useMemo(
    () =>
      Array.from({ length: mistCount }, (_, i) => ({
        x: ((i / Math.max(1, mistCount - 1)) - 0.5) * waterfall.width * 1.15,
        phase: (i * 0.37) % 1,
        speed: 0.25 + (i % 4) * 0.08,
      })),
    [mistCount, waterfall.width]
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (ribbonMatRef.current) {
      ribbonMatRef.current.emissiveIntensity = 0.42 + Math.sin(t * 5.2) * 0.14;
    }
    for (let i = 0; i < mistSeeds.length; i++) {
      const m = mistRefs.current[i];
      const s = mistSeeds[i];
      if (!m) continue;
      const p = (t * s.speed + s.phase) % 1;
      m.position.set(
        s.x + Math.sin(t * 0.8 + i) * 0.9,
        0.5 + p * 7.2,
        1.8 + p * 3.8
      );
      m.scale.setScalar(1.4 + p * 2.8);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.sin(p * Math.PI) * 0.34;
    }
  });

  const [x, y, z] = waterfall.position;
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, y, 0]}>
        <planeGeometry args={[waterfall.width, waterfall.height]} />
        <meshStandardMaterial
          ref={ribbonMatRef}
          color="#e0f2fe"
          emissive="#7dd3fc"
          emissiveIntensity={0.45}
          roughness={0.18}
          metalness={0.1}
          transparent
          opacity={0.82}
        />
      </mesh>
      {/* Rising mist spray puffs billowing at the waterfall plunge pool */}
      {mistSeeds.map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            mistRefs.current[i] = el;
          }}
        >
          <sphereGeometry args={[1.0, 8, 8]} />
          <meshBasicMaterial
            color="#f0f9ff"
            transparent
            opacity={0.2}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

function SupplyDropCrate({ drop }: { drop: SupplyDropConfig }) {
  const crateRef = useRef<THREE.Group>(null);
  const beamRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (crateRef.current) {
      crateRef.current.position.y = drop.position[1] + Math.sin(t * 2.2) * 0.1;
      crateRef.current.rotation.y = t * 0.65;
    }
    if (beamRef.current) {
      const mat = beamRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.24 + Math.sin(t * 3.1) * 0.08;
    }
  });

  return (
    <group position={[drop.position[0], 0, drop.position[2]]}>
      <group ref={crateRef} position={[0, drop.position[1], 0]}>
        <mesh castShadow>
          <boxGeometry args={[1.05, 0.72, 1.05]} />
          <meshStandardMaterial color="#8d5b34" roughness={0.8} flatShading />
        </mesh>
        <mesh>
          <boxGeometry args={[1.09, 0.14, 1.09]} />
          <meshStandardMaterial
            color={drop.beaconColor}
            emissive={drop.beaconColor}
            emissiveIntensity={1.6}
          />
        </mesh>
      </group>
      <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.75, 1.08, 24]} />
        <meshBasicMaterial
          color={drop.beaconColor}
          transparent
          opacity={0.62}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={beamRef} position={[0, 12, 0]}>
        <cylinderGeometry args={[0.16, 0.68, 24, 12, 1, true]} />
        <meshBasicMaterial
          color={drop.beaconColor}
          transparent
          opacity={0.25}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <pointLight
        position={[0, 1.6, 0]}
        color={drop.beaconColor}
        intensity={12}
        distance={16}
        decay={2}
      />
    </group>
  );
}

/**
 * Cascading purple Wisteria flower vines draping down over the canyon cliffs
 * along the turquoise Ghibli river (single InstancedMesh per chunk!).
 */
function WisteriaVines({
  zStart,
  zEnd,
  halfWidth,
}: {
  zStart: number;
  zEnd: number;
  halfWidth: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const count = IS_MOBILE_GPU ? 42 : 78;

  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const frac = (i / count);
      const z = zStart + (zEnd - zStart) * frac + Math.sin(i * 4.3) * 2.5;
      const x = side * (halfWidth + 2.4 + Math.sin(i * 2.7) * 1.4);
      const y = 6.5 + (i % 5) * 1.85;
      const len = 1.6 + (i % 4) * 0.75;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, i * 0.9, Math.sin(i * 1.3) * 0.08);
      dummy.scale.set(0.65, len, 0.65);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);

      // Rich lavender -> royal violet -> soft pink-lilac wisteria cascade
      const palette = ["#c084fc", "#a855f7", "#e879f9", "#d8b4fe"];
      col.set(palette[i % palette.length]);
      im.setColorAt(i, col);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }, [count, zStart, zEnd, halfWidth]);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <coneGeometry args={[0.85, 1.4, 5]} />
      <meshStandardMaterial color="#ffffff" roughness={0.85} flatShading />
    </instancedMesh>
  );
}

function ChannelBuoy({ buoy }: { buoy: BuoyConfig }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (!ref.current) return;
    ref.current.position.y =
      Math.sin(state.clock.elapsedTime * 2.1 + buoy.position[1] * 0.2) * 0.08;
  });
  return (
    <group ref={ref} position={[buoy.position[0], 0, buoy.position[1]]}>
      <mesh position={[0, 0.16, 0]}>
        <cylinderGeometry args={[0.24, 0.36, 0.42, 8]} />
        <meshStandardMaterial color="#334155" roughness={0.65} flatShading />
      </mesh>
      <mesh position={[0, 0.56, 0]}>
        <cylinderGeometry args={[0.04, 0.06, 0.5, 6]} />
        <meshStandardMaterial color="#1e293b" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.88, 0]}>
        <sphereGeometry args={[0.17, 10, 10]} />
        <meshStandardMaterial
          color={buoy.color}
          emissive={buoy.color}
          emissiveIntensity={3.2}
        />
      </mesh>
      <pointLight position={[0, 0.9, 0]} color={buoy.color} intensity={8} distance={10} decay={2} />
    </group>
  );
}

function Fireflies({
  zStart,
  zEnd,
  count = 20,
}: {
  zStart: number;
  zEnd: number;
  count?: number;
}) {
  const meshRefs = useRef<(THREE.Mesh | null)[]>([]);
  const seeds = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: Math.sin(i * 4.13) * 12.5,
        y: 1.0 + ((i * 0.73) % 5.5),
        z: zStart + ((zEnd - zStart) * (i + 0.5)) / count,
        phase: i * 1.1,
        speed: 0.65 + (i % 4) * 0.25,
      })),
    [count, zStart, zEnd]
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (let i = 0; i < seeds.length; i++) {
      const m = meshRefs.current[i];
      const f = seeds[i];
      if (!m) continue;
      m.position.set(
        f.x + Math.sin(t * f.speed + f.phase) * 1.1,
        f.y + Math.cos(t * f.speed * 0.8 + f.phase) * 0.55,
        f.z + Math.sin(t * 0.4 + f.phase) * 1.2
      );
      const pulse = 0.75 + Math.sin(t * 3.2 + f.phase) * 0.45;
      m.scale.setScalar(pulse);
    }
  });

  return (
    <group>
      {seeds.map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            meshRefs.current[i] = el;
          }}
        >
          <sphereGeometry args={[0.09, 6, 6]} />
          <meshStandardMaterial
            color="#fef08a"
            emissive="#facc15"
            emissiveIntensity={3.0}
          />
        </mesh>
      ))}
    </group>
  );
}

function RiverChunk({
  chunk,
  collectedDropIds,
  isNight,
}: {
  chunk: RiverChunkConfig;
  collectedDropIds: string[];
  isNight: boolean;
}) {
  const showDrop =
    chunk.supplyDrop && !collectedDropIds.includes(chunk.supplyDrop.id);
  const treeInstances = useMemo(
    () =>
      chunk.trees.map((t, i) => ({
        x: t.position[0],
        y: t.position[1],
        z: t.position[2],
        scale: Math.max(0.75, Math.min(1.45, t.scale * 0.68)),
        rotY: t.rotationY,
        tint: Math.sin(i * 19.7 + chunk.index * 7) * 0.5 + 0.5,
      })),
    [chunk.trees, chunk.index]
  );
  return (
    <group>
      {chunk.rocks.map((rock: ChunkRock) => (
        <JaggedRock
          key={rock.id}
          position={rock.position}
          scale={rock.scale}
          rotation={rock.rotation}
          color={rock.color}
          seed={rock.seed}
          detail={rock.detail}
        />
      ))}
      <InstancedGLBForest
        instances={treeInstances}
        castShadow={!IS_MOBILE_GPU}
        receiveShadow
        baseScale={1}
      />
      {chunk.reedCount && (
        <InstancedReeds
          zStart={chunk.zStart}
          zEnd={chunk.zEnd}
          halfWidth={chunk.riverHalfWidth}
          count={chunk.reedCount}
        />
      )}
      <WisteriaVines
        zStart={chunk.zStart}
        zEnd={chunk.zEnd}
        halfWidth={chunk.riverHalfWidth}
      />
      {chunk.bridge && <OverheadTimberBridge bridge={chunk.bridge} />}
      {chunk.rockArch && <CanyonRockArch arch={chunk.rockArch} />}
      {chunk.driftwood && <DriftwoodLogs logs={chunk.driftwood} />}
      {chunk.dock && <WoodenDock dock={chunk.dock} />}
      {chunk.waterfall && <CoveWaterfall waterfall={chunk.waterfall} />}
      {chunk.twinWaterfalls?.map((wf, idx) => (
        <CoveWaterfall key={`${chunk.id}-twf-${idx}`} waterfall={wf} />
      ))}
      {chunk.buoys?.map((buoy) => (
        <ChannelBuoy key={buoy.id} buoy={buoy} />
      ))}
      {(chunk.hasFireflies || isNight) && (
        <Fireflies
          zStart={chunk.zStart}
          zEnd={chunk.zEnd}
          count={chunk.fireflyCount ?? 18}
        />
      )}
      {showDrop && chunk.supplyDrop && (
        <SupplyDropCrate drop={chunk.supplyDrop} />
      )}
    </group>
  );
}

/**
 * Streams currentChunk and nextChunk from the active 8-zone route config.
 */
function ChunkStreamer() {
  const selectedRoute = useBoatStore((state) => state.selectedRoute);
  const currentChunkIndex = useBoatStore((state) => state.currentChunkIndex);
  const collectedDropIds = useBoatStore((state) => state.collectedDropIds);
  const isNight = useBoatStore((state) => state.timeOfDay === "night");
  const worldGroupRef = useRef<THREE.Group>(null);

  const activeChunks = useMemo(() => {
    const chunks = getChunksForRoute(selectedRoute);
    const list: RiverChunkConfig[] = [];
    const current = chunks[currentChunkIndex];
    const next = chunks[currentChunkIndex + 1];
    if (current) list.push(current);
    if (next) list.push(next);
    return list;
  }, [selectedRoute, currentChunkIndex]);

  useFrame(() => {
    if (!worldGroupRef.current) return;
    worldGroupRef.current.position.x = -boatPhysics.worldX;
    worldGroupRef.current.position.z = -boatPhysics.worldZ;
  });

  return (
    <group ref={worldGroupRef}>
      {activeChunks.map((chunk) => (
        <RiverChunk
          key={chunk.id}
          chunk={chunk}
          collectedDropIds={collectedDropIds}
          isNight={isNight}
        />
      ))}
    </group>
  );
}

function MapScenery({ map }: { map: WorldMap }) {
  if (map === "canyon") {
    return <ChunkStreamer />;
  }

  return (
    <group>
      <mesh position={[0, 7, -26]} receiveShadow>
        <boxGeometry args={[28, 15, 8]} />
        <meshStandardMaterial color="#4b5563" roughness={0.95} />
      </mesh>
    </group>
  );
}

/**
 * Real planar-reflective Three.js Water driven by our procedural seamless DataTexture wave normal map.
 * Reflects cliffs, sky dome, sun/moon, and glowing cabin lights cleanly with zero external assets!
 */
function ReflectiveWater({
  waterColor,
  sunColor,
  sunPosition,
  texSize,
}: {
  waterColor: string;
  sunColor: string;
  sunPosition: [number, number, number];
  texSize: number;
}) {
  const { scene } = useThree();
  const containerRef = useRef<THREE.Group>(null);
  const waterRef = useRef<Water | null>(null);
  const waterNormals = useMemo(() => createSeamlessWaterNormalMap(256), []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const geo = new THREE.PlaneGeometry(420, 420);
    const w = new Water(geo, {
      textureWidth: texSize,
      textureHeight: texSize,
      waterNormals,
      sunDirection: new THREE.Vector3(10, 20, 10).normalize(),
      sunColor: new THREE.Color("#fff4d6"),
      waterColor: new THREE.Color("#163b4f"),
      distortionScale: 2.1,
      fog: scene.fog !== undefined,
    });
    w.rotation.x = -Math.PI / 2;
    w.position.y = 0;
    (w.material as THREE.ShaderMaterial).uniforms.size.value = 1.65;
    container.add(w);
    waterRef.current = w;

    return () => {
      container.remove(w);
      waterRef.current = null;
      w.geometry.dispose();
      (w.material as THREE.Material).dispose();
    };
  }, [waterNormals, scene, texSize]);

  useEffect(() => {
    return () => {
      waterNormals.dispose();
    };
  }, [waterNormals]);

  useEffect(() => {
    const w = waterRef.current;
    if (!w) return;
    const uniforms = (w.material as THREE.ShaderMaterial).uniforms;
    uniforms.waterColor.value.set(waterColor);
    uniforms.sunColor.value.set(sunColor);
    uniforms.sunDirection.value.set(...sunPosition).normalize();
  }, [waterColor, sunColor, sunPosition]);

  useFrame((_, delta) => {
    const w = waterRef.current;
    if (!w) return;
    const uniforms = (w.material as THREE.ShaderMaterial).uniforms;
    const dt = Math.min(delta, 0.05);
    uniforms.time.value += dt * (0.42 + Math.abs(boatPhysics.speed) * 0.06);
  });

  return <group ref={containerRef} />;
}

function lerpAtmosphere(
  bgObj: THREE.Color | null,
  fogObj: THREE.FogExp2 | null,
  ambObj: THREE.AmbientLight | null,
  hemiObj: THREE.HemisphereLight | null,
  tBg: THREE.Color,
  tFog: THREE.Color,
  tSky: THREE.Color,
  tGnd: THREE.Color,
  tDen: number,
  tAmb: number,
  tHemi: number,
  a: number
): void {
  if (bgObj) bgObj.lerp(tBg, a);
  if (fogObj) {
    fogObj.color.lerp(tFog, a);
    fogObj.density += (tDen - fogObj.density) * a;
  }
  if (ambObj) ambObj.intensity += (tAmb - ambObj.intensity) * a;
  if (hemiObj) {
    hemiObj.color.lerp(tSky, a);
    hemiObj.groundColor.lerp(tGnd, a);
    hemiObj.intensity += (tHemi - hemiObj.intensity) * a;
  }
}

function SmoothAtmosphereRig({
  bg,
  fog,
  fogDensity,
  ambient,
  hemiSky,
  hemiGround,
  hemiIntensity,
}: {
  bg: string;
  fog: string;
  fogDensity: number;
  ambient: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
}) {
  const bgRef = useRef<THREE.Color>(null);
  const fogRef = useRef<THREE.FogExp2>(null);
  const ambRef = useRef<THREE.AmbientLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const tBg = useRef(new THREE.Color(bg));
  const tFog = useRef(new THREE.Color(fog));
  const tSky = useRef(new THREE.Color(hemiSky));
  const tGnd = useRef(new THREE.Color(hemiGround));
  const tDen = useRef(fogDensity);
  const tAmb = useRef(ambient);
  const tHemi = useRef(hemiIntensity);

  useEffect(() => {
    tBg.current.set(bg);
    tFog.current.set(fog);
    tSky.current.set(hemiSky);
    tGnd.current.set(hemiGround);
    tDen.current = fogDensity;
    tAmb.current = ambient;
    tHemi.current = hemiIntensity;
  }, [bg, fog, fogDensity, ambient, hemiSky, hemiGround, hemiIntensity]);

  useFrame((_, delta) => {
    const a = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    lerpAtmosphere(
      bgRef.current,
      fogRef.current,
      ambRef.current,
      hemiRef.current,
      tBg.current,
      tFog.current,
      tSky.current,
      tGnd.current,
      tDen.current,
      tAmb.current,
      tHemi.current,
      a
    );
  });

  return (
    <>
      <color ref={bgRef} attach="background" args={[bg]} />
      <fogExp2 ref={fogRef} attach="fog" args={[fog, fogDensity]} />
      <ambientLight ref={ambRef} intensity={ambient} />
      <hemisphereLight
        ref={hemiRef}
        color={hemiSky}
        groundColor={hemiGround}
        intensity={hemiIntensity}
      />
    </>
  );
}

export default function World() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const map = useBoatStore((state) => state.map);
  const timeOfDay = useBoatStore((state) => state.timeOfDay);
  const quality = useBoatStore((state) => state.graphicsQuality);
  const isRaining = useBoatStore((state) => state.isRaining);

  const preset = TIME_PRESETS[timeOfDay];
  const waterColor = WATER_COLORS[map][timeOfDay];
  const isNight = timeOfDay === "night";
  const baseDensity =
    gamePhase === "HUB_FOREST"
      ? preset.fogDensity.hub
      : gamePhase === "BOAT_BUILDER"
        ? preset.fogDensity.builder
        : preset.fogDensity.river;
  const fogDensity = isRaining ? baseDensity * 1.38 : baseDensity;
  const shadowSize = quality === "lite" ? 1024 : 2048;
  const waterTexSize = quality === "lite" ? 256 : 512;
  const discPos = useMemo<[number, number, number]>(() => {
    const v = new THREE.Vector3(...preset.lightPos).normalize().multiplyScalar(175);
    return [v.x, Math.max(12, v.y), v.z];
  }, [preset.lightPos]);

  return (
    <>
      <SmoothAtmosphereRig
        bg={preset.bg}
        fog={preset.fog}
        fogDensity={fogDensity}
        ambient={preset.ambient}
        hemiSky={preset.hemiSky}
        hemiGround={preset.hemiGround}
        hemiIntensity={preset.hemiIntensity}
      />

      <AnimeSkyDome timeOfDay={timeOfDay} sunPos={preset.lightPos} />
      <GlidingBirds />
      <FloatingPetals />

      {/* Luminous Moon disc at Night (Day/Sunset sun disc renders seamlessly inside AnimeSkyDome!) */}
      {isNight && (
        <mesh position={discPos}>
          <sphereGeometry args={[10, 20, 20]} />
          <meshBasicMaterial color={preset.sunDiscColor} toneMapped={false} fog={false} />
        </mesh>
      )}

      {gamePhase === "HUB_FOREST" ? (
        <group scale={[4.2, 3.1, 3.6]}>
          <DistantMountains isNight={isNight} />
        </group>
      ) : (
        <DistantMountains isNight={isNight} />
      )}

      <EnvErrorBoundary>
        <Suspense fallback={null}>
          <Environment
            preset={preset.envPreset}
            environmentIntensity={preset.envIntensity}
          />
        </Suspense>
      </EnvErrorBoundary>

      <SunLightRig
        lightPos={preset.lightPos}
        intensity={preset.lightIntensity}
        color={preset.lightColor}
        shadowSize={shadowSize}
      />

      {isNight && <Stars radius={125} depth={45} count={3200} factor={4} fade />}

      {gamePhase === "RIVER_VOYAGE" && <MapScenery map={map} />}
      {gamePhase !== "HUB_FOREST" && (
        <ReflectiveWater
          waterColor={waterColor}
          sunColor={preset.sunColor}
          sunPosition={preset.lightPos}
          texSize={waterTexSize}
        />
      )}
    </>
  );
}
