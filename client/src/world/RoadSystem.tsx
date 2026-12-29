import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  useAsphaltPBR,
  useSandPBR,
} from "../hooks/usePBRTextures";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import { getTerrainHeight, sampleRoadSpline } from "./terrainUtils";
import type { ForestMapData, RoadDef, RoadSurface } from "./terrainUtils";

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

function buildRoadRibbon(road: RoadDef, mapData: ForestMapData, extraHalfWidth = 0): THREE.BufferGeometry {
  const pts = sampleRoadSpline(road, 3.0);
  const n = pts.length;
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];
  const half = road.width / 2 + extraHalfWidth;
  let dist = 0;

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (i > 0) {
      const prev = pts[i - 1];
      dist += Math.hypot(p.x - prev.x, p.z - prev.z);
    }
    const vIdx = i * 6;
    const lx = p.x - p.nx * half;
    const lz = p.z - p.nz * half;
    const rx = p.x + p.nx * half;
    const rz = p.z + p.nz * half;
    const y = Math.max(p.y, getTerrainHeight(p.x, p.z, mapData)) + 0.16;
    positions[vIdx] = lx;
    positions[vIdx + 1] = y;
    positions[vIdx + 2] = lz;
    positions[vIdx + 3] = rx;
    positions[vIdx + 4] = y;
    positions[vIdx + 5] = rz;

    const uIdx = i * 4;
    const v = dist / 9.5; // Tighter tiling so brush streaks, wheel wear & cracks read clearly!
    uvs[uIdx] = 0;
    uvs[uIdx + 1] = v;
    uvs[uIdx + 2] = 1;
    uvs[uIdx + 3] = v;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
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
      out.push({ key: `${obj.uuid}-${idx++}`, geo: g, mat });
    });
    return out;
  }, [gltf.scene]);

  useEffect(() => {
    return () => {
      for (const p of parts) {
        p.geo.dispose();
        p.mat.dispose();
      }
    };
  }, [parts]);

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
    for (let i = 0; i < poles.length - 1; i++) {
      const a = poles[i];
      const b = poles[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      // Only span consecutive poles on the same road stretch
      if (dist > 62 || dist < 6) continue;

      for (const wireOff of [-0.62, 0.62] as const) {
        const ax = a.x + Math.sin(a.rotY) * wireOff;
        const az = a.z + Math.cos(a.rotY) * wireOff;
        const ay = a.y + 7.55;
        const bx = b.x + Math.sin(b.rotY) * wireOff;
        const bz = b.z + Math.cos(b.rotY) * wireOff;
        const by = b.y + 7.55;
        const sagMax = Math.min(2.4, dist * 0.042);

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
      <lineBasicMaterial color="#1e2430" transparent opacity={0.78} />
    </lineSegments>
  );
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

  const surface: RoadSurface = road.surface;
  const isGravel = surface === "gravel";
  const overlayTex = surface === "asphalt_yellow" ? asphaltOverlay : tarmacOverlay;

  const roadMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({
      color: isGravel ? "#e6d2b5" : "#c5ccd8",
      map: isGravel ? sandPBR.map : asphaltPBR.map,
      roughness: isGravel ? 0.92 : 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    if (!isGravel) {
      // Shift asphalt shadows smoothly to cool slate-blue (#2b445e) matching Ghibli concept art!
      const isNightU = { value: 0 };
      m.userData.isNightU = isNightU;
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uIsNight = isNightU;
        shader.fragmentShader =
          `uniform float uIsNight;\n` +
          shader.fragmentShader.replace(
            "#include <lights_fragment_end>",
            `#include <lights_fragment_end>
            float rSunLum = dot(reflectedLight.directDiffuse, vec3(0.333));
            float rShadow = 1.0 - smoothstep(0.05, 0.24, rSunLum);
            vec3 coolSlate = vec3(0.024, 0.058, 0.112); // linear ~ #2b445e
            float rDayW = (1.0 - uIsNight) * rShadow;
            reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, coolSlate * 2.2, rDayW * 0.72);`
          );
      };
      m.customProgramCacheKey = () => "ghibli-road-cool-shadow-v1";
    }
    return m;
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
      m.userData.isNightU.value = st.timeOfDay === "night" ? 1.0 : 0.0;
    }
  });

  return (
    <group>
      {!isGravel && (
        <mesh geometry={shoulderGeo} position={[0, -0.015, 0]} receiveShadow>
          <meshStandardMaterial
            color="#a89b82"
            roughness={0.95}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
      <mesh geometry={geo} material={roadMat} receiveShadow />
      {!isGravel && (
        <mesh geometry={geo} receiveShadow>
          <meshStandardMaterial
            map={overlayTex}
            transparent
            depthWrite={false}
            roughness={0.86}
            polygonOffset
            polygonOffsetFactor={-4}
            polygonOffsetUnits={-4}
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
  const asphaltOverlay = useMemo(() => createLaneOverlayTexture("asphalt_yellow"), []);
  const tarmacOverlay = useMemo(() => createLaneOverlayTexture("alpine_tarmac"), []);
  const chevronMap = useMemo(() => createChevronSignTexture(), []);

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
        const minClear = other.road.width * 0.65 + 4.0;
        for (let k = 0; k < other.pts.length; k++) {
          const op = other.pts[k];
          if (Math.hypot(x - op.x, z - op.z) < minClear) return true;
        }
      }
      return false;
    };

    for (let a = 0; a < allSampled.length; a++) {
      for (let b = a + 1; b < allSampled.length; b++) {
        const ga = allSampled[a];
        const gb = allSampled[b];
        for (let i = 0; i < ga.pts.length; i += 2) {
          const pa = ga.pts[i];
          for (let j = 0; j < gb.pts.length; j += 2) {
            const pb = gb.pts[j];
            if (Math.hypot(pa.x - pb.x, pa.z - pb.z) < 8.5) {
              const mx = (pa.x + pb.x) / 2;
              const mz = (pa.z + pb.z) / 2;
              if (!junc.some((existing) => Math.hypot(existing.x - mx, existing.z - mz) < 16)) {
                const rad = Math.max(ga.road.width, gb.road.width) * 0.72 + 1.8;
                junc.push({
                  x: mx,
                  y: Math.max((pa.y + pb.y) / 2, getTerrainHeight(mx, mz, mapData)) + 0.19,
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
        const midY = Math.max((a.y + b.y) / 2, getTerrainHeight(midX, midZ, mapData));
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz) + 0.12;
        const rotZ = Math.atan2(dx, dz);
        // guardrail_coastal.glb spans 4.0m along local +X axis -> rotY = atan2(-dz, dx)
        const rotX = Math.atan2(-dz, dx);

        const lx = midX - a.nx * off;
        const lz = midZ - a.nz * off;
        if (!hitsAnyOtherRoad(lx, lz, rIdx)) {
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
        if (!hitsAnyOtherRoad(rx, rz, rIdx)) {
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

        // Line key coastal/town stretches with utility poles every ~40m (10 segments * 4m)
        if (isPoleRoad && i > 1 && i % 10 === 0 && pl.length < (IS_MOBILE_GPU ? 45 : 85)) {
          const px = midX - a.nx * (road.width / 2 + 2.4);
          const pz = midZ - a.nz * (road.width / 2 + 2.4);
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
                y: Math.max(a.y, getTerrainHeight(sx, sz, mapData)) + 1.45,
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

      {junctions.map((jc, i) => (
        <mesh
          key={`junc-${i}`}
          position={[jc.x, jc.y, jc.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
        >
          <circleGeometry args={[jc.r, 20]} />
          <meshStandardMaterial
            color="#a6adb8"
            map={asphaltPadPBR.map}
            roughness={0.85}
            polygonOffset
            polygonOffsetFactor={-3}
            polygonOffsetUnits={-3}
          />
        </mesh>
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
