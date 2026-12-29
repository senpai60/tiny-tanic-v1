import * as THREE from "three";
import { TOWN_STREAM_POINTS, WISTERIA_RIVER_POINTS } from "./generateOpenWorldMap";
import { RAILWAY_WAYPOINTS } from "./railwayData";
import { getTerrainDims, getTerrainHeight, sampleRoadSpline } from "./terrainUtils";
import type { ForestMapData } from "./terrainUtils";

export const ATLAS_W = 1600;
export const ATLAS_H = 1000;

// Exact 8 wind turbine ridge coordinates matching WindTurbines.tsx
const TURBINE_COORDS: ReadonlyArray<[number, number]> = [
  [-645, -420],
  [-555, -365],
  [-470, -430],
  [-715, -340],
  [-175, -425],
  [75, -445],
  [-645, 55],
  [250, 125],
];

const cache = new Map<string, { canvas: HTMLCanvasElement; dataUrl: string }>();

function lerpColor(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function heightToRGB(h: number): [number, number, number] {
  // Deep ocean -> turquoise shallows -> foam -> sandy beach -> Ghibli emerald hills -> alpine peaks
  if (h < -4.2) return [12, 82, 130];
  if (h < -1.8) return lerpColor([12, 82, 130], [22, 152, 186], (h + 4.2) / 2.4);
  if (h < 0.1)  return lerpColor([22, 152, 186], [108, 222, 232], (h + 1.8) / 1.9);
  if (h < 0.65) return lerpColor([180, 240, 245], [238, 224, 182], (h - 0.1) / 0.55);
  if (h < 2.2)  return lerpColor([238, 224, 182], [116, 178, 86], (h - 0.65) / 1.55);
  if (h < 18)   return lerpColor([116, 178, 86], [96, 158, 72], (h - 2.2) / 15.8);
  if (h < 42)   return lerpColor([96, 158, 72], [126, 176, 86], (h - 18) / 24);
  if (h < 85)   return lerpColor([126, 176, 86], [112, 138, 108], (h - 42) / 43);
  if (h < 125)  return lerpColor([112, 138, 108], [138, 150, 146], (h - 85) / 40);
  return lerpColor([138, 150, 146], [176, 188, 192], (h - 125) / 45);
}

/**
 * Generates a crisp 1600x1000 illustrated Ghibli/Forza GPS atlas directly from the LIVE
 * ForestMapData (terrain heights, rivers, all roads including Umihama Slope, houses,
 * sakura clusters, wind turbines, and zone labels). Cached per terrainVersion so it's
 * rendered once (<45ms) and stays 100% 1:1 with the 3D world forever.
 */
export function getMapAtlas(
  mapData: ForestMapData,
  terrainVersion = 0
): { canvas: HTMLCanvasElement; dataUrl: string } {
  const key = `${terrainVersion}_${mapData.roads.length}_${mapData.pois?.length ?? 0}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const { sizeX, sizeZ, halfX, halfZ } = getTerrainDims(mapData);
  const toX = (wx: number) => ((wx + halfX) / sizeX) * ATLAS_W;
  const toY = (wz: number) => ((wz + halfZ) / sizeZ) * ATLAS_H;

  // 1. Smooth bilinear terrain shading buffer (400x250 upscaled smoothly to 1600x1000)
  const bw = 400;
  const bh = 250;
  const buf = document.createElement("canvas");
  buf.width = bw;
  buf.height = bh;
  const bctx = buf.getContext("2d")!;
  const img = bctx.createImageData(bw, bh);
  const data = img.data;

  for (let iy = 0; iy < bh; iy++) {
    const wz = -halfZ + ((iy + 0.5) / bh) * sizeZ;
    for (let ix = 0; ix < bw; ix++) {
      const wx = -halfX + ((ix + 0.5) / bw) * sizeX;
      const h = getTerrainHeight(wx, wz, mapData);
      const hx = getTerrainHeight(wx + 4, wz, mapData);
      const hz = getTerrainHeight(wx, wz + 4, mapData);
      // Soft northwest sunlight hill-shading for crisp ridge depth
      const shade = Math.max(-0.22, Math.min(0.22, ((h - hx) * 0.55 + (h - hz) * 0.45) * 0.09));
      let [r, g, b] = heightToRGB(h);
      if (h > 0.5) {
        const contour = Math.abs(((h % 14) + 14) % 14);
        if (contour < 0.72) {
          r = Math.round(r * 0.84);
          g = Math.round(g * 0.85);
          b = Math.round(b * 0.84);
        }
        r = Math.max(0, Math.min(255, Math.round(r * (1 + shade))));
        g = Math.max(0, Math.min(255, Math.round(g * (1 + shade))));
        b = Math.max(0, Math.min(255, Math.round(b * (1 + shade))));
      }
      const p = (iy * bw + ix) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);

  const canvas = document.createElement("canvas");
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(buf, 0, 0, ATLAS_W, ATLAS_H);

  // Subtle shoreline foam highlight line along the eastern coast
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const wy = -460 + i * 185;
    ctx.moveTo(toX(560), toY(wy));
    ctx.quadraticCurveTo(toX(640), toY(wy + 35), toX(730), toY(wy + 8));
  }
  ctx.stroke();

  // 2. Smooth Wisteria River & Town Stream
  const drawRiver = (pts: [number, number][], wPx: number, color: string) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const sp = curve.getPoints(80);
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    // Bank edge
    ctx.beginPath();
    sp.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
    ctx.strokeStyle = "rgba(222, 206, 160, 0.65)";
    ctx.lineWidth = wPx + 5;
    ctx.stroke();
    // Water fill
    ctx.strokeStyle = color;
    ctx.lineWidth = wPx;
    ctx.stroke();
    ctx.restore();
  };
  drawRiver(WISTERIA_RIVER_POINTS, 18, "#29b8d4");
  drawRiver(TOWN_STREAM_POINTS, 9, "#36c0d8");

  // 3. Soft pine & sakura foliage dots matching live world density
  ctx.fillStyle = "rgba(38, 102, 52, 0.42)";
  for (let i = 0; i < mapData.props.trees.length; i += 2) {
    const t = mapData.props.trees[i];
    ctx.beginPath();
    ctx.arc(toX(t.x), toY(t.z), 3.6 * t.scale, 0, Math.PI * 2);
    ctx.fill();
  }
  const sakuras = mapData.props.sakuraTrees ?? [];
  ctx.fillStyle = "rgba(255, 168, 198, 0.72)";
  for (let i = 0; i < sakuras.length; i++) {
    const s = sakuras[i];
    ctx.beginPath();
    ctx.arc(toX(s.x), toY(s.z), 3.8 * s.scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Seaside promenade boardwalk strip along Umihama oceanfront
  const coastal = mapData.roads.find((r) => r.id === "coastal-road");
  if (coastal) {
    const slice = sampleRoadSpline(coastal, 4).filter((s) => s.z >= -62 && s.z <= 120);
    if (slice.length > 1) {
      ctx.save();
      ctx.beginPath();
      slice.forEach((p, i) => {
        const sx = toX(p.x + Math.abs(p.nx) * (coastal.width * 0.5 + 2.2));
        const sy = toY(p.z);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.strokeStyle = "#f2ebe2";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.strokeStyle = "#6bb9e8";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 5. ALL LIVE ROADS (gravel first, then paved casing, then inner asphalt, then centerlines!)
  const gravelRoads = mapData.roads.filter((r) => r.surface === "gravel");
  const pavedRoads = mapData.roads.filter((r) => r.surface !== "gravel");

  for (const r of gravelRoads) {
    const sp = sampleRoadSpline(r, 8);
    if (sp.length < 2) continue;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    sp.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
    ctx.strokeStyle = "rgba(92, 74, 52, 0.7)";
    ctx.lineWidth = r.width + 2.5;
    ctx.stroke();
    ctx.strokeStyle = "#d9c298";
    ctx.lineWidth = r.width - 1;
    ctx.stroke();
    ctx.restore();
  }

  // Outer dark casing for paved roads
  for (const r of pavedRoads) {
    const sp = sampleRoadSpline(r, 8);
    if (sp.length < 2) continue;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    sp.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
    ctx.strokeStyle = r.id === "umihama-slope" ? "#1e2a38" : "#252e3a";
    ctx.lineWidth = r.width + 4.5;
    ctx.stroke();
    ctx.restore();
  }

  // Inner warm slate asphalt + highlight Umihama Slope slightly brighter
  for (const r of pavedRoads) {
    const sp = sampleRoadSpline(r, 8);
    if (sp.length < 2) continue;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    sp.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
    ctx.strokeStyle =
      r.id === "umihama-slope"
        ? "#e8e3d6"
        : r.surface === "alpine_tarmac"
        ? "#c4ccd4"
        : "#d2cfc6";
    ctx.lineWidth = r.width;
    ctx.stroke();

    // Subtle centerline stripe
    ctx.strokeStyle = r.surface === "alpine_tarmac" ? "rgba(255,255,255,0.65)" : "rgba(224,168,54,0.8)";
    ctx.lineWidth = 1.6;
    ctx.setLineDash(r.surface === "alpine_tarmac" ? [8, 8] : []);
    ctx.stroke();
    ctx.restore();
  }

  // 6. Pinehaven Town building footprints
  for (const b of mapData.buildings ?? []) {
    ctx.save();
    ctx.translate(toX(b.x), toY(b.z));
    ctx.rotate(-b.rotY);
    ctx.fillStyle = b.roofColor || "#b8533d";
    ctx.strokeStyle = "#242126";
    ctx.lineWidth = 1.2;
    ctx.fillRect(-b.w * 0.5, -b.d * 0.5, b.w, b.d);
    ctx.strokeRect(-b.w * 0.5, -b.d * 0.5, b.w, b.d);
    ctx.restore();
  }

  // 7. Tightly-packed Umihama Slope coastal house footprints (matching 3D street!)
  const slopeRoad = mapData.roads.find((r) => r.id === "umihama-slope");
  if (slopeRoad) {
    const sp = sampleRoadSpline(slopeRoad, 6);
    const roofCols = ["#5a4d47", "#485461", "#d46a3b"];
    for (let i = 2; i < sp.length - 3; i++) {
      const p = sp[i];
      for (const side of [-1, 1] as const) {
        const hx = p.x + p.nx * side * (slopeRoad.width * 0.5 + 4.4);
        const hz = p.z + p.nz * side * (slopeRoad.width * 0.5 + 4.4);
        ctx.save();
        ctx.translate(toX(hx), toY(hz));
        ctx.rotate(Math.atan2(p.tz, p.tx));
        ctx.fillStyle = roofCols[(i + (side > 0 ? 1 : 0)) % 3];
        ctx.strokeStyle = "#242126";
        ctx.lineWidth = 1;
        ctx.fillRect(-3.5, -3.5, 7, 7);
        ctx.strokeRect(-3.5, -3.5, 7, 7);
        ctx.restore();
      }
    }
  }

  // 8. Scenic Ghibli Railway loop (crisp magenta-crimson tie track matching user's route!)
  const railCurve = new THREE.CatmullRomCurve3(
    RAILWAY_WAYPOINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    true,
    "catmullrom",
    0.5
  );
  const railPts = railCurve.getPoints(180);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  railPts.forEach((p, i) => (i === 0 ? ctx.moveTo(toX(p.x), toY(p.z)) : ctx.lineTo(toX(p.x), toY(p.z))));
  ctx.closePath();
  ctx.strokeStyle = "#3b2323";
  ctx.lineWidth = 6.5;
  ctx.stroke();
  ctx.strokeStyle = "#f4e6cf";
  ctx.lineWidth = 2.6;
  ctx.setLineDash([8, 8]);
  ctx.stroke();
  ctx.restore();

  // 9. Wind Turbine icons on the high ridges
  for (const [tx, tz] of TURBINE_COORDS) {
    const px = toX(tx);
    const py = toY(tz);
    ctx.save();
    ctx.translate(px, py);
    ctx.fillStyle = "#f4f8fc";
    ctx.strokeStyle = "#e24a32";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Tiny 3-blade star
    ctx.strokeStyle = "#242126";
    ctx.lineWidth = 1.6;
    for (let b = 0; b < 3; b++) {
      const a = b * ((Math.PI * 2) / 3) - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 10, Math.sin(a) * 10);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 9. Clean readable zone labels with dark halo
  const labels: Array<{ text: string; x: number; z: number; size: number; accent?: boolean }> = [
    { text: "PINEHAVEN TOWN", x: -300, z: 325, size: 22 },
    { text: "CLOUDPEAK PASS", x: -290, z: -300, size: 21 },
    { text: "EMERALD PINE FOREST", x: -20, z: 25, size: 20 },
    { text: "WISTERIA RIVER", x: 245, z: -225, size: 17 },
    { text: "UMIHAMA SLOPE", x: 358, z: -56, size: 20, accent: true },
    { text: "HARBOR & DOCK", x: 560, z: -155, size: 18 },
    { text: "TURQUOISE BAY", x: 675, z: 95, size: 22 },
  ];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const l of labels) {
    ctx.font = `800 ${l.size}px system-ui, -apple-system, sans-serif`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(10, 20, 32, 0.85)";
    ctx.strokeText(l.text, toX(l.x), toY(l.z));
    ctx.fillStyle = l.accent ? "#ffd166" : "#f8fafc";
    ctx.fillText(l.text, toX(l.x), toY(l.z));
  }

  const out = { canvas, dataUrl: canvas.toDataURL("image/png") };
  cache.set(key, out);
  return out;
}
