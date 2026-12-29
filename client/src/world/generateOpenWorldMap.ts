import * as THREE from "three";
import {
  applyTerrainBrush,
  carveRoadsIntoTerrain,
  fbmRidge,
  isPointNearAnyRoad,
  sampleRoadSpline,
} from "./terrainUtils";
import type {
  ForestMapData,
  MapPOI,
  MapZoneLabel,
  PropEntry,
  RoadDef,
  SidewalkRect,
  TownBuilding,
} from "./terrainUtils";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function hash2(ix: number, iz: number): number {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Exact organic eastern coastline control points [z, coastX] from the 16:9 blueprint map!
// Pulled tightly along coastal-road near Umihama Slope (Z = -50..+160) so sparkling ocean water
// sits RIGHT behind the seaside promenade & railing (zero empty green strip blocking the view!).
const COAST_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(430, 0, -500),
    new THREE.Vector3(450, 0, -350),
    new THREE.Vector3(510, 0, -250),
    new THREE.Vector3(525, 0, -150), // Harbor Cove
    new THREE.Vector3(468, 0, -55),  // Wisteria River mouth meeting seawall
    new THREE.Vector3(459, 0, -14),  // RIGHT behind Umihama Slope T-junction!
    new THREE.Vector3(454, 0, 20),   // Oceanfront cliffside promenade
    new THREE.Vector3(519, 0, 140),  // Hugs coastal-road east side
    new THREE.Vector3(557, 0, 220),  // Eastern headland cape right beside road
    new THREE.Vector3(490, 0, 350),  // Southern sandy bay
    new THREE.Vector3(430, 0, 500),
  ],
  false,
  "catmullrom",
  0.5
);
const COAST_LUT = (() => {
  const pts = COAST_CURVE.getPoints(200);
  const lut = new Float32Array(1001);
  for (let zi = 0; zi <= 1000; zi++) {
    const z = -500 + zi;
    let bestX = 500;
    let bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.abs(pts[i].z - z);
      if (d < bestD) {
        bestD = d;
        bestX = pts[i].x;
      }
    }
    lut[zi] = bestX;
  }
  return lut;
})();

export function getCoastX(z: number): number {
  const idx = Math.max(0, Math.min(1000, Math.round(z + 500)));
  return COAST_LUT[idx];
}

export const WISTERIA_RIVER_POINTS: [number, number][] = [
  [144, -500],
  [176, -330],
  [165, -240],
  [240, -180],
  [330, -145],
  [395, -90],
  [495, -75],
];

export const TOWN_STREAM_POINTS: [number, number][] = [
  [-800, 120],
  [-640, 90],
  [-455, 45],
  [-300, 45],
  [-200, 120],
  [-160, 170],
  [-60, 230],
  [40, 285],
  [95, 400],
  [80, 500],
];

function minDistToPolyline(
  wx: number,
  wz: number,
  samples: THREE.Vector3[]
): number {
  let best = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = Math.hypot(wx - samples[i].x, wz - samples[i].z);
    if (d < best) best = d;
  }
  return best;
}

/**
 * EXACT 1:1 1600 x 1000 (192 x 120 grid) 3D clone of /public/textures/pinehaven_map.png!
 * Maps 1:1 onto the 16:9 illustrated map image: u = (x + 800)/1600, v = (z + 500)/1000.
 */
export function generatePinehavenOpenWorldMap(): ForestMapData {
  const sizeX = 1600;
  const sizeZ = 1000;
  const segmentsX = 192;
  const segmentsZ = 120;
  const halfX = sizeX / 2;
  const halfZ = sizeZ / 2;
  const stride = segmentsX + 1;
  const stepX = sizeX / segmentsX;
  const stepZ = sizeZ / segmentsZ;
  const heights = new Array<number>((segmentsZ + 1) * stride).fill(0);

  const wisteriaSamples = new THREE.CatmullRomCurve3(
    WISTERIA_RIVER_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z))
  ).getPoints(120);

  const streamSamples = new THREE.CatmullRomCurve3(
    TOWN_STREAM_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z))
  ).getPoints(120);

  for (let iz = 0; iz <= segmentsZ; iz++) {
    const wz = -halfZ + iz * stepZ;
    const shoreX = getCoastX(wz);

    for (let ix = 0; ix <= segmentsX; ix++) {
      const wx = -halfX + ix * stepX;
      const ridge = fbmRidge(wx * 0.0042 + 2.7, wz * 0.0042 + 6.1);

      // Emerald Pine Forest rolling wooded hills (y = 10..34)
      const rolling = (Math.sin(wx * 0.007) * Math.cos(wz * 0.0065) + 1) * 8.0;
      let h = 11.5 + rolling + ridge * 13.5;

      // Pinehaven Town flat SW valley terrace (y = 5) inside X: [-560, -90], Z: [+80, +460]
      const tdx = Math.max(0, Math.max(-560 - wx, wx - -90));
      const tdz = Math.max(0, Math.max(80 - wz, wz - 460));
      const townEdge = Math.hypot(tdx, tdz) / 88;
      if (townEdge < 1) {
        const s = townEdge * townEdge * (3 - 2 * townEdge);
        h = 5.0 * (1 - s) + h * s;
      }

      // Cloudpeak Mountain Pass massive rocky alpine ridge across X: [-800,-50], Z: [-500,-100]
      if (wx < 10 && wz < -60) {
        const mx = Math.max(0, Math.min(1, (-wx - 40) / 420));
        const mz = Math.max(0, Math.min(1, (-wz - 90) / 340));
        const mFactor = Math.pow(mx * mz, 0.72);
        const peak = 20 + mFactor * 96 + ridge * 26 * mFactor;
        // Towering rocky alpine peaks behind overlook (X < -420, Z < -180)
        let backPeak = 0;
        if (wx < -380 && wz < -160) {
          const bx = Math.min(1, (-380 - wx) / 260);
          const bz = Math.min(1, (-160 - wz) / 220);
          backPeak = bx * bz * (48 + ridge * 22);
        }
        h = Math.max(h, peak + backPeak);
      }

      // Flat summit overlook plateau at (-256, -400, y = 116)
      const ovD = Math.hypot(wx + 256, wz + 400);
      if (ovD < 66) {
        const t = Math.max(0, Math.min(1, (ovD - 28) / 38));
        const s = t * t * (3 - 2 * t);
        h = 116.0 * (1 - s) + h * s;
      }

      // Waterfall high cliff behind (+176, -330) so water plunges from y ≈ 44
      if (wz < -345 && wx > 75 && wx < 265) {
        const cliffT = Math.max(0, Math.min(1, (-345 - wz) / 36));
        h = Math.max(h, 44 * cliffT + ridge * 8);
      }

      // Organic eastern coastline -> sandy beach (0.8) -> underwater (-6)
      const dxCoast = wx - shoreX;
      if (dxCoast > -105) {
        if (dxCoast < 0) {
          const inlandT = Math.max(0, Math.min(1, -dxCoast / 38));
          const s = inlandT * inlandT * (3 - 2 * inlandT);
          const cliffBonus = wz > 120 && wz < 320 ? 18 + ridge * 9 : 13 + ridge * 6;
          h = 0.8 * (1 - s) + Math.max(h, cliffBonus) * s;
        } else {
          const depthT = Math.min(1, dxCoast / 58);
          h = 0.8 * (1 - depthT) + -6.0 * depthT;
        }
      }

      // Harbor Cove gently sloped waterfront (y = 2.0) around (+495, -160)
      const harborD = Math.hypot((wx - 495) / 72, (wz + 160) / 86);
      if (harborD < 1 && wx < shoreX + 8) {
        const s = harborD * harborD * (3 - 2 * harborD);
        h = 2.0 * (1 - s) + h * s;
      }

      // Carve Wisteria River (width 28..38, bed y = -2) & Hidden Waterfall Pool (radius 46)
      const rDist = minDistToPolyline(wx, wz, wisteriaSamples);
      if (rDist < 34) {
        const s = Math.max(0, Math.min(1, (rDist - 15) / 19));
        const k = s * s * (3 - 2 * s);
        h = -2.0 * (1 - k) + h * k;
      }
      const poolD = Math.hypot(wx - 176, wz + 330);
      if (poolD < 52) {
        const s = Math.max(0, Math.min(1, (poolD - 30) / 22));
        const k = s * s * (3 - 2 * s);
        h = -2.2 * (1 - k) + h * k;
      }

      // Carve Pinehaven Town Stream (width 16..20, bed y = -0.2, water y = 1.6)
      const sDist = minDistToPolyline(wx, wz, streamSamples);
      if (sDist < 22) {
        const s = Math.max(0, Math.min(1, (sDist - 9) / 13));
        const k = s * s * (3 - 2 * s);
        h = -0.2 * (1 - k) + h * k;
      }

      heights[iz * stride + ix] = round2(Math.max(-6.5, Math.min(170, h)));
    }
  }

  // Build tilted 4x3 Pinehaven Town street grid rotated ~38° clockwise around (-300, +255)
  const townCX = -300;
  const townCZ = 255;
  const theta = (38 * Math.PI) / 180;
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const rotTown = (lx: number, lz: number, y = 5.0): [number, number, number] => [
    round2(townCX + lx * cosT - lz * sinT),
    y,
    round2(townCZ + lx * sinT + lz * cosT),
  ];

  const roads: RoadDef[] = [
    // Road 1 — Pinehaven Town 4x3 Tilted Grid (38° diagonal), trimmed EXACTLY to outer box
    // (lx: [-130, +130], lz: [-90, +75]) — ZERO dangling dead-end stubs on any corner!
    { id: "town-u0", points: [rotTown(-130, -90), rotTown(0, -90), rotTown(130, -90)], width: 10, surface: "asphalt_yellow", leftEdge: "none", rightEdge: "none", chevrons: false },
    { id: "town-u1", points: [rotTown(-130, -10), rotTown(0, -10), rotTown(130, -10)], width: 10, surface: "asphalt_yellow", leftEdge: "none", rightEdge: "none", chevrons: false },
    { id: "town-u2", points: [rotTown(-130, 75), rotTown(0, 75), rotTown(130, 75)], width: 10, surface: "asphalt_yellow", leftEdge: "none", rightEdge: "none", chevrons: false },
    { id: "town-v0", points: [rotTown(-130, -90), rotTown(-130, 0), rotTown(-130, 75)], width: 10, surface: "asphalt_yellow", leftEdge: "none", rightEdge: "none", chevrons: false },
    { id: "town-v1", points: [rotTown(-45, -90), rotTown(-45, 0), rotTown(-45, 75)], width: 10, surface: "asphalt_yellow", leftEdge: "none", rightEdge: "none", chevrons: false },
    { id: "town-v2", points: [rotTown(45, -90), rotTown(45, 0), rotTown(45, 75)], width: 10, surface: "asphalt_yellow", leftEdge: "none", rightEdge: "none", chevrons: false },
    { id: "town-v3", points: [rotTown(130, -90), rotTown(130, 0), rotTown(130, 75)], width: 10, surface: "asphalt_yellow", leftEdge: "none", rightEdge: "none", chevrons: false },
    // West Exit Road — snaps exact 0.00m onto SW corner (u2 / v0)
    {
      id: "town-west-exit",
      points: [rotTown(-130, 75, 5.0), [-580, 7, 270], [-800, 12, 330]],
      width: 11,
      surface: "asphalt_yellow",
      leftEdge: "none",
      rightEdge: "none",
      chevrons: false,
    },

    // Road 2 — Main Emerald Forest S-Curve Highway — snaps exact 0.00m onto town u0 / v2 junction!
    {
      id: "main-highway",
      points: [
        rotTown(45, -90, 5.2),
        [-160, 5.5, 170],   // Town Bridge
        [-125, 10.2, 115],  // Shared exact junction with south-highway & picnic-trail!
        [-130, 10.5, 90],
        [-150, 14.5, 30],
        [-40, 18.0, -35],
        [35, 21.0, -100],
        [-10, 22.5, -170],
        [-100, 24.0, -185], // Cloudpeak Junction
      ],
      width: 13,
      surface: "asphalt_yellow",
      leftEdge: "guardrail",
      rightEdge: "guardrail",
      chevrons: true,
    },

    // Road 3 — South Forest Highway Branch (exact shared height y=10.2 at [-125, 115]!)
    {
      id: "south-highway",
      points: [
        [-125, 10.2, 115],
        [35, 14.5, 145],
        [85, 15.0, 240],
        [40, 13.5, 380],
        [-20, 12.0, 500],
      ],
      width: 13,
      surface: "asphalt_yellow",
      leftEdge: "guardrail",
      rightEdge: "guardrail",
      chevrons: true,
    },

    // Road 4 — Cloudpeak Mountain Pass Hairpin Switchbacks
    {
      id: "cloudpeak-pass",
      points: [
        [-100, 24, -185],
        [-210, 38, -155],
        [-235, 46, -195],
        [-140, 58, -245],
        [-120, 68, -285],
        [-260, 80, -285],
        [-285, 88, -325],
        [-190, 96, -355],
        [-195, 104, -395],
        [-310, 112, -395],
        [-256, 116, -400],
      ],
      width: 11,
      surface: "alpine_tarmac",
      leftEdge: "guardrail",
      rightEdge: "stone_wall",
      chevrons: true,
    },

    // Road 5 — Sakura Scenic Coastal Highway
    {
      id: "coastal-road",
      points: [
        [355, 15, -500],
        [365, 14, -380],
        [425, 11, -270],
        [465, 2.5, -210], // Boat Yard
        [465, 3.6, -95],  // Wisteria Bridge & Launch Dock
        [450, 9.5, -14],  // Exact T-Junction: foot of Umihama Slope!
        [445, 10.5, 20],
        [510, 14.0, 140],
        [545, 18.0, 220],
        [522, 17.0, 250], // Exact junction with picnic-trail!
        [465, 15.0, 330],
        [355, 12.5, 430],
        [335, 12.0, 500],
      ],
      width: 13,
      surface: "asphalt_yellow",
      leftEdge: "guardrail",
      rightEdge: "guardrail",
      chevrons: true,
    },

    // Road 6 — Umihama Coastal Slope Town (STAR Showcase Downhill Seaside Street!)
    // Drops monotonically from high ridge crest (y=35) straight down to ocean coastal-road (y=9.5)!
    {
      id: "umihama-slope",
      points: [
        [270, 35.0, -14],
        [320, 31.5, -12],
        [368, 26.5, -16],
        [412, 19.0, -15],
        [450, 9.5, -14], // Exact T-junction into coastal-road looking straight east at the ocean!
      ],
      width: 9.6,
      surface: "asphalt_yellow",
      leftEdge: "none",
      rightEdge: "none",
      chevrons: false,
    },

    // Road 7 — Umihama Ridge Drive (sweeps from Forest Picnic Spot past the SE Wind Turbine up to Umihama Slope!)
    {
      id: "umihama-ridge-drive",
      points: [
        [184, 15.0, 90],  // Exact junction at Forest Picnic Spot / picnic-trail
        [222, 27.0, 118], // Scenic bend framing SE Wind Turbine (250, 125)
        [258, 33.5, 62],  // High ridge climb
        [270, 35.0, -14], // Exact junction into top crest of Umihama Slope!
      ],
      width: 10.0,
      surface: "asphalt_yellow",
      leftEdge: "none",
      rightEdge: "none",
      chevrons: true,
    },

    // Road 8 — Paved North Connector & Dirt Forest Trails
    {
      id: "picnic-trail",
      points: [[-125, 10.2, 115], [-55, 14, 100], [80, 16, 135], [184, 15, 90], [320, 15, 250], [522, 17, 250]],
      width: 7.5,
      surface: "gravel",
      leftEdge: "none",
      rightEdge: "none",
      chevrons: false,
    },
    {
      id: "north-connector",
      points: [[35, 21, -100], [155, 23, -85], [220, 29, -45], [270, 35.0, -14]],
      width: 10.0,
      surface: "asphalt_yellow",
      leftEdge: "none",
      rightEdge: "none",
      chevrons: false,
    },
    {
      id: "waterfall-trail",
      points: [[155, 23, -85], [115, 18, -120], [85, 12, -270], [135, 5, -345]],
      width: 7.5,
      surface: "gravel",
      leftEdge: "none",
      rightEdge: "none",
      chevrons: false,
    },
    {
      id: "west-mountain-trail",
      points: [rotTown(-130, -10, 5.0), [-455, 4.5, 45], [-580, 16, -140], [-530, 28, -230]],
      width: 7.5,
      surface: "gravel",
      leftEdge: "none",
      rightEdge: "none",
      chevrons: false,
    },
  ];

  // All 9 Exact Landmarks / POIs
  const pois: MapPOI[] = [
    { id: "coffee", name: "Roast & Pine Café", tagline: "Fairy-lit outdoor patio with hot oat lattes for the drive.", kind: "coffee", x: -360, z: 220, rotY: theta, zone: "Pinehaven Town" },
    { id: "grocery", name: "Valley Mart", tagline: "Stock up on fresh chicken, spices & late-night snacks.", kind: "grocery", x: -232, z: 260, rotY: theta + Math.PI, zone: "Pinehaven Town" },
    { id: "gas", name: "Gas & Rest Stop", tagline: "Canopy fuel & snacks before hitting the forest highway.", kind: "gas", x: -136, z: 360, rotY: theta, zone: "Pinehaven Town" },
    { id: "picnic", name: "Forest Picnic Spot", tagline: "Wooden picnic tables & lanterns inside Emerald Pine Forest.", kind: "picnic", x: 184, z: 90, rotY: 0.4, zone: "Emerald Pine Forest" },
    { id: "overlook", name: "Cloudpeak Sunset Overlook", tagline: "Summit viewing deck & campfire above the whole valley.", kind: "overlook", x: -256, z: -400, rotY: 0.7, zone: "Cloudpeak Mountain Pass" },
    { id: "waterfall", name: "Hidden Waterfall", tagline: "Viewing clearing beside the plunging turquoise waterfall pool.", kind: "waterfall", x: 176, z: -330, rotY: 0, zone: "Wisteria River" },
    { id: "umihama", name: "Umihama Slope", tagline: "Signature coastal hillside street lined with Japanese homes looking straight out to the sea.", kind: "overlook", x: 270, z: -14, rotY: Math.PI / 2, zone: "Umihama Coast" },
    { id: "boatYard", name: "Tourist Boat Yard", tagline: "Plan your route & build your custom houseboat chalet.", kind: "boatYard", x: 505, z: -215, rotY: -Math.PI / 2, zone: "Sakura Coast & Harbor" },
    { id: "riverDock", name: "River Launch Dock", tagline: "Wooden harbor pier extending into the turquoise bay.", kind: "riverDock", x: 515, z: -95, rotY: -Math.PI / 2, zone: "Sakura Coast & Harbor" },
  ];

  // Fill remaining tilted town blocks with ~36 charming stylized town cottages & shops!
  const buildings: TownBuilding[] = [];
  const wallPalette = ["#e8d5c0", "#d4a38d", "#ebe0d0", "#cbb39d", "#dfd2c0", "#c79e89", "#d9c6b4"];
  const roofPalette = ["#b8533d", "#3a4d61", "#4a3228", "#2d3b4e", "#5b3a3a", "#3f4e45"];
  const blockCenters: [number, number][] = [
    [-90, -50], [-5, -50], [85, -50],
    [-90, 32], [-5, 32], [85, 32],
    [-90, 118], [-5, 118], [85, 118],
  ];
  let bIdx = 0;
  for (const [bx, bz] of blockCenters) {
    for (const [ox, oz] of [[-18, -14], [18, -14], [-18, 14], [18, 14]] as const) {
      const [wx, , wz] = rotTown(bx + ox, bz + oz);
      if (Math.hypot(wx + 300, wz - 265) < 26) continue; // Keep central plaza open
      if (Math.hypot(wx + 360, wz - 220) < 26) continue; // Keep Café clear
      if (Math.hypot(wx + 232, wz - 260) < 26) continue; // Keep Valley Mart clear
      if (Math.hypot(wx + 136, wz - 360) < 24) continue; // Keep Gas Stop clear
      if (Math.hypot(wx + 416, wz - 100) < 24) continue; // Keep Jeep Spawn clear
      buildings.push({
        x: wx,
        z: wz,
        w: 11 + (bIdx % 3) * 1.4,
        h: 6.2 + (bIdx % 4) * 1.1,
        d: 9.4 + (bIdx % 2) * 1.2,
        rotY: theta + (bIdx % 2 === 0 ? 0 : Math.PI),
        wallColor: wallPalette[bIdx % wallPalette.length],
        roofColor: roofPalette[bIdx % roofPalette.length],
        style: bIdx % 3 === 0 ? "shop" : "house",
      });
      bIdx++;
    }
  }

  const zones: MapZoneLabel[] = [
    { name: "PINEHAVEN TOWN", x: -340, z: 360 },
    { name: "EMERALD PINE FOREST", x: 140, z: -20 },
    { name: "CLOUDPEAK MOUNTAIN PASS", x: -410, z: -240 },
    { name: "SAKURA COAST & HARBOR", x: 640, z: 120 },
    { name: "WISTERIA RIVER", x: 300, z: -185 },
  ];

  const sidewalks: SidewalkRect[] = [];
  const streetlamps: Array<{ x: number; z: number }> = [
    rotTown(-100, -10), rotTown(0, -10), rotTown(100, -10),
    rotTown(-100, 75), rotTown(0, 75), rotTown(100, 75),
    [-350, 210], [-222, 250], [184, 82], [-248, -392], [-264, -392],
    [495, -205], [495, -225], [505, -86], [505, -104],
  ].map(([x, z]) => ({ x, z }));

  const base: ForestMapData = {
    terrain: { size: sizeX, segments: segmentsX, sizeX, sizeZ, segmentsX, segmentsZ, heights },
    roads,
    props: { trees: [], sakuraTrees: [], saplings: [], rocks: [], bushes: [] },
    landmarks: {
      spawn: { x: -416, z: 100, rotY: -Math.PI / 2 },
      boatYard: { x: 505, z: -215, rotY: -Math.PI / 2 },
      riverDock: { x: 515, z: -95, rotY: -Math.PI / 2 },
      overlooks: [{ x: -256, z: -400, rotY: 0.7, name: "Cloudpeak Overlook" }],
    },
    pois,
    zones,
    buildings,
    streetlamps,
    sidewalks,
  };

  // Carve roads cleanly underneath EVERY spline with smooth embankments
  base.terrain.heights = carveRoadsIntoTerrain(base);

  // Smoothly flatten every multi-road junction pad so green terrain wedges NEVER poke
  // between diverging splines on slopes!
  const junctionFlats: ReadonlyArray<[number, number, number, number]> = [
    [-125, 115, 18, 10.12],  // main-highway / south-highway / picnic-trail
    [184, 90, 16, 14.92],    // picnic-trail / umihama-ridge-drive
    [270, -14, 17, 34.92],   // umihama-slope / ridge-drive / north-connector
    [450, -14, 16, 9.42],    // umihama-slope / coastal-road oceanfront T-junction
    [522, 250, 15, 16.92],   // picnic-trail / coastal-road
    [35, -100, 16, 20.92],   // main-highway / north-connector
    [155, -85, 14, 22.92],   // north-connector / waterfall-trail
    [-100, -185, 18, 23.92], // main-highway / cloudpeak-pass
  ];
  for (const [jx, jz, jr, jy] of junctionFlats) {
    base.terrain.heights = applyTerrainBrush(base, jx, jz, jr, 0.92, "flatten", jy);
  }

  base.terrain.heights = applyTerrainBrush(base, -256, -400, 42, 1.0, "flatten", 116.0);
  base.terrain.heights = applyTerrainBrush(base, 184, 90, 24, 1.0, "flatten", 15.0);
  base.terrain.heights = applyTerrainBrush(base, 505, -215, 28, 1.0, "flatten", 2.0);
  base.terrain.heights = applyTerrainBrush(base, 515, -95, 22, 1.0, "flatten", 1.8);

  // RE-CARVE continuous Wisteria River, Waterfall Pool & Town Stream beds AFTER road carving
  // so green road embankments NEVER bury the rivers into floating disconnected blue islands!
  // Road ribbons/bridges cleanly span overhead above the water.
  for (let iz = 0; iz <= segmentsZ; iz++) {
    const wz = -halfZ + iz * stepZ;
    for (let ix = 0; ix <= segmentsX; ix++) {
      const wx = -halfX + ix * stepX;
      const idx = iz * stride + ix;
      let h = base.terrain.heights[idx];

      const rDist = minDistToPolyline(wx, wz, wisteriaSamples);
      if (rDist < 28) {
        const s = Math.max(0, Math.min(1, (rDist - 15) / 13));
        const k = s * s * (3 - 2 * s);
        h = Math.min(h, -2.2 * (1 - k) + h * k);
      }
      const poolD = Math.hypot(wx - 176, wz + 330);
      if (poolD < 48) {
        const s = Math.max(0, Math.min(1, (poolD - 30) / 18));
        const k = s * s * (3 - 2 * s);
        h = Math.min(h, -2.4 * (1 - k) + h * k);
      }
      const sDist = minDistToPolyline(wx, wz, streamSamples);
      if (sDist < 19.5) {
        const s = Math.max(0, Math.min(1, (sDist - 9.5) / 10.0));
        const k = s * s * (3 - 2 * s);
        h = Math.min(h, -1.1 * (1 - k) + h * k);
      }
      base.terrain.heights[idx] = round2(h);
    }
  }

  // Crisp seawall drop directly east of coastal-road along Umihama oceanfront (Z = -60..+160)
  // so ZERO stray green lawn ever blocks the ocean behind the seaside promenade & railing!
  const coastalDef = roads.find((r) => r.id === "coastal-road")!;
  const coastalLutPts = sampleRoadSpline(coastalDef, 4);
  for (let iz = 0; iz <= segmentsZ; iz++) {
    const wz = -halfZ + iz * stepZ;
    if (wz < -60 || wz > 170) continue;
    let roadX = 460;
    let bestDz = Infinity;
    for (let k = 0; k < coastalLutPts.length; k++) {
      const dz = Math.abs(coastalLutPts[k].z - wz);
      if (dz < bestDz) {
        bestDz = dz;
        roadX = coastalLutPts[k].x;
      }
    }
    const seaEdgeX = roadX + coastalDef.width * 0.5 + 1.2;
    for (let ix = 0; ix <= segmentsX; ix++) {
      const wx = -halfX + ix * stepX;
      if (wx <= seaEdgeX) continue;
      const distOut = wx - seaEdgeX;
      const drop = Math.min(1, distOut / 14);
      const idx = iz * stride + ix;
      base.terrain.heights[idx] = round2(
        base.terrain.heights[idx] * (1 - drop) + -5.5 * drop
      );
    }
  }

  // Strict clearance helper: NO trees on roads, in water, ocean, town buildings or landmarks
  const isBlocked = (x: number, z: number, pad = 4.5): boolean => {
    if (x > getCoastX(z) - 6) return true;
    if (minDistToPolyline(x, z, wisteriaSamples) < 19) return true;
    if (minDistToPolyline(x, z, streamSamples) < 12) return true;
    if (Math.hypot(x - 176, z + 330) < 36) return true; // Waterfall pool
    if (Math.hypot(x + 256, z + 400) < 28) return true; // Overlook
    if (Math.hypot(x - 184, z - 90) < 16) return true;  // Picnic
    if (x >= 260 && x <= 452 && z >= -46 && z <= 10) return true; // Keep Umihama Slope houses & view clear!
    if (Math.hypot(x - 250, z - 125) < 14) return true; // SE Wind Turbine clear
    if (Math.hypot(x - 505, z + 215) < 24) return true; // Boat Yard
    if (Math.hypot(x - 515, z + 95) < 20) return true;  // Dock
    if (Math.hypot(x + 416, z - 100) < 18) return true; // Spawn
    for (const b of buildings) {
      if (Math.hypot(x - b.x, z - b.z) < 11.5) return true;
    }
    if (Math.hypot(x + 360, z - 220) < 18 || Math.hypot(x + 232, z - 260) < 18 || Math.hypot(x + 136, z - 360) < 18) return true;
    return isPointNearAnyRoad(x, z, roads, pad);
  };

  const pines: PropEntry[] = [];
  const sakuras: PropEntry[] = [];
  const saplings: PropEntry[] = [];
  const rocks: PropEntry[] = [];
  const bushes: PropEntry[] = [];

  // 1. DENSE Sakura ribbons lining BOTH sides of Sakura Scenic Coastal Highway continuously!
  const coastal = roads.find((r) => r.id === "coastal-road")!;
  const coastalPts = sampleRoadSpline(coastal, 11);
  for (let i = 0; i < coastalPts.length; i++) {
    const p = coastalPts[i];
    for (const side of [-1, 1] as const) {
      const r1 = hash2(i * 19 + side, 7);
      const sx = p.x + p.nx * side * (coastal.width / 2 + 6.5 + r1 * 8);
      const sz = p.z + p.nz * side * (coastal.width / 2 + 6.5 + r1 * 8);
      if (!isBlocked(sx, sz, 3.8)) {
        sakuras.push({ x: round2(sx), z: round2(sz), scale: round2(0.85 + r1 * 0.4), rotY: round2(r1 * 6.28) });
      }
      const sx2 = p.x + p.nx * side * (coastal.width / 2 + 16 + r1 * 12);
      const sz2 = p.z + p.nz * side * (coastal.width / 2 + 16 + r1 * 12);
      if (i % 2 === 0 && !isBlocked(sx2, sz2, 4.0)) {
        sakuras.push({ x: round2(sx2), z: round2(sz2), scale: round2(0.9 + r1 * 0.45), rotY: round2((1 - r1) * 6.28) });
      }
    }
  }

  // Sakura avenues inside Pinehaven Town + around Café & Cloudpeak Overlook
  const townSakuraCoords: [number, number][] = [
    [-374, 212], [-344, 212], [-246, 250], [-216, 250], [-300, 276], [-288, 255],
    [-405, 195], [-330, 175], [-265, 345], [-355, 335], [-210, 320],
    [-278, -392], [-234, -392], [-256, -420], [492, -200], [492, -230],
  ];
  for (let i = 0; i < townSakuraCoords.length; i++) {
    const [x, z] = townSakuraCoords[i];
    sakuras.push({ x, z, scale: round2(0.9 + (i % 4) * 0.08), rotY: round2((i * 1.4) % 6.28) });
  }

  // 2. Dense 1,100+ real Pine forest across Emerald Pine Forest, Waterfall valley & mountain foothills
  for (let i = 0; i < 1550; i++) {
    const rx = hash2(i * 17 + 3, 29);
    const rz = hash2(i * 23 + 11, 53);
    const wx = -740 + rx * 1280;
    const wz = -475 + rz * 950;
    if (pines.length >= 1120) break;
    if (wx > -500 && wx < -140 && wz > 130 && wz < 420) continue; // Keep town streets clean
    if (wx > 430 && wz > -260 && wz < 320) continue; // Keep coastal strip Sakura-dominant
    if (isBlocked(wx, wz, 5.2)) continue;
    // Skip super high sheer western peaks above y = 112
    const gx = Math.floor(((wx + halfX) / sizeX) * segmentsX);
    const gz = Math.floor(((wz + halfZ) / sizeZ) * segmentsZ);
    const hSample = heights[gz * stride + gx] ?? 0;
    if (hSample > 112) continue;
    pines.push({ x: round2(wx), z: round2(wz), scale: round2(0.8 + hash2(i, 91) * 0.72), rotY: round2(rx * 6.28) });
  }

  // Fill Sakura coastal foothills & town perimeter to reach ~380+ real Sakura trees
  for (let i = 0; i < 520; i++) {
    if (sakuras.length >= 385) break;
    const rx = hash2(i * 31 + 5, 71);
    const rz = hash2(i * 13 + 19, 89);
    const wx = rx < 0.7 ? 320 + rx * 360 : -520 + (rx - 0.7) * 1200;
    const wz = rx < 0.7 ? -460 + rz * 920 : 120 + rz * 350;
    if (isBlocked(wx, wz, 4.8)) continue;
    sakuras.push({ x: round2(wx), z: round2(wz), scale: round2(0.82 + hash2(i, 47) * 0.48), rotY: round2(rz * 6.28) });
  }

  // 3. 460+ Eye-Level understory saplings + boulders + bushes tightly hugging road edges!
  for (let rIdx = 7; rIdx < roads.length; rIdx++) {
    const road = roads[rIdx];
    const pts = sampleRoadSpline(road, 10);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      for (const side of [-1, 1] as const) {
        const r1 = hash2(rIdx * 41 + i * 7 + side, 11);
        const r2 = hash2(rIdx * 23 + i * 13 + side, 37);
        const sx = p.x + p.nx * side * (road.width / 2 + 2.8 + r1 * 7.2);
        const sz = p.z + p.nz * side * (road.width / 2 + 2.8 + r1 * 7.2);
        if (saplings.length < 480 && !isBlocked(sx, sz, 2.0)) {
          saplings.push({ x: round2(sx), z: round2(sz), scale: round2(0.36 + r2 * 0.28), rotY: round2(r1 * 6.28) });
        }
        if (i % 2 === 0 && !isBlocked(sx, sz, 2.0)) {
          bushes.push({ x: round2(sx), z: round2(sz), scale: round2(0.75 + r1 * 0.7), rotY: round2(r2 * 6.28) });
        }
        if (i % 4 === 0 && r2 > 0.4 && !isBlocked(sx + p.nx * side * 4, sz + p.nz * side * 4, 3.2)) {
          rocks.push({
            x: round2(sx + p.nx * side * 4),
            z: round2(sz + p.nz * side * 4),
            scale: round2(1.1 + r1 * 2.2),
            rotY: round2(r2 * 6.28),
          });
        }
      }
    }
  }

  base.props = { trees: pines, sakuraTrees: sakuras, saplings, rocks, bushes };
  return base;
}
