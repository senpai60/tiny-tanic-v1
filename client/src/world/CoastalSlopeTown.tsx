import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { Text, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import { registerBoxObstacles } from "./obstacleColliders";
import type { BoxObstacle } from "./obstacleColliders";
import { getTerrainHeight, sampleRoadSpline } from "./terrainUtils";

const HOUSE_TILE_PATH = "/models/house_coast_tile.glb";
const HOUSE_WOOD_PATH = "/models/house_coast_wood.glb";
const HOUSE_TERRA_PATH = "/models/house_coast_terra.glb";
const POLE_PATH = "/models/utility_pole.glb";
const VENDING_PATH = "/models/prop_vending_jp.glb";
const LAMP_PATH = "/models/streetlamp_town.glb";

// Organic alternating patterns so roofs never read as stiff repeating stripes
const NORTH_PATTERN: ReadonlyArray<0 | 1 | 2> = [0, 1, 2, 0, 2, 1, 1, 0, 2, 0, 1, 2, 0, 2, 1, 0, 2, 1, 0, 1, 2];
const SOUTH_PATTERN: ReadonlyArray<0 | 1 | 2> = [1, 0, 2, 1, 0, 0, 2, 1, 2, 0, 1, 0, 2, 1, 0, 2, 1, 0, 2, 1, 0];

class CoastalBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * 3-step Ghibli cel-shading ramp for sunlit plaster walls & painted roofs.
 */
function createToonRamp(): THREE.DataTexture {
  const data = new Uint8Array([
    144, 144, 144, 255, // Cool crisp shadow side
    210, 210, 210, 255, // Soft painted mid-tone
    255, 255, 255, 255, // Sunlit highlight
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Ultra-lightweight 2D painted Ghibli bush & coastal foliage card CanvasTexture.
 * Rendered on crossed '+' quads (only 4 tris per bush!) so they stay lush and full
 * from EVERY camera angle while saving massive GPU/mobile hardware budget.
 */
function createPaintedBushTexture(withFlowers: boolean): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, S, S);

  const puffs = [
    { x: 128, y: 178, r: 78, col: "#1d5d46" },
    { x: 64,  y: 188, r: 58, col: "#1b5544" },
    { x: 192, y: 188, r: 58, col: "#1b5544" },
    { x: 90,  y: 146, r: 58, col: "#2f7d46" },
    { x: 166, y: 148, r: 56, col: "#2b7344" },
    { x: 128, y: 116, r: 60, col: "#449945" },
    { x: 66,  y: 152, r: 46, col: "#3c8d45" },
    { x: 190, y: 154, r: 46, col: "#3c8d45" },
    { x: 98,  y: 96,  r: 42, col: "#74c245" },
    { x: 156, y: 100, r: 40, col: "#6ab843" },
    { x: 128, y: 78,  r: 36, col: "#a9e055" },
    { x: 82,  y: 116, r: 28, col: "#9dd84e" },
    { x: 174, y: 116, r: 30, col: "#a4dc50" },
  ];

  // Crisp Ghibli warm-charcoal ink edge silhouette
  ctx.fillStyle = "#222923";
  for (const p of puffs) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Painted cel-stepped foliage puffs
  for (const p of puffs) {
    ctx.fillStyle = p.col;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Painterly scalloped leaf flecks along top sunlit rim
  for (let i = 0; i < 42; i++) {
    const a = -Math.PI + (i / 41) * Math.PI;
    const rad = 60 + hash01(i * 11.3) * 44;
    const lx = 128 + Math.cos(a) * rad;
    const ly = 152 + Math.sin(a) * (rad * 0.85);
    ctx.fillStyle = i % 3 === 0 ? "#c8f066" : "#88ce48";
    ctx.beginPath();
    ctx.ellipse(lx, ly, 8 + hash01(i * 5) * 6, 5 + hash01(i * 7) * 3, a, 0, Math.PI * 2);
    ctx.fill();
  }

  if (withFlowers) {
    const fCols = ["#fffdf5", "#ffd166", "#ff7b54", "#8fd3ff"];
    for (let i = 0; i < 18; i++) {
      const fx = 48 + hash01(i * 19.3) * 160;
      const fy = 82 + hash01(i * 23.7) * 114;
      ctx.fillStyle = fCols[i % fCols.length];
      ctx.beginPath();
      ctx.arc(fx, fy, 4.4 + hash01(i * 3) * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a single crossed '+' billboard geometry (2 perpendicular planes = 4 tris total!).
 * Never looks razor-thin sideways when driving down the coastal street.
 */
function createCrossCardGeometry(): THREE.BufferGeometry {
  const g1 = new THREE.PlaneGeometry(1, 1);
  const g2 = new THREE.PlaneGeometry(1, 1);
  g2.rotateY(Math.PI / 2);

  const p1 = g1.attributes.position.array as Float32Array;
  const p2 = g2.attributes.position.array as Float32Array;
  const pos = new Float32Array(p1.length + p2.length);
  pos.set(p1, 0);
  pos.set(p2, p1.length);

  const u1 = g1.attributes.uv.array as Float32Array;
  const u2 = g2.attributes.uv.array as Float32Array;
  const uv = new Float32Array(u1.length + u2.length);
  uv.set(u1, 0);
  uv.set(u2, u1.length);

  const n1 = g1.attributes.normal.array as Float32Array;
  const n2 = g2.attributes.normal.array as Float32Array;
  const nrm = new Float32Array(n1.length + n2.length);
  // Bias normals upward for soft velvety Ghibli sunlit shading
  for (let i = 0; i < n1.length; i += 3) {
    nrm[i] = n1[i] * 0.25;
    nrm[i + 1] = 0.94;
    nrm[i + 2] = n1[i + 2] * 0.25;
  }
  for (let i = 0; i < n2.length; i += 3) {
    nrm[n1.length + i] = n2[i] * 0.25;
    nrm[n1.length + i + 1] = 0.94;
    nrm[n1.length + i + 2] = n2[i + 2] * 0.25;
  }

  const i1 = Array.from(g1.index!.array);
  const i2 = Array.from(g2.index!.array).map((v) => v + 4);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  geo.setIndex([...i1, ...i2]);
  g1.dispose();
  g2.dispose();
  return geo;
}

/**
 * Subtle tiled seaside boardwalk promenade texture (cream/peach-tinted coastal tiles).
 */
function createPromenadeTileTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f2ebe3";
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = "rgba(130, 140, 158, 0.35)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, i * 64);
    ctx.lineTo(S, i * 64);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i * 64, 0);
    ctx.lineTo(i * 64, S);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(1.2, 24);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Blue-and-white striped seaside awning texture matching the cozy oceanfront vending spot.
 */
function createBlueAwningTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#4a9be0" : "#f7fbff";
    ctx.fillRect(i * 16, 0, 16, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the continuous concrete seaside promenade + deep seawall skirt dropping into the ocean.
 */
function buildSeasidePromenadeGeometry(
  pts: Array<{ x: number; y: number; z: number; nx: number; nz: number }>,
  innerOff: number,
  outerOff: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const wallDrop = 16.0;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const v = i / Math.max(1, pts.length - 1);
    const ix = p.x + p.nx * innerOff;
    const iz = p.z + p.nz * innerOff;
    const ox = p.x + p.nx * outerOff;
    const oz = p.z + p.nz * outerOff;
    const y = p.y + 0.14;

    // 3 vertices: road-side inner lip, ocean-side top edge, deep underwater seawall foot
    positions.push(
      ix, y, iz,
      ox, y, oz,
      ox, y - wallDrop, oz
    );
    uvs.push(0, v, 1, v, 1, v + 0.1);
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    // Top deck (CCW facing +Y when innerOff < outerOff on right side of south-heading road)
    indices.push(a + 0, b + 0, b + 1, a + 0, b + 1, a + 1);
    // Vertical seawall face facing outward toward ocean
    indices.push(a + 1, b + 1, b + 2, a + 1, b + 2, a + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Procedural 256x256 Japanese kawara roof-tile / shingle texture so adjacent roofs
 * read as textured hand-painted tiles rather than flat identical color strips.
 */
function createRoofTileTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#d8d6d2";
  ctx.fillRect(0, 0, S, S);

  // Overlapping horizontal scalloped kawara tile courses
  const rows = 8;
  const cols = 8;
  const rh = S / rows;
  const cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    const shade = r % 2 === 0 ? 0.92 : 1.0;
    for (let col = 0; col < cols; col++) {
      const x = col * cw + (r % 2) * (cw * 0.5) - cw * 0.5;
      const v = Math.round((205 + hash01(r * 19 + col * 7) * 42) * shade);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, cw - 1, rh - 2);
      // Dark crevice line beneath tile overlap
      ctx.fillStyle = "rgba(32, 34, 42, 0.38)";
      ctx.fillRect(x, y + rh - 3, cw, 3);
      // Subtle sunlit upper rim
      ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
      ctx.fillRect(x + 2, y + 2, cw - 6, 3);
      // Vertical tile ridge seam
      ctx.fillStyle = "rgba(32, 34, 42, 0.22)";
      ctx.fillRect(x + cw - 2, y, 2, rh);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crisp 128x128 anime window mullion texture + matching emissive mask so night windows
 * glow warm amber (#ffcf7a) INSIDE crisp dark wooden frames instead of solid yellow blocks.
 */
function createWindowTextures(): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const S = 128;
  const mc = document.createElement("canvas");
  mc.width = S;
  mc.height = S;
  const mctx = mc.getContext("2d")!;
  // Cool reflective slate-blue daytime glass
  const grad = mctx.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, "#4c7f9e");
  grad.addColorStop(0.55, "#2f5672");
  grad.addColorStop(1, "#223d52");
  mctx.fillStyle = grad;
  mctx.fillRect(0, 0, S, S);
  // Crisp diagonal anime reflection streak
  mctx.fillStyle = "rgba(220, 240, 255, 0.26)";
  mctx.beginPath();
  mctx.moveTo(14, 0);
  mctx.lineTo(44, 0);
  mctx.lineTo(0, 74);
  mctx.lineTo(0, 38);
  mctx.closePath();
  mctx.fill();
  // Dark outer frame + crisp cross mullions
  mctx.strokeStyle = "#23252d";
  mctx.lineWidth = 10;
  mctx.strokeRect(5, 5, S - 10, S - 10);
  mctx.fillStyle = "#23252d";
  mctx.fillRect(S / 2 - 4, 0, 8, S);
  mctx.fillRect(0, S / 2 - 3, S, 6);

  const ec = document.createElement("canvas");
  ec.width = S;
  ec.height = S;
  const ectx = ec.getContext("2d")!;
  ectx.fillStyle = "#000000";
  ectx.fillRect(0, 0, S, S);
  // Soft warm amber glow strictly INSIDE the 4 panes (keeping frames & mullions pitch dark!)
  const paneGrad = ectx.createLinearGradient(0, 0, 0, S);
  paneGrad.addColorStop(0, "#ffd891");
  paneGrad.addColorStop(1, "#c98b3e");
  ectx.fillStyle = paneGrad;
  ectx.fillRect(10, 10, S / 2 - 14, S / 2 - 13);
  ectx.fillRect(S / 2 + 4, 10, S / 2 - 14, S / 2 - 13);
  ectx.fillRect(10, S / 2 + 3, S / 2 - 14, S / 2 - 13);
  ectx.fillRect(S / 2 + 4, S / 2 + 3, S / 2 - 14, S / 2 - 13);

  const map = new THREE.CanvasTexture(mc);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.needsUpdate = true;
  return { map, emissiveMap };
}

/**
 * Adds crisp Ghibli pen-and-ink EdgesGeometry linework + 3-step MeshToonMaterial
 * onto cloned coastal house GLB scenes with per-house roof tile variation & crisp window mullions!
 */
function stylizeCoastalHouse(
  source: THREE.Group,
  toonRamp: THREE.DataTexture,
  roofTileTex: THREE.CanvasTexture,
  winTex: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture },
  inkMat: THREE.LineBasicMaterial,
  seed: number,
  winMatsOut: THREE.MeshStandardMaterial[],
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const clone = source.clone(true);
  const edgeTargets: THREE.Mesh[] = [];
  // Subtle per-house hue/value variation so neighboring roofs never look copy-pasted
  const roofShift = (hash01(seed * 17.3) - 0.5) * 0.14;
  const wallShift = (hash01(seed * 31.7) - 0.5) * 0.06;
  const litMul = 0.72 + hash01(seed * 11.9) * 0.52;

  clone.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = !IS_MOBILE_GPU;
    obj.receiveShadow = true;
    obj.frustumCulled = true;

    const rawList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const replaced = rawList.map((raw) => {
      const mName = raw?.name ?? "";
      const std = raw as THREE.MeshStandardMaterial;
      const baseColor = std?.color ? std.color.clone() : new THREE.Color("#e8e6e0");

      if (mName === "Mat_CT_Glass") {
        const wm = new THREE.MeshStandardMaterial({
          map: winTex.map,
          emissiveMap: winTex.emissiveMap,
          roughness: 0.18,
          metalness: 0.24,
          emissive: "#ffcf7a",
          emissiveIntensity: 0.04,
          toneMapped: true,
        });
        wm.userData.nightMul = litMul;
        winMatsOut.push(wm);
        disposables.push(wm);
        return wm;
      }

      const isRoof = mName.startsWith("Mat_CT_Roof");
      if (isRoof) {
        baseColor.offsetHSL(roofShift * 0.18, roofShift * 0.35, roofShift);
        const rm = new THREE.MeshToonMaterial({
          color: baseColor,
          map: roofTileTex,
          gradientMap: toonRamp,
        });
        disposables.push(rm);
        return rm;
      }

      baseColor.offsetHSL(0, 0, wallShift);
      const tm = new THREE.MeshToonMaterial({
        color: baseColor,
        gradientMap: toonRamp,
      });
      disposables.push(tm);
      return tm;
    });

    obj.material = Array.isArray(obj.material) ? replaced : replaced[0];
    edgeTargets.push(obj);
  });

  for (const mesh of edgeTargets) {
    const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 26);
    const lines = new THREE.LineSegments(edgesGeo, inkMat);
    lines.frustumCulled = true;
    mesh.add(lines);
    disposables.push(edgesGeo);
  }

  return clone;
}

function updateCoastalWindowGlow(mats: THREE.MeshStandardMaterial[], dt: number): void {
  if (mats.length === 0) return;
  const tod = useBoatStore.getState().timeOfDay;
  // Soft warm amber night windows (~0.9 - 1.3 with per-house variation, never clipped yellow!)
  const baseTarget = tod === "night" ? 1.08 : tod === "sunset" ? 0.56 : 0.04;
  const a = 1 - Math.exp(-3.5 * dt);
  for (const m of mats) {
    const mul = typeof m.userData.nightMul === "number" ? m.userData.nightMul : 1;
    const target = tod === "day" ? baseTarget : baseTarget * mul;
    m.emissiveIntensity += (target - m.emissiveIntensity) * a;
  }
}

interface HousePlacement {
  id: string;
  variant: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

interface BushCardSpec {
  x: number;
  y: number;
  z: number;
  rotY: number;
  sx: number;
  sy: number;
  tint: string;
}

function CoastalSlopeTownInner() {
  const gTile = useGLTF(HOUSE_TILE_PATH, true);
  const gWood = useGLTF(HOUSE_WOOD_PATH, true);
  const gTerra = useGLTF(HOUSE_TERRA_PATH, true);
  const gPole = useGLTF(POLE_PATH, true);
  const gVending = useGLTF(VENDING_PATH, true);
  const gLamp = useGLTF(LAMP_PATH, true);

  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  const bushInstRef = useRef<THREE.InstancedMesh>(null);
  const flowerBushInstRef = useRef<THREE.InstancedMesh>(null);
  const railPostInstRef = useRef<THREE.InstancedMesh>(null);
  const railBarInstRef = useRef<THREE.InstancedMesh>(null);
  const winMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  const built = useMemo(() => {
    void terrainVersion;

    // Pull the OFFICIAL carved `umihama-slope` road spline from forestMapData.json!
    // RoadSystem.tsx renders the real asphalt surface, wet reflections & 4-wheel colliders.
    const slopeRoad = mapData.roads.find((r) => r.id === "umihama-slope");
    if (!slopeRoad) {
      return null;
    }

    const samples = sampleRoadSpline(slopeRoad, 1.0);
    if (samples.length < 2) return null;

    // Compute cumulative arc length along the official spline
    const arc: number[] = [0];
    for (let i = 1; i < samples.length; i++) {
      arc.push(arc[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z));
    }
    const totalLen = arc[arc.length - 1];

    const sampleAtDist = (dist: number) => {
      const d = THREE.MathUtils.clamp(dist, 0, totalLen);
      let idx = 0;
      while (idx < arc.length - 2 && arc[idx + 1] < d) idx++;
      const span = Math.max(1e-4, arc[idx + 1] - arc[idx]);
      const t = (d - arc[idx]) / span;
      const a = samples[idx];
      const b = samples[idx + 1];
      return {
        x: THREE.MathUtils.lerp(a.x, b.x, t),
        y: THREE.MathUtils.lerp(a.y, b.y, t),
        z: THREE.MathUtils.lerp(a.z, b.z, t),
        tx: THREE.MathUtils.lerp(a.tx, b.tx, t),
        tz: THREE.MathUtils.lerp(a.tz, b.tz, t),
        nx: THREE.MathUtils.lerp(a.nx, b.nx, t),
        nz: THREE.MathUtils.lerp(a.nz, b.nz, t),
      };
    };

    const disposables: Array<{ dispose: () => void }> = [];
    const toonRamp = createToonRamp();
    const inkMat = new THREE.LineBasicMaterial({
      color: "#242126",
      transparent: true,
      opacity: 0.80,
    });
    const bushTexPlain = createPaintedBushTexture(false);
    const bushTexFlower = createPaintedBushTexture(true);
    const roofTileTex = createRoofTileTexture();
    const winTex = createWindowTextures();
    const crossCardGeo = createCrossCardGeometry();
    disposables.push(
      toonRamp,
      inkMat,
      bushTexPlain,
      bushTexFlower,
      roofTileTex,
      winTex.map,
      winTex.emissiveMap,
      crossCardGeo
    );

    const roadHW = slopeRoad.width * 0.5;
    const widths: [number, number, number] = [7.4, 6.6, 7.0];
    const houses: HousePlacement[] = [];
    const houseBoxes: BoxObstacle[] = [];
    const bushCards: BushCardSpec[] = [];
    const flowerBushCards: BushCardSpec[] = [];

    // Pack tight continuous Japanese coastal rows along BOTH sides of the official spline!
    // Leave clean opening at top crest (0..12m) & bottom T-junction onto coastal-road (totalLen - 18m..end).
    const buildSideRow = (
      side: -1 | 1,
      startDist: number,
      endDist: number,
      pattern: ReadonlyArray<0 | 1 | 2>,
      seedBase: number
    ) => {
      let d = startDist;
      let idx = 0;
      while (d < endDist) {
        const variant = pattern[idx % pattern.length];
        const w = widths[variant];
        const centerDist = d + w * 0.5;
        if (centerDist > endDist) break;

        const pt = sampleAtDist(centerDist);
        // Offset tightly beside curb edge (+ subtle organic setback jitter!)
        const setback = roadHW + 4.25 + (hash01(seedBase + idx * 17) - 0.5) * 0.45;
        const hx = pt.x + pt.nx * side * setback;
        const hz = pt.z + pt.nz * side * setback;
        const roadY = getTerrainHeight(pt.x, pt.z, mapData);
        const houseGroundY = getTerrainHeight(hx, hz, mapData);
        const hy = Math.min(roadY, houseGroundY) - 0.14;

        // House front in GLB faces +Z -> point inward perpendicular (-side * normal)
        const dirX = -pt.nx * side;
        const dirZ = -pt.nz * side;
        const rotY = Math.atan2(dirX, dirZ);

        // Break up identical roofline strips with subtle height & depth variation!
        const sy = 0.90 + hash01(seedBase + idx * 43.1) * 0.24;
        const sz = 0.96 + hash01(seedBase + idx * 51.7) * 0.08;
        houses.push({
          id: `${side > 0 ? "r" : "l"}_${idx}`,
          variant,
          x: hx,
          y: hy,
          z: hz,
          rotY,
          scaleX: 1.0,
          scaleY: sy,
          scaleZ: sz,
        });

        houseBoxes.push({
          x: hx,
          z: hz,
          hx: w * 0.5,
          hz: 3.9,
          cosY: Math.cos(rotY),
          sinY: Math.sin(rotY),
        });

        // Crossed 2D painted Ghibli bushes bursting cleanly over front boundary walls!
        const wallOff = roadHW + 0.78;
        const wx = pt.x + pt.nx * side * wallOff;
        const wz = pt.z + pt.nz * side * wallOff;
        const bushCount = IS_MOBILE_GPU ? 2 : 3;
        for (let b = 0; b < bushCount; b++) {
          const along = (b - (bushCount - 1) * 0.5) * 2.35 + (hash01(seedBase + idx * 13 + b * 7) - 0.5) * 0.7;
          const bScale = 1.55 + hash01(seedBase + idx * 11 + b * 19) * 1.1;
          const bx = wx + pt.tx * along;
          const bz = wz + pt.tz * along;
          const by = getTerrainHeight(bx, bz, mapData) + bScale * 0.44;
          const dest = b === 1 ? flowerBushCards : bushCards;
          dest.push({
            x: bx,
            y: by,
            z: bz,
            rotY: hash01(seedBase + idx * 29 + b) * Math.PI,
            sx: bScale * 1.25,
            sy: bScale,
            tint: b % 2 === 0 ? "#c8ed7c" : "#ffffff",
          });
        }

        // Tiny authentic Japanese spacing (0.14m - 0.36m between neighbors!)
        d += w + 0.14 + hash01(seedBase + idx * 31) * 0.22;
        idx++;
      }
    };

    // Note: spline sample normal points LEFT (-tz, tx); moving East (+X): -1 = north/left, +1 = south/right
    buildSideRow(-1, 14, totalLen - 22, NORTH_PATTERN, 100);
    buildSideRow(1, 16, totalLen - 30, SOUTH_PATTERN, 500);

    // Upper stepped hillside backdrop cottages (just like the reference left green hill!)
    const upperCount = 6;
    for (let i = 0; i < upperCount; i++) {
      const dist = 24 + (i / (upperCount - 1)) * (totalLen - 64);
      const pt = sampleAtDist(dist);
      const off = roadHW + 18.5 + (i % 2) * 3.8;
      const ux = pt.x - pt.nx * off;
      const uz = pt.z - pt.nz * off;
      const uy = getTerrainHeight(ux, uz, mapData) - 0.25;
      const rotY = Math.atan2(pt.nx, pt.nz);
      houses.push({
        id: `up_${i}`,
        variant: ((i + 1) % 3) as 0 | 1 | 2,
        x: ux,
        y: uy,
        z: uz,
        rotY,
        scaleX: 0.96,
        scaleY: 0.92 + hash01(i * 61.3) * 0.20,
        scaleZ: 0.96,
      });
    }

    // Lush 2D crossed painted canopy/bush hillside backdrop behind the north row (only 4 tris per card!)
    const canopyCount = IS_MOBILE_GPU ? 56 : 92;
    for (let i = 0; i < canopyCount; i++) {
      const dist = 8 + hash01(i * 41.3) * (totalLen - 24);
      const pt = sampleAtDist(dist);
      const off = roadHW + 10.5 + hash01(i * 17.9) * 28.0;
      const cx = pt.x - pt.nx * off;
      const cz = pt.z - pt.nz * off;
      const cy = getTerrainHeight(cx, cz, mapData);
      const sc = 3.8 + hash01(i * 29.1) * 4.4;
      bushCards.push({
        x: cx,
        y: cy + sc * 0.42,
        z: cz,
        rotY: hash01(i * 13.7) * Math.PI,
        sx: sc * 1.28,
        sy: sc * 1.0,
        tint: hash01(i * 7.3) > 0.45 ? "#b8e66c" : "#8bd15d",
      });
    }

    // Stylize 3 base house templates with per-house painted roof tiles & window mullions!
    const winMats: THREE.MeshStandardMaterial[] = [];
    const baseSources = [gTile.scene, gWood.scene, gTerra.scene];
    const houseObjects = houses.map((h, hi) => ({
      ...h,
      obj: stylizeCoastalHouse(
        baseSources[h.variant],
        toonRamp,
        roofTileTex,
        winTex,
        inkMat,
        hi + 1,
        winMats,
        disposables
      ),
    }));

    // Concrete utility poles + sagging overhead black power cables along the right curb
    const polePlacements: Array<{ x: number; y: number; z: number; rotY: number; scene: THREE.Group }> = [];
    const poleCount = 6;
    for (let i = 0; i < poleCount; i++) {
      const dist = 16 + (i / (poleCount - 1)) * (totalLen - 38);
      const pt = sampleAtDist(dist);
      const px = pt.x + pt.nx * (roadHW + 0.55);
      const pz = pt.z + pt.nz * (roadHW + 0.55);
      const py = getTerrainHeight(pt.x, pt.z, mapData) - 0.12;
      const poleClone = gPole.scene.clone(true);
      poleClone.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = !IS_MOBILE_GPU;
          o.receiveShadow = true;
          o.frustumCulled = true;
        }
      });
      polePlacements.push({
        x: px,
        y: py,
        z: pz,
        rotY: Math.atan2(pt.tx, pt.tz),
        scene: poleClone,
      });
    }

    const wirePositions: number[] = [];
    for (let i = 0; i < polePlacements.length - 1; i++) {
      const a = polePlacements[i];
      const b = polePlacements[i + 1];
      for (const offsetZ of [-0.52, 0.52]) {
        const segs = 8;
        for (let k = 0; k < segs; k++) {
          const t0 = k / segs;
          const t1 = (k + 1) / segs;
          const sag0 = Math.sin(t0 * Math.PI) * 0.85;
          const sag1 = Math.sin(t1 * Math.PI) * 0.85;
          wirePositions.push(
            THREE.MathUtils.lerp(a.x, b.x, t0),
            THREE.MathUtils.lerp(a.y, b.y, t0) + 7.6 - sag0,
            THREE.MathUtils.lerp(a.z, b.z, t0) + offsetZ,
            THREE.MathUtils.lerp(a.x, b.x, t1),
            THREE.MathUtils.lerp(a.y, b.y, t1) + 7.6 - sag1,
            THREE.MathUtils.lerp(a.z, b.z, t1) + offsetZ
          );
        }
      }
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute("position", new THREE.Float32BufferAttribute(wirePositions, 3));
    const wireMat = new THREE.LineBasicMaterial({ color: "#1d222b" });
    disposables.push(wireGeo, wireMat);

    // Entrance wooden signpost framing the top ridge crest of Umihama Slope!
    const crestPt = sampleAtDist(6);
    const signX = crestPt.x - crestPt.nx * (roadHW + 1.8);
    const signZ = crestPt.z - crestPt.nz * (roadHW + 1.8);
    const signY = getTerrainHeight(signX, signZ, mapData);
    const signRotY = Math.atan2(-crestPt.tx, -crestPt.tz);

    const bushMatPlain = new THREE.MeshToonMaterial({
      map: bushTexPlain,
      gradientMap: toonRamp,
      alphaTest: 0.54,
      side: THREE.DoubleSide,
    });
    const bushMatFlower = new THREE.MeshToonMaterial({
      map: bushTexFlower,
      gradientMap: toonRamp,
      alphaTest: 0.54,
      side: THREE.DoubleSide,
    });
    disposables.push(bushMatPlain, bushMatFlower);

    // ------------------------------------------------------------------
    // SEASIDE PROMENADE, WHITE-BLUE PICKET RAILING & ROMANTIC BENCH SPOT
    // Right across the T-junction on the ocean side of coastal-road!
    // ------------------------------------------------------------------
    const promTex = createPromenadeTileTexture();
    const awningTex = createBlueAwningTexture();
    disposables.push(promTex, awningTex);

    const coastalRoad = mapData.roads.find((r) => r.id === "coastal-road");
    const promPts: Array<{ x: number; y: number; z: number; nx: number; nz: number }> = [];
    const postMatrices: THREE.Matrix4[] = [];
    const barMatrices: THREE.Matrix4[] = [];
    let spotPos: [number, number, number] = [458, 9.6, -14];
    let spotRotY = Math.PI * 0.5;
    let promGeo: THREE.BufferGeometry | null = null;

    if (coastalRoad) {
      const cSamples = sampleRoadSpline(coastalRoad, 3.0);
      // Pick the ocean-facing stretch flanking Umihama Slope (Z = -62 .. +120)
      const slice = cSamples.filter((s) => s.z >= -62 && s.z <= 120);
      if (slice.length >= 2) {
        // Ensure normal points strictly EAST (+X toward ocean)
        for (const s of slice) {
          const eastSign = s.nx >= 0 ? 1 : -1;
          const enx = s.nx * eastSign;
          const enz = s.nz * eastSign;
          const py = getTerrainHeight(s.x, s.z, mapData);
          promPts.push({ x: s.x, y: py, z: s.z, nx: enx, nz: enz });
        }

        const innerOff = coastalRoad.width * 0.5 - 0.1;
        const outerOff = coastalRoad.width * 0.5 + 4.4;
        promGeo = buildSeasidePromenadeGeometry(promPts, innerOff, outerOff);
        disposables.push(promGeo);

        // White-and-sky-blue Japanese vertical picket railing along outer ocean edge
        const railOff = outerOff - 0.25;
        const dummy = new THREE.Object3D();
        for (let i = 0; i < promPts.length - 1; i++) {
          const a = promPts[i];
          const b = promPts[i + 1];
          const ax = a.x + a.nx * railOff;
          const az = a.z + a.nz * railOff;
          const bx = b.x + b.nx * railOff;
          const bz = b.z + b.nz * railOff;
          const segLen = Math.hypot(bx - ax, bz - az);
          const yaw = Math.atan2(bx - ax, bz - az);
          const ay = a.y + 0.14;
          const by = b.y + 0.14;
          const slopePitch = Math.atan2(by - ay, Math.max(0.01, segLen));

          // Vertical pickets every ~0.85m
          const pCount = Math.max(1, Math.round(segLen / 0.85));
          for (let k = 0; k < pCount; k++) {
            const t = k / pCount;
            dummy.position.set(
              THREE.MathUtils.lerp(ax, bx, t),
              THREE.MathUtils.lerp(ay, by, t) + 0.58,
              THREE.MathUtils.lerp(az, bz, t)
            );
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(0.11, 1.16, 0.11);
            dummy.updateMatrix();
            postMatrices.push(dummy.matrix.clone());
          }

          // Top & bottom horizontal rails connecting segment cleanly
          for (const rh of [0.22, 1.15]) {
            dummy.position.set((ax + bx) * 0.5, (ay + by) * 0.5 + rh, (az + bz) * 0.5);
            dummy.rotation.set(-slopePitch, yaw, 0);
            dummy.scale.set(0.14, 0.11, segLen + 0.08);
            dummy.updateMatrix();
            barMatrices.push(dummy.matrix.clone());
          }
        }

        // Hero romantic ocean-view bench/vending/lamp date spot centered at T-junction (Z ≈ -14)!
        let best = promPts[0];
        let bestD = Infinity;
        for (const p of promPts) {
          const d = Math.abs(p.z + 14);
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
        spotPos = [
          best.x + best.nx * (outerOff - 1.55),
          best.y + 0.14,
          best.z + best.nz * (outerOff - 1.55),
        ];
        spotRotY = Math.atan2(best.nx, best.nz);
      }
    }

    const promMat = new THREE.MeshToonMaterial({
      color: "#f7f3ed",
      map: promTex,
      gradientMap: toonRamp,
      side: THREE.DoubleSide,
    });
    const railPostGeo = new THREE.BoxGeometry(1, 1, 1);
    const railPostMat = new THREE.MeshToonMaterial({
      color: "#eef6fc",
      gradientMap: toonRamp,
    });
    const railBarMat = new THREE.MeshToonMaterial({
      color: "#c8dff2",
      gradientMap: toonRamp,
    });
    const awningMat = new THREE.MeshToonMaterial({
      map: awningTex,
      gradientMap: toonRamp,
      side: THREE.DoubleSide,
    });
    // Add crisp ink outline edges to railing unit box
    const railEdgeGeo = new THREE.EdgesGeometry(railPostGeo, 28);
    disposables.push(promMat, railPostGeo, railPostMat, railBarMat, awningMat, railEdgeGeo);

    // Clone vending machine & glowing streetlamp for the date-spot overlook
    const vendingObj = gVending.scene.clone(true);
    const lampObj = gLamp.scene.clone(true);
    for (const grp of [vendingObj, lampObj]) {
      grp.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = !IS_MOBILE_GPU;
          o.receiveShadow = true;
        }
      });
    }

    return {
      houseObjects,
      houseBoxes,
      polePlacements,
      wireGeo,
      wireMat,
      crossCardGeo,
      bushMatPlain,
      bushMatFlower,
      bushCards,
      flowerBushCards,
      signPos: [signX, signY, signZ] as [number, number, number],
      signRotY,
      promGeo,
      promMat,
      railPostGeo,
      railPostMat,
      railBarMat,
      postMatrices,
      barMatrices,
      spotPos,
      spotRotY,
      awningMat,
      vendingObj,
      lampObj,
      winMats,
      disposables,
    };
  }, [gTile.scene, gWood.scene, gTerra.scene, gPole.scene, gVending.scene, gLamp.scene, mapData, terrainVersion]);

  useEffect(() => {
    if (!built) return;
    winMatsRef.current = built.winMats;
    const unregBoxes = registerBoxObstacles("coastal_slope_houses", built.houseBoxes);
    return () => {
      unregBoxes();
      for (const d of built.disposables) d.dispose();
      winMatsRef.current = [];
    };
  }, [built]);

  useLayoutEffect(() => {
    if (!built) return;
    const fill = (mesh: THREE.InstancedMesh | null, cards: BushCardSpec[]) => {
      if (!mesh) return;
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, c.rotY, 0);
        dummy.scale.set(c.sx, c.sy, c.sx);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        col.set(c.tint);
        mesh.setColorAt(i, col);
      }
      mesh.count = cards.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    fill(bushInstRef.current, built.bushCards);
    fill(flowerBushInstRef.current, built.flowerBushCards);

    if (railPostInstRef.current) {
      for (let i = 0; i < built.postMatrices.length; i++) {
        railPostInstRef.current.setMatrixAt(i, built.postMatrices[i]);
      }
      railPostInstRef.current.count = built.postMatrices.length;
      railPostInstRef.current.instanceMatrix.needsUpdate = true;
    }
    if (railBarInstRef.current) {
      for (let i = 0; i < built.barMatrices.length; i++) {
        railBarInstRef.current.setMatrixAt(i, built.barMatrices[i]);
      }
      railBarInstRef.current.count = built.barMatrices.length;
      railBarInstRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [built]);

  useFrame((_, delta) => {
    updateCoastalWindowGlow(winMatsRef.current, Math.min(delta, 0.05));
  });

  if (!built) return null;

  return (
    <group name="Umihama_Coastal_Slope_Town">
      {/* Crisp wooden coastal entry signpost at top crest */}
      <group position={built.signPos} rotation={[0, built.signRotY, 0]}>
        <mesh position={[0, 1.5, 0]}>
          <cylinderGeometry args={[0.09, 0.11, 3.0, 6]} />
          <meshStandardMaterial color="#4a3222" roughness={0.92} />
        </mesh>
        <mesh position={[0, 2.75, 0]}>
          <boxGeometry args={[3.4, 0.68, 0.12]} />
          <meshStandardMaterial color="#f4f1ea" roughness={0.8} />
        </mesh>
        <Text
          position={[0, 2.75, 0.08]}
          fontSize={0.26}
          fontWeight={800}
          color="#1e3a5f"
          anchorX="center"
          anchorY="middle"
        >
          UMIHAMA SLOPE
        </Text>
      </group>

      {/* Tightly packed side-by-side Japanese coastal houses stepping downhill */}
      {built.houseObjects.map((h) => (
        <primitive
          key={h.id}
          object={h.obj}
          position={[h.x, h.y, h.z]}
          rotation={[0, h.rotY, 0]}
          scale={[h.scaleX, h.scaleY, h.scaleZ]}
        />
      ))}

      {/* Concrete utility poles + sagging overhead power lines */}
      {built.polePlacements.map((p, i) => (
        <primitive
          key={i}
          object={p.scene}
          position={[p.x, p.y, p.z]}
          rotation={[0, p.rotY, 0]}
          scale={0.95}
        />
      ))}
      <lineSegments geometry={built.wireGeo} material={built.wireMat} />

      {/* Crossed 2D painted Ghibli bush & coastal hillside canopy cards (4 tris per bush!) */}
      <instancedMesh
        ref={bushInstRef}
        args={[built.crossCardGeo, built.bushMatPlain, Math.max(1, built.bushCards.length)]}
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={flowerBushInstRef}
        args={[built.crossCardGeo, built.bushMatFlower, Math.max(1, built.flowerBushCards.length)]}
        receiveShadow
        frustumCulled={false}
      />

      {/* Seaside concrete promenade + deep seawall dropping straight into turquoise ocean */}
      {built.promGeo && (
        <mesh geometry={built.promGeo} material={built.promMat} receiveShadow />
      )}

      {/* Classic Japanese white-and-sky-blue vertical picket ocean railing (2 InstancedMesh calls!) */}
      {built.postMatrices.length > 0 && (
        <instancedMesh
          ref={railPostInstRef}
          args={[built.railPostGeo, built.railPostMat, built.postMatrices.length]}
          receiveShadow
          frustumCulled={false}
        />
      )}
      {built.barMatrices.length > 0 && (
        <instancedMesh
          ref={railBarInstRef}
          args={[built.railPostGeo, built.railBarMat, built.barMatrices.length]}
          receiveShadow
          frustumCulled={false}
        />
      )}

      {/* Cozy oceanfront date-spot right across from Umihama Slope T-junction! */}
      <group position={built.spotPos} rotation={[0, built.spotRotY, 0]}>
        {/* Wooden ocean-facing viewing bench */}
        <group position={[0, 0, 0.25]}>
          <mesh position={[0, 0.45, 0]} castShadow>
            <boxGeometry args={[2.1, 0.09, 0.56]} />
            <meshToonMaterial color="#a66c3f" />
          </mesh>
          <mesh position={[0, 0.78, -0.24]} rotation={[0.16, 0, 0]} castShadow>
            <boxGeometry args={[2.1, 0.36, 0.07]} />
            <meshToonMaterial color="#9c6238" />
          </mesh>
          <mesh position={[-0.85, 0.22, 0]}>
            <boxGeometry args={[0.1, 0.44, 0.48]} />
            <meshToonMaterial color="#3c4654" />
          </mesh>
          <mesh position={[0.85, 0.22, 0]}>
            <boxGeometry args={[0.1, 0.44, 0.48]} />
            <meshToonMaterial color="#3c4654" />
          </mesh>
        </group>

        {/* Glowing Japanese drink vending machine + cute blue-white striped awning */}
        <group position={[-2.9, 0, -0.25]} rotation={[0, 0.25, 0]}>
          <primitive object={built.vendingObj} scale={0.95} />
          <mesh position={[0, 2.08, 0.45]} rotation={[0.32, 0, 0]}>
            <boxGeometry args={[1.5, 0.08, 0.95]} />
            <primitive object={built.awningMat} attach="material" />
          </mesh>
        </group>

        {/* Cozy streetlamp beside the bench */}
        <group position={[-1.65, 0, 0.5]}>
          <primitive object={built.lampObj} scale={0.92} />
        </group>

        {/* Cute flower planter pot next to vending spot */}
        <group position={[-1.95, 0, -0.2]}>
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.28, 0.22, 0.44, 10]} />
            <meshToonMaterial color="#f2dfc4" />
          </mesh>
          <mesh position={[0, 0.54, 0]}>
            <sphereGeometry args={[0.34, 8, 6]} />
            <meshToonMaterial color="#60b545" />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/**
 * Umihama Coastal Slope Town — Kamakura/Ghibli inspired downhill seaside street aligned
 * strictly onto the official `umihama-slope` road spline from forestMapData.json.
 */
export default function CoastalSlopeTown() {
  return (
    <CoastalBoundary>
      <Suspense fallback={null}>
        <CoastalSlopeTownInner />
      </Suspense>
    </CoastalBoundary>
  );
}

useGLTF.preload(HOUSE_TILE_PATH, true);
useGLTF.preload(HOUSE_WOOD_PATH, true);
useGLTF.preload(HOUSE_TERRA_PATH, true);
useGLTF.preload(POLE_PATH, true);
useGLTF.preload(VENDING_PATH, true);
useGLTF.preload(LAMP_PATH, true);
