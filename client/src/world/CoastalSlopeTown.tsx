import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import { registerDrivableMesh } from "./colliderRegistry";
import { registerBoxObstacles } from "./obstacleColliders";
import type { BoxObstacle } from "./obstacleColliders";
import { getTerrainHeight } from "./terrainUtils";

const HOUSE_TILE_PATH = "/models/house_coast_tile.glb";
const HOUSE_WOOD_PATH = "/models/house_coast_wood.glb";
const HOUSE_TERRA_PATH = "/models/house_coast_terra.glb";
const POLE_PATH = "/models/utility_pole.glb";

// Umihama Slope: cresting the high ridge beside SE wind turbine (250, 125) and
// sweeping straight downhill along Z ≈ -14 directly toward the turquoise ocean!
const SLOPE_START_X = 270;
const SLOPE_END_X = 452;
const SLOPE_WIDTH = 8.4;

function slopeCenterZ(x: number): number {
  const t = THREE.MathUtils.clamp((x - SLOPE_START_X) / (SLOPE_END_X - SLOPE_START_X), 0, 1);
  // Very subtle graceful S-curve just like the Kamakura coastal reference!
  return -14 + Math.sin(t * Math.PI * 1.45) * 3.8;
}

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
 * 3-step Ghibli cel-shading ramp for sunlit plaster roofs & walls.
 */
function createToonRamp(): THREE.DataTexture {
  const data = new Uint8Array([
    146, 146, 146, 255, // Cool crisp shadow side
    212, 212, 212, 255, // Soft painted mid-tone
    255, 255, 255, 255, // Bright sunlit highlight
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Ultra-lightweight 2D painted Ghibli bush & coastal foliage card (2 tris per card!).
 * Saves massive GPU/mobile fill & triangle budget compared to 3D foliage meshes.
 */
function createPaintedBushTexture(withFlowers: boolean): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, S, S);

  // Scalloped overlapping bush puffs: deep cool teal core -> emerald mid -> bright lime top
  const puffs = [
    { x: 128, y: 175, r: 78, col: "#1d5d46" },
    { x: 64,  y: 186, r: 58, col: "#1b5544" },
    { x: 192, y: 186, r: 58, col: "#1b5544" },
    { x: 92,  y: 146, r: 56, col: "#2f7d46" },
    { x: 164, y: 148, r: 54, col: "#2b7344" },
    { x: 128, y: 118, r: 58, col: "#449945" },
    { x: 68,  y: 152, r: 44, col: "#3c8d45" },
    { x: 188, y: 154, r: 44, col: "#3c8d45" },
    { x: 100, y: 98,  r: 40, col: "#74c245" },
    { x: 154, y: 102, r: 38, col: "#6ab843" },
    { x: 126, y: 80,  r: 34, col: "#a9e055" },
    { x: 84,  y: 118, r: 26, col: "#9dd84e" },
    { x: 172, y: 118, r: 28, col: "#a4dc50" },
  ];

  // Crisp subtle Ghibli warm-charcoal ink silhouette pass behind puffs
  ctx.fillStyle = "#242923";
  for (const p of puffs) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Painted leaf puffs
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

  // Tiny cheerful pastel white / orange / sky-blue potted flower dots
  if (withFlowers) {
    const fCols = ["#fffdf5", "#ffd166", "#ff7b54", "#8fd3ff"];
    for (let i = 0; i < 16; i++) {
      const fx = 52 + hash01(i * 19.3) * 152;
      const fy = 86 + hash01(i * 23.7) * 110;
      ctx.fillStyle = fCols[i % fCols.length];
      ctx.beginPath();
      ctx.arc(fx, fy, 4.2 + hash01(i * 3) * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Hand-inked sunlit anime asphalt road texture with painted cream edge lines & center wear.
 */
function createCoastalAsphaltTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;

  // Warm sunlit Japanese coastal concrete-asphalt tone (matches Kamakura photo!)
  ctx.fillStyle = "#b8b4aa";
  ctx.fillRect(0, 0, 256, 256);

  // Darker tire-track lanes
  ctx.fillStyle = "rgba(86, 92, 102, 0.24)";
  ctx.fillRect(46, 0, 52, 256);
  ctx.fillRect(158, 0, 52, 256);

  // Subtle gouache speckle grain
  for (let i = 0; i < 420; i++) {
    const x = hash01(i * 3.1) * 256;
    const y = hash01(i * 7.7) * 256;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,250,240,0.16)" : "rgba(56,62,72,0.14)";
    ctx.fillRect(x, y, 2 + hash01(i * 5) * 4, 4 + hash01(i * 9) * 10);
  }

  // Crisp anime edge lines (soft cream-white)
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(16, 0, 8, 256);
  ctx.fillRect(232, 0, 8, 256);

  // Subtle center gutter/seam & occasional manhole dot feel
  ctx.fillStyle = "rgba(62, 68, 78, 0.35)";
  ctx.fillRect(126, 0, 3, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(1, 22);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a drivable sloped asphalt ribbon geometry with downward side skirts so it sits
 * flush on the hillside with zero floating gaps, plus a connecting ramp from the turbine ridge.
 */
function buildSlopeRoadGeometry(
  pts: Array<{ x: number; y: number; z: number }>,
  width: number
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const skirtDrop = 2.6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    // Left perpendicular
    const nx = -tz;
    const nz = tx;
    const v = i / (pts.length - 1);

    // 4 vertices per cross section: left-skirt, left-top, right-top, right-skirt
    positions.push(
      p.x + nx * (hw + 0.6), p.y - skirtDrop, p.z + nz * (hw + 0.6),
      p.x + nx * hw,         p.y,             p.z + nz * hw,
      p.x - nx * hw,         p.y,             p.z - nz * hw,
      p.x - nx * (hw + 0.6), p.y - skirtDrop, p.z - nz * (hw + 0.6)
    );
    uvs.push(
      0, v,
      0.04, v,
      0.96, v,
      1, v
    );
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // Left skirt, road top, right skirt
    indices.push(a + 0, a + 1, b + 1, a + 0, b + 1, b + 0);
    indices.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
    indices.push(a + 2, a + 3, b + 3, a + 2, b + 3, b + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds crisp Ghibli pen-and-ink EdgesGeometry linework + 3-step MeshToonMaterial
 * onto cloned coastal house GLB scenes (zero corner gaps, super cheap on mobile!).
 */
function stylizeCoastalHouse(
  source: THREE.Group,
  toonRamp: THREE.DataTexture,
  inkMat: THREE.LineBasicMaterial,
  winMatsOut: THREE.MeshStandardMaterial[],
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const clone = source.clone(true);
  const edgeTargets: THREE.Mesh[] = [];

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
          color: "#3e6f8c",
          roughness: 0.16,
          metalness: 0.28,
          emissive: "#ffd194",
          emissiveIntensity: 0.05,
        });
        winMatsOut.push(wm);
        disposables.push(wm);
        return wm;
      }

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

  // Hand-drawn anime ink outlines around roofs, balconies, windows, AC units & walls!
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
  const target = tod === "night" ? 1.35 : tod === "sunset" ? 0.65 : 0.05;
  const a = 1 - Math.exp(-3.5 * dt);
  for (const m of mats) {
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
  scale: number;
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

  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  const slopeRoadRef = useRef<THREE.Mesh>(null);
  const approachRoadRef = useRef<THREE.Mesh>(null);
  const bushInstRef = useRef<THREE.InstancedMesh>(null);
  const flowerBushInstRef = useRef<THREE.InstancedMesh>(null);
  const winMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  const built = useMemo(() => {
    void terrainVersion;

    const disposables: Array<{ dispose: () => void }> = [];
    const toonRamp = createToonRamp();
    const inkMat = new THREE.LineBasicMaterial({
      color: "#242126",
      transparent: true,
      opacity: 0.78,
    });
    const bushTexPlain = createPaintedBushTexture(false);
    const bushTexFlower = createPaintedBushTexture(true);
    const asphaltTex = createCoastalAsphaltTexture();
    disposables.push(toonRamp, inkMat, bushTexPlain, bushTexFlower, asphaltTex);

    // 1. Build main Kamakura-style downhill coastal slope road + short ridge approach from SE turbine
    const slopePts: Array<{ x: number; y: number; z: number }> = [];
    const STEPS = 28;
    for (let i = 0; i <= STEPS; i++) {
      const s = i / STEPS;
      const x = THREE.MathUtils.lerp(SLOPE_START_X, SLOPE_END_X, s);
      const z = slopeCenterZ(x);
      const rawY = getTerrainHeight(x, z, mapData);
      // Smooth monotonic slope line slightly elevated (+0.28m) so zero terrain poke-through
      const y = rawY + (i === 0 || i === STEPS ? 0.08 : 0.28);
      slopePts.push({ x, y, z });
    }
    const slopeGeo = buildSlopeRoadGeometry(slopePts, SLOPE_WIDTH);
    disposables.push(slopeGeo);

    // Short scenic approach connecting SE Wind Turbine ridge (248, 86) into top of Umihama Slope (272, -14)
    const approachPts: Array<{ x: number; y: number; z: number }> = [];
    const AP_STEPS = 16;
    for (let i = 0; i <= AP_STEPS; i++) {
      const s = i / AP_STEPS;
      const x = THREE.MathUtils.lerp(245, SLOPE_START_X + 2, s);
      const z = THREE.MathUtils.lerp(95, slopeCenterZ(SLOPE_START_X), s) + Math.sin(s * Math.PI) * 8;
      const rawY = getTerrainHeight(x, z, mapData);
      approachPts.push({ x, y: rawY + (i === 0 || i === AP_STEPS ? 0.08 : 0.24), z });
    }
    const approachGeo = buildSlopeRoadGeometry(approachPts, 7.6);
    disposables.push(approachGeo);

    const roadMat = new THREE.MeshToonMaterial({
      color: "#dedad0",
      map: asphaltTex,
      gradientMap: toonRamp,
    });
    disposables.push(roadMat);

    // 2. Pack 3 distinct Japanese coastal houses TIGHTLY side-by-side along BOTH sides of the slope!
    const widths: [number, number, number] = [7.4, 6.6, 7.0];
    const houses: HousePlacement[] = [];
    const houseBoxes: BoxObstacle[] = [];
    const bushCards: BushCardSpec[] = [];
    const flowerBushCards: BushCardSpec[] = [];

    const sampleSlopeY = (x: number) => {
      const z = slopeCenterZ(x);
      return getTerrainHeight(x, z, mapData);
    };
    const sampleSlopeAngle = (x: number) => {
      const dz = slopeCenterZ(x + 2) - slopeCenterZ(x - 2);
      return Math.atan2(dz, 4);
    };

    // Helper: pack a tight continuous row along north (-1) or south (+1) side
    const buildRow = (side: -1 | 1, startX: number, endX: number, rowOffset: number, seedBase: number) => {
      let cx = startX;
      let idx = 0;
      while (cx < endX) {
        const variant = ((idx + (side > 0 ? 1 : 0)) % 3) as 0 | 1 | 2;
        const w = widths[variant];
        const centerX = cx + w * 0.5;
        const rz = slopeCenterZ(centerX);
        const yawRoad = sampleSlopeAngle(centerX);
        // Place house front flush right behind curb edge (+0.18m natural Japanese gap between neighbors!)
        const z = rz + side * (SLOPE_WIDTH * 0.5 + rowOffset);
        const y = Math.min(sampleSlopeY(centerX), getTerrainHeight(centerX, z, mapData)) - 0.12;
        // Front of GLB faces +Z -> North row faces +Z (rotY ≈ -yawRoad), South row faces -Z (Math.PI - yawRoad)
        const rotY = side === -1 ? -yawRoad : Math.PI - yawRoad;

        houses.push({
          id: `${side > 0 ? "s" : "n"}_${idx}`,
          variant,
          x: centerX,
          y,
          z,
          rotY,
          scale: 1.0,
        });

        // Register solid obstacle collider for each house footprint
        houseBoxes.push({
          x: centerX,
          z,
          hx: w * 0.5,
          hz: 3.9,
          cosY: Math.cos(rotY),
          sinY: Math.sin(rotY),
        });

        // Ultra-cheap 2D painted Ghibli bush cards bursting over boundary walls & doors!
        const wallZ = rz + side * (SLOPE_WIDTH * 0.5 + 0.85);
        const wy = sampleSlopeY(centerX) + 0.15;
        const bushCount = IS_MOBILE_GPU ? 2 : 3;
        for (let b = 0; b < bushCount; b++) {
          const bx = centerX + (b - (bushCount - 1) * 0.5) * 2.4 + (hash01(seedBase + idx * 17 + b * 7) - 0.5) * 0.9;
          const bScale = 1.65 + hash01(seedBase + idx * 11 + b * 13) * 1.15;
          const target = b === 1 ? flowerBushCards : bushCards;
          target.push({
            x: bx,
            y: wy + bScale * 0.58,
            z: wallZ - side * 0.15,
            rotY: (hash01(idx * 29 + b) - 0.5) * 0.65,
            sx: bScale * 1.25,
            sy: bScale,
            tint: b % 2 === 0 ? "#c8ed7c" : "#ffffff",
          });
        }

        cx += w + 0.22 + hash01(seedBase + idx * 31) * 0.25;
        idx++;
      }
    };

    buildRow(-1, 280, 426, 4.45, 100);
    buildRow(1, 286, 412, 4.45, 500);

    // Stepped upper hillside backdrop row (matching reference left green hillside houses!)
    const upperSpots = [292, 314, 336, 360, 386, 408];
    upperSpots.forEach((ux, i) => {
      const uz = slopeCenterZ(ux) - 18.5 - (i % 2) * 3.0;
      const uy = getTerrainHeight(ux, uz, mapData) - 0.2;
      const variant = ((i + 2) % 3) as 0 | 1 | 2;
      houses.push({
        id: `up_${i}`,
        variant,
        x: ux,
        y: uy,
        z: uz,
        rotY: -sampleSlopeAngle(ux),
        scale: 0.96,
      });
    });

    // Dense 2D painted Ghibli tree/bush backdrop wall climbing up the left green hillside (only 2 tris per card!)
    const canopyCount = IS_MOBILE_GPU ? 58 : 96;
    for (let i = 0; i < canopyCount; i++) {
      const cx = 266 + hash01(i * 41.3) * 168;
      const depth = 11.5 + hash01(i * 17.9) * 28.0;
      const cz = slopeCenterZ(cx) - depth;
      const cy = getTerrainHeight(cx, cz, mapData);
      const sc = 4.2 + hash01(i * 29.1) * 4.6;
      bushCards.push({
        x: cx,
        y: cy + sc * 0.56,
        z: cz,
        rotY: (hash01(i * 13.7) - 0.5) * 0.9,
        sx: sc * 1.32,
        sy: sc * 1.05,
        tint: hash01(i * 7.3) > 0.45 ? "#b8e66c" : "#8bd15d",
      });
    }

    // 3. Stylize 3 base house templates + clone per placement
    const winMats: THREE.MeshStandardMaterial[] = [];
    const baseSources = [gTile.scene, gWood.scene, gTerra.scene];
    const houseObjects = houses.map((h) => ({
      ...h,
      obj: stylizeCoastalHouse(baseSources[h.variant], toonRamp, inkMat, winMats, disposables),
    }));

    // 4. Concrete utility poles + sagging overhead black power cables along right downhill curb!
    const polePlacements: Array<{ x: number; y: number; z: number; rotY: number; scene: THREE.Group }> = [];
    const poleCount = 6;
    for (let i = 0; i < poleCount; i++) {
      const s = 0.08 + (i / (poleCount - 1)) * 0.84;
      const px = THREE.MathUtils.lerp(SLOPE_START_X, SLOPE_END_X, s);
      const pz = slopeCenterZ(px) + SLOPE_WIDTH * 0.5 + 0.55;
      const py = getTerrainHeight(px, slopeCenterZ(px), mapData) - 0.1;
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
        rotY: Math.PI * 0.5 - sampleSlopeAngle(px),
        scene: poleClone,
      });
    }

    // Build sagging catenary wire geometry connecting utility pole tops down to the ocean!
    const wirePositions: number[] = [];
    for (let i = 0; i < polePlacements.length - 1; i++) {
      const a = polePlacements[i];
      const b = polePlacements[i + 1];
      for (const offsetZ of [-0.55, 0.55]) {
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

    // 5. Shared 2-tri card geometry & alphaTest materials for 2D painted bushes (ZERO heavy 3D meshes!)
    const cardGeo = new THREE.PlaneGeometry(1, 1);
    const bushMatPlain = new THREE.MeshToonMaterial({
      map: bushTexPlain,
      gradientMap: toonRamp,
      alphaTest: 0.44,
      side: THREE.DoubleSide,
    });
    const bushMatFlower = new THREE.MeshToonMaterial({
      map: bushTexFlower,
      gradientMap: toonRamp,
      alphaTest: 0.44,
      side: THREE.DoubleSide,
    });
    disposables.push(cardGeo, bushMatPlain, bushMatFlower);

    return {
      slopeGeo,
      approachGeo,
      roadMat,
      houseObjects,
      houseBoxes,
      polePlacements,
      wireGeo,
      wireMat,
      cardGeo,
      bushMatPlain,
      bushMatFlower,
      bushCards,
      flowerBushCards,
      winMats,
      disposables,
    };
  }, [gTile.scene, gWood.scene, gTerra.scene, gPole.scene, mapData, terrainVersion]);

  useEffect(() => {
    winMatsRef.current = built.winMats;
    const unregBoxes = registerBoxObstacles("coastal_slope_houses", built.houseBoxes);
    return () => {
      unregBoxes();
      for (const d of built.disposables) d.dispose();
      winMatsRef.current = [];
    };
  }, [built]);

  // Register sloped road ribbons as real 4-wheel drivable surfaces!
  useLayoutEffect(() => {
    const u1 = registerDrivableMesh(slopeRoadRef.current, "road");
    const u2 = registerDrivableMesh(approachRoadRef.current, "road");
    return () => {
      u1();
      u2();
    };
  }, [built]);

  // Populate 2D painted bush InstancedMeshes (only 2 draw calls total!)
  useLayoutEffect(() => {
    const fill = (mesh: THREE.InstancedMesh | null, cards: BushCardSpec[]) => {
      if (!mesh) return;
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, c.rotY, 0);
        dummy.scale.set(c.sx, c.sy, 1);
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
  }, [built]);

  useFrame((_, delta) => {
    updateCoastalWindowGlow(winMatsRef.current, Math.min(delta, 0.05));
  });

  return (
    <group name="Umihama_Coastal_Slope_Town">
      {/* Main Kamakura-style downhill slope lane leading straight toward the turquoise ocean */}
      <mesh
        ref={slopeRoadRef}
        geometry={built.slopeGeo}
        material={built.roadMat}
        receiveShadow
      />
      {/* Scenic ridge approach connecting SE Wind Turbine hill into top of Umihama Slope */}
      <mesh
        ref={approachRoadRef}
        geometry={built.approachGeo}
        material={built.roadMat}
        receiveShadow
      />

      {/* Tightly packed side-by-side Japanese coastal houses stepping downhill */}
      {built.houseObjects.map((h) => (
        <primitive
          key={h.id}
          object={h.obj}
          position={[h.x, h.y, h.z]}
          rotation={[0, h.rotY, 0]}
          scale={h.scale}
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

      {/* Ultra-lightweight 2D painted Ghibli bush & coastal hillside canopy cards (2 tris per card!) */}
      <instancedMesh
        ref={bushInstRef}
        args={[built.cardGeo, built.bushMatPlain, Math.max(1, built.bushCards.length)]}
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={flowerBushInstRef}
        args={[built.cardGeo, built.bushMatFlower, Math.max(1, built.flowerBushCards.length)]}
        receiveShadow
        frustumCulled={false}
      />
    </group>
  );
}

/**
 * Umihama Coastal Slope Town — Kamakura/Ghibli inspired downhill seaside street perched
 * beside the SE Wind Turbine ridge, descending straight toward the turquoise ocean bay.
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
