import * as THREE from "three";
import { TOWN_STREAM_POINTS, WISTERIA_RIVER_POINTS } from "./generateOpenWorldMap";
import { getTerrainDims, getTerrainHeight, getTerrainNormal, sampleRoadSpline } from "./terrainUtils";
import type { ForestMapData } from "./terrainUtils";

export const HEIGHT_MIN = -20;
export const HEIGHT_MAX = 180;

export interface MeadowTextures {
  heightTex: THREE.DataTexture;
  maskTex: THREE.CanvasTexture;
  heightGridSize: [number, number];
  worldSize: [number, number];
  worldHalf: [number, number];
  dispose: () => void;
}

/**
 * Encodes the terrain heightmap into a 16-bit precision RG UnsignedByte DataTexture
 * (0.003m precision, universally supported on desktop + iOS Safari / Android WebGL
 * without requiring OES_texture_float_linear!).
 */
function buildHeightTexture(mapData: ForestMapData): THREE.DataTexture {
  const { sizeX, sizeZ, segmentsX, segmentsZ, halfX, halfZ } = getTerrainDims(mapData);
  const w = segmentsX + 1;
  const h = segmentsZ + 1;
  const data = new Uint8Array(w * h * 4);
  const span = HEIGHT_MAX - HEIGHT_MIN;

  for (let iz = 0; iz < h; iz++) {
    const wz = -halfZ + (iz / segmentsZ) * sizeZ;
    for (let ix = 0; ix < w; ix++) {
      const wx = -halfX + (ix / segmentsX) * sizeX;
      // Sample the shared carved getTerrainHeight so GPU grass sits flush along roads & mountains!
      const y = getTerrainHeight(wx, wz, mapData);
      const norm = Math.max(0, Math.min(1, (y - HEIGHT_MIN) / span));
      const v16 = Math.round(norm * 65535);
      const hi = (v16 >> 8) & 255;
      const lo = v16 & 255;
      const o = (iz * w + ix) * 4;
      data[o] = hi;
      data[o + 1] = lo;
      data[o + 2] = 0;
      data[o + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws a smooth 512x320 RGB mask canvas over the entire 1600x1000 map:
 *   R = grass density mask (0 on roads, rivers, buildings, beaches, steep cliffs; 1 on lush meadows)
 *   G = roadside shoulder band (1 within 0.5m-6.5m outside road edges for thick wildflowers!)
 *   B = meadow elevation lushness factor
 */
function buildMaskTexture(mapData: ForestMapData): THREE.CanvasTexture {
  const { sizeX, sizeZ, halfX, halfZ } = getTerrainDims(mapData);
  // High-res 1024x640 mask (~1.56m/px) so road edges & tight curves carve cleanly without grass bleed!
  const mw = 1024;
  const mh = 640;
  const canvas = document.createElement("canvas");
  canvas.width = mw;
  canvas.height = mh;
  const ctx = canvas.getContext("2d");

  const toPxX = (wx: number) => ((wx + halfX) / sizeX) * mw;
  const toPxY = (wz: number) => ((wz + halfZ) / sizeZ) * mh;
  const scaleX = mw / sizeX;
  const scaleY = mh / sizeZ;

  if (ctx) {
    // 1. Base pixel pass for terrain height & slope (beach, ocean, cliffs)
    const img = ctx.createImageData(mw, mh);
    const nVec = new THREE.Vector3();
    for (let py = 0; py < mh; py++) {
      const wz = -halfZ + ((py + 0.5) / mh) * sizeZ;
      for (let px = 0; px < mw; px++) {
        const wx = -halfX + ((px + 0.5) / mw) * sizeX;
        const y = getTerrainHeight(wx, wz, mapData);
        const ny = getTerrainNormal(wx, wz, mapData, nVec).y;

        // Smooth grass mask fading cleanly above sandy shoreline & below steep cliff threshold
        const beachFade = THREE.MathUtils.smoothstep(y, 2.0, 4.2);
        const slopeFade = THREE.MathUtils.smoothstep(ny, 0.72, 0.85);
        const mask = Math.round(beachFade * slopeFade * 255);
        // Slightly taller meadows on sunny mid slopes & forest clearings
        const lush = Math.round(THREE.MathUtils.clamp(0.65 + (1 - Math.abs(y - 18) / 80) * 0.35, 0.4, 1) * 255);
        const o = (py * mw + px) * 4;
        img.data[o] = mask;
        img.data[o + 1] = 0; // G filled below with roadside shoulder mask
        img.data[o + 2] = lush;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // 2. Paint roadside shoulder wildflower band into G channel using offscreen mask canvas
    const roadCanvas = document.createElement("canvas");
    roadCanvas.width = mw;
    roadCanvas.height = mh;
    const rctx = roadCanvas.getContext("2d");

    if (rctx) {
      rctx.fillStyle = "#000000";
      rctx.fillRect(0, 0, mw, mh);
      rctx.lineCap = "round";
      rctx.lineJoin = "round";

      // Wide green shoulder band (road width/2 + 6.5m)
      for (const road of mapData.roads) {
        const pts = sampleRoadSpline(road, 4.0);
        if (pts.length < 2) continue;
        rctx.beginPath();
        rctx.moveTo(toPxX(pts[0].x), toPxY(pts[0].z));
        for (let i = 1; i < pts.length; i++) {
          rctx.lineTo(toPxX(pts[i].x), toPxY(pts[i].z));
        }
        rctx.strokeStyle = "#00ff00";
        rctx.lineWidth = Math.max(2, (road.width + 13.0) * (scaleX + scaleY) * 0.5);
        rctx.stroke();
      }

      // Carve road interiors out of R (grass) AND G (shoulder) so asphalt stays razor clean
      const maskImg = ctx.getImageData(0, 0, mw, mh);
      const roadImg = rctx.getImageData(0, 0, mw, mh);

      // Copy wide shoulder G channel where terrain allows grass
      for (let i = 0; i < maskImg.data.length; i += 4) {
        if (maskImg.data[i] > 40) {
          maskImg.data[i + 1] = roadImg.data[i + 1];
        }
      }
      ctx.putImageData(maskImg, 0, 0);

      // Soft dark erase along exact road asphalt width (leaving slight natural grass overhang right up to edge!)
      ctx.globalCompositeOperation = "source-over";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const eraseStroke = (pts: [number, number][], worldWidth: number) => {
        if (pts.length < 2) return;
        ctx.beginPath();
        ctx.moveTo(toPxX(pts[0][0]), toPxY(pts[0][1]));
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(toPxX(pts[i][0]), toPxY(pts[i][1]));
        }
        ctx.strokeStyle = "rgba(0, 0, 0, 1)";
        ctx.lineWidth = Math.max(1.8, worldWidth * (scaleX + scaleY) * 0.5);
        ctx.stroke();
      };

      // Erase roads with +1.2m exclusion margin past BOTH asphalt edges (zero grass poking onto road!)
      for (const road of mapData.roads) {
        const pts = sampleRoadSpline(road, 2.5);
        eraseStroke(
          pts.map((p) => [p.x, p.z]),
          road.width + 2.4
        );
      }

      // Erase all 3 bridge approaches cleanly so zero grass pokes through bridge decks or asphalt
      ctx.save();
      ctx.translate(toPxX(-159.1), toPxY(168.8));
      ctx.rotate(-2.5345);
      ctx.fillRect(-9.2 * scaleX, -15.5 * scaleY, 18.4 * scaleX, 31 * scaleY);
      ctx.restore();
      ctx.save();
      ctx.translate(toPxX(-455.0), toPxY(45.0));
      ctx.rotate(2.5473);
      ctx.fillRect(-6.8 * scaleX, -12.5 * scaleY, 13.6 * scaleX, 25 * scaleY);
      ctx.restore();
      ctx.save();
      ctx.translate(toPxX(465.2), toPxY(-97.2));
      ctx.rotate(0.088);
      ctx.fillRect(-9.5 * scaleX, -22.5 * scaleY, 19 * scaleX, 45 * scaleY);
      ctx.restore();

      // Erase Wisteria River, Town Stream & Hidden Waterfall Pool
      const riverCurve = new THREE.CatmullRomCurve3(
        WISTERIA_RIVER_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z))
      );
      eraseStroke(
        riverCurve.getPoints(90).map((p) => [p.x, p.z]),
        38
      );
      const streamCurve = new THREE.CatmullRomCurve3(
        TOWN_STREAM_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z))
      );
      eraseStroke(
        streamCurve.getPoints(70).map((p) => [p.x, p.z]),
        22
      );
      ctx.fillStyle = "rgba(0,0,0,1)";
      ctx.beginPath();
      ctx.arc(toPxX(176), toPxY(-330), 48 * scaleX, 0, Math.PI * 2);
      ctx.fill();

      // Erase central town plaza circle
      ctx.beginPath();
      ctx.arc(toPxX(-300), toPxY(265), 11 * scaleX, 0, Math.PI * 2);
      ctx.fill();

      // Erase building footprints (with slight cozy yard padding)
      const buildings = mapData.buildings ?? [];
      for (const b of buildings) {
        ctx.save();
        ctx.translate(toPxX(b.x), toPxY(b.z));
        ctx.rotate(-b.rotY);
        const bw = (b.w + 2.4) * scaleX;
        const bd = (b.d + 2.4) * scaleY;
        ctx.fillRect(-bw / 2, -bd / 2, bw, bd);
        ctx.restore();
      }

      // Erase Café, Valley Mart, Gas Stop, Overlook deck, Boat Yard & River Dock footprints
      for (const poi of mapData.pois ?? []) {
        if (poi.kind === "coffee" || poi.kind === "grocery") {
          ctx.beginPath();
          ctx.arc(toPxX(poi.x), toPxY(poi.z), 13.5 * scaleX, 0, Math.PI * 2);
          ctx.fill();
        } else if (poi.kind === "gas" || poi.kind === "overlook") {
          ctx.beginPath();
          ctx.arc(toPxX(poi.x), toPxY(poi.z), 12 * scaleX, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.beginPath();
      ctx.arc(toPxX(mapData.landmarks.boatYard.x + 8), toPxY(mapData.landmarks.boatYard.z), 13 * scaleX, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(toPxX(mapData.landmarks.riverDock.x), toPxY(mapData.landmarks.riverDock.z), 10 * scaleX, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  // IMPORTANT: flipY = false so canvas py=0 (wz = -halfZ) matches heightTex row 0 & shader world UV directly!
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export function buildMeadowTextures(mapData: ForestMapData): MeadowTextures {
  const { sizeX, sizeZ, segmentsX, segmentsZ, halfX, halfZ } = getTerrainDims(mapData);
  const heightTex = buildHeightTexture(mapData);
  const maskTex = buildMaskTexture(mapData);

  return {
    heightTex,
    maskTex,
    heightGridSize: [segmentsX + 1, segmentsZ + 1],
    worldSize: [sizeX, sizeZ],
    worldHalf: [halfX, halfZ],
    dispose: () => {
      heightTex.dispose();
      maskTex.dispose();
    },
  };
}

/**
 * Generates a crisp painted 2D Studio Ghibli wildflower & clover-tuft alpha-cutout
 * sprite sheet on an offscreen canvas (tiny white daisies, sky-blue blossoms,
 * warm golden/orange wildflower dots, and painterly green grass/leaf blades).
 */
export function createWildflowerSpriteTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    const drawBlade = (
      baseX: number,
      tipX: number,
      tipY: number,
      width: number,
      colorBot: string,
      colorTop: string
    ) => {
      const grad = ctx.createLinearGradient(baseX, h, tipX, tipY);
      grad.addColorStop(0, colorBot);
      grad.addColorStop(0.55, colorTop);
      grad.addColorStop(1, "#bfe655");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(baseX - width, h);
      ctx.quadraticCurveTo((baseX + tipX) * 0.5 - width * 0.45, (h + tipY) * 0.52, tipX, tipY);
      ctx.quadraticCurveTo((baseX + tipX) * 0.5 + width * 0.45, (h + tipY) * 0.52, baseX + width, h);
      ctx.closePath();
      ctx.fill();
    };

    // Short painted green stems matching the sunlit velvet meadow (#337d52 -> #a4d94c)
    const backBlades: Array<[number, number, number, number]> = [
      [48, 22, 118, 12],
      [78, 56, 86, 12],
      [110, 96, 74, 11],
      [146, 164, 70, 12],
      [178, 204, 92, 12],
      [208, 236, 126, 11],
      [126, 124, 62, 12],
    ];
    for (const [bx, tx, ty, bw] of backBlades) {
      drawBlade(bx, tx, ty, bw, "#2b784e", "#6eb846");
    }

    const frontBlades: Array<[number, number, number, number]> = [
      [62, 36, 138, 10],
      [96, 80, 110, 10],
      [128, 138, 98, 10],
      [158, 178, 110, 10],
      [190, 218, 138, 10],
    ];
    for (const [bx, tx, ty, bw] of frontBlades) {
      drawBlade(bx, tx, ty, bw, "#337d52", "#a4d94c");
    }

    // Helper: draw crisp painterly 2D daisy blossom (matches reference meadow dots)
    const drawDaisy = (cx: number, cy: number, r: number, petalCol: string, centerCol: string) => {
      ctx.fillStyle = petalCol;
      const petals = 5;
      for (let i = 0; i < petals; i++) {
        const a = (i / petals) * Math.PI * 2 + 0.2;
        ctx.beginPath();
        ctx.ellipse(
          cx + Math.cos(a) * r * 0.68,
          cy + Math.sin(a) * r * 0.68,
          r * 0.56,
          r * 0.42,
          a,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.fillStyle = centerCol;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
    };

    // Tiny pure white daisies (#ffffff) with warm yellow centers (#f5c842) high in top half
    drawDaisy(68, 46, 18.5, "#ffffff", "#f5c842");
    drawDaisy(166, 36, 17.5, "#ffffff", "#f5c842");
    drawDaisy(124, 76, 16.5, "#ffffff", "#f5c842");
    drawDaisy(210, 70, 15.5, "#ffffff", "#f5c842");
    drawDaisy(42, 92, 14.5, "#ffffff", "#f5c842");

    // Delicate sky-blue blossoms (#9ad4ff)
    drawDaisy(114, 34, 16, "#9ad4ff", "#ffffff");
    drawDaisy(64, 108, 15, "#9ad4ff", "#ffffff");
    drawDaisy(188, 72, 15, "#9ad4ff", "#ffffff");
    drawDaisy(148, 114, 14, "#9ad4ff", "#ffffff");

    // Soft yellow meadow flowers (#f7dc6f)
    const buds: Array<[number, number, number, string]> = [
      [146, 26, 11, "#f7dc6f"],
      [96, 72, 10, "#f5c842"],
      [178, 102, 10, "#f7dc6f"],
      [126, 18, 9.5, "#f5c842"],
    ];
    for (const [bx, by, br, col] of buds) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fffef5";
      ctx.beginPath();
      ctx.arc(bx - br * 0.25, by - br * 0.25, br * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
