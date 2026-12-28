import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  ASPHALT_NORMAL_SCALE,
  GRAVEL_NORMAL_SCALE,
  useAsphaltPBR,
  useGravelPBR,
} from "../hooks/usePBRTextures";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { getTerrainHeight, sampleRoadSpline } from "./terrainUtils";
import type { ForestMapData, RoadDef, RoadSurface } from "./terrainUtils";

function createAsphaltTexture(kind: "asphalt_yellow" | "alpine_tarmac"): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    // Base tarmac color
    ctx.fillStyle = kind === "asphalt_yellow" ? "#262a30" : "#565d66";
    ctx.fillRect(0, 0, w, h);

    // Subtle aggregate asphalt speckle noise
    for (let i = 0; i < 4200; i++) {
      const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      const ry = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
      const shade = kind === "asphalt_yellow" ? 28 + (i % 34) : 72 + (i % 36);
      ctx.fillStyle = `rgba(${shade},${shade},${shade + 4},0.35)`;
      ctx.fillRect(rx * w, ry * h, 2, 2);
    }

    if (kind === "asphalt_yellow") {
      // Solid crisp white shoulder lines
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(10, 0, 7, h);
      ctx.fillRect(w - 17, 0, 7, h);
      // Crisp double-yellow center divider lines
      ctx.fillStyle = "#facc15";
      ctx.fillRect(w / 2 - 7, 0, 4.5, h);
      ctx.fillRect(w / 2 + 2.5, 0, 4.5, h);
    } else {
      // Weathered dashed white edge lines on alpine tarmac
      ctx.fillStyle = "#e2e8f0";
      for (let y = 0; y < h; y += 96) {
        ctx.fillRect(12, y, 6, 56);
        ctx.fillRect(w - 18, y, 6, 56);
      }
      ctx.fillStyle = "rgba(241, 245, 249, 0.72)";
      for (let y = 16; y < h; y += 128) {
        ctx.fillRect(w / 2 - 3, y, 6, 52);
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

function buildRoadRibbon(road: RoadDef, mapData: ForestMapData): THREE.BufferGeometry {
  const pts = sampleRoadSpline(road, 3.0);
  const n = pts.length;
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];
  const half = road.width / 2;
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
    // Match getSurfaceHeight exactly: use centerline terrain (never cliff-edge walls that cause wavy humps!)
    const y = Math.max(p.y, getTerrainHeight(p.x, p.z, mapData)) + 0.16;
    positions[vIdx] = lx;
    positions[vIdx + 1] = y;
    positions[vIdx + 2] = lz;
    positions[vIdx + 3] = rx;
    positions[vIdx + 4] = y;
    positions[vIdx + 5] = rz;

    const uIdx = i * 4;
    const v = dist / 14;
    uvs[uIdx] = 0;
    uvs[uIdx + 1] = v;
    uvs[uIdx + 2] = 1;
    uvs[uIdx + 3] = v;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Right-handed +Y upward normals!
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

interface EdgeSegment {
  x: number;
  y: number;
  z: number;
  rotY: number;
  len: number;
}

function RoadMesh({
  road,
  asphaltMap,
  tarmacMap,
}: {
  road: RoadDef;
  asphaltMap: THREE.CanvasTexture;
  tarmacMap: THREE.CanvasTexture;
}) {
  const asphaltPBR = useAsphaltPBR(1, 1);
  const gravelPBR = useGravelPBR(1, 1);
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);

  const geo = useMemo(
    () => buildRoadRibbon(road, mapData),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [road, terrainVersion]
  );
  useEffect(() => () => geo.dispose(), [geo]);

  // Wet-rain roughness floor strictly >= 0.26 on asphalt (no blinding white glare!)
  useFrame((_, delta) => {
    const m = matRef.current;
    if (!m) return;
    const raining = useBoatStore.getState().isRaining;
    const alpha = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    const dryR = road.surface === "gravel" ? 0.94 : 0.82;
    const wetR = road.surface === "gravel" ? 0.46 : 0.28;
    const targetR = raining ? wetR : dryR;
    const targetEnv = raining ? 1.25 : 0.72;
    m.roughness += (targetR - m.roughness) * alpha;
    m.envMapIntensity += (targetEnv - m.envMapIntensity) * alpha;
  });

  const surface: RoadSurface = road.surface;
  const isGravel = surface === "gravel";
  const map =
    surface === "asphalt_yellow"
      ? asphaltMap
      : surface === "alpine_tarmac"
        ? tarmacMap
        : gravelPBR.map;

  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial
        ref={matRef}
        color={isGravel ? "#d8c4a6" : "#ffffff"}
        map={map}
        normalMap={isGravel ? gravelPBR.normalMap : asphaltPBR.normalMap}
        normalScale={isGravel ? GRAVEL_NORMAL_SCALE : ASPHALT_NORMAL_SCALE}
        roughnessMap={isGravel ? gravelPBR.roughnessMap : asphaltPBR.roughnessMap}
        roughness={isGravel ? 0.94 : 0.82}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  );
}

/**
 * Generates smooth spline road ribbons + single-InstancedMesh guardrails,
 * weathered stone retaining walls, and sharp-bend yellow/black curve chevron signs!
 */
export default function RoadSystem({ roads }: { roads: RoadDef[] }) {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const asphaltPadPBR = useAsphaltPBR(2, 2);
  const asphaltMap = useMemo(() => createAsphaltTexture("asphalt_yellow"), []);
  const tarmacMap = useMemo(() => createAsphaltTexture("alpine_tarmac"), []);
  const chevronMap = useMemo(() => createChevronSignTexture(), []);

  useEffect(() => {
    return () => {
      asphaltMap.dispose();
      tarmacMap.dispose();
      chevronMap.dispose();
    };
  }, [asphaltMap, tarmacMap, chevronMap]);

  const { guardrails, stoneWalls, chevrons, junctions } = useMemo(() => {
    const gr: EdgeSegment[] = [];
    const sw: EdgeSegment[] = [];
    const ch: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    const junc: Array<{ x: number; y: number; z: number; r: number }> = [];

    // Pre-sample all roads once for fast cross-road collision checks & junction detection
    const allSampled = roads.map((road) => ({
      road,
      pts: sampleRoadSpline(road, 4.5),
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

    // Detect road intersections so we place clean circular paved junction pads (no harsh centerline clipping!)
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
      const off = road.width / 2 + 0.55;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const midX = (a.x + b.x) / 2;
        const midZ = (a.z + b.z) / 2;
        const midY = Math.max((a.y + b.y) / 2, getTerrainHeight(midX, midZ, mapData));
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz) + 0.12;
        const rotY = Math.atan2(dx, dz);

        const lx = midX - a.nx * off;
        const lz = midZ - a.nz * off;
        if (!hitsAnyOtherRoad(lx, lz, rIdx)) {
          if (road.leftEdge === "guardrail") {
            gr.push({ x: lx, y: midY + 0.62, z: lz, rotY, len: segLen });
          } else if (road.leftEdge === "stone_wall") {
            sw.push({
              x: midX - a.nx * (off + 0.15),
              y: midY + 0.58,
              z: midZ - a.nz * (off + 0.15),
              rotY,
              len: segLen,
            });
          }
        }

        const rx = midX + a.nx * off;
        const rz = midZ + a.nz * off;
        if (!hitsAnyOtherRoad(rx, rz, rIdx)) {
          if (road.rightEdge === "guardrail") {
            gr.push({ x: rx, y: midY + 0.62, z: rz, rotY, len: segLen });
          } else if (road.rightEdge === "stone_wall") {
            sw.push({
              x: midX + a.nx * (off + 0.15),
              y: midY + 0.58,
              z: midZ + a.nz * (off + 0.15),
              rotY,
              len: segLen,
            });
          }
        }

        // Auto yellow/black roadside curve chevron posts on outer edge of sharp bends (strictly off other roads)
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

    return { guardrails: gr, stoneWalls: sw, chevrons: ch, junctions: junc };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roads, terrainVersion]);

  const grRef = useRef<THREE.InstancedMesh>(null);
  const swRef = useRef<THREE.InstancedMesh>(null);
  const chRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    if (grRef.current) {
      guardrails.forEach((s, i) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(1, 1, s.len);
        dummy.updateMatrix();
        grRef.current!.setMatrixAt(i, dummy.matrix);
      });
      grRef.current.instanceMatrix.needsUpdate = true;
    }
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
  }, [guardrails, stoneWalls, chevrons]);

  return (
    <group>
      {roads.map((road) => (
        <RoadMesh
          key={road.id}
          road={road}
          asphaltMap={asphaltMap}
          tarmacMap={tarmacMap}
        />
      ))}

      {/* Clean circular paved intersection pads so centerlines never harshly clip */}
      {junctions.map((jc, i) => (
        <mesh
          key={`junc-${i}`}
          position={[jc.x, jc.y, jc.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
        >
          <circleGeometry args={[jc.r, 20]} />
          <meshStandardMaterial
            color="#9fa6b2"
            map={asphaltPadPBR.map}
            normalMap={asphaltPadPBR.normalMap}
            normalScale={ASPHALT_NORMAL_SCALE}
            roughnessMap={asphaltPadPBR.roughnessMap}
            roughness={0.82}
            polygonOffset
            polygonOffsetFactor={-3}
            polygonOffsetUnits={-3}
          />
        </mesh>
      ))}

      {guardrails.length > 0 && (
        <instancedMesh ref={grRef} args={[undefined, undefined, guardrails.length]} castShadow receiveShadow>
          <boxGeometry args={[0.2, 0.34, 1]} />
          <meshStandardMaterial color="#e8eef5" roughness={0.48} metalness={0.22} />
        </instancedMesh>
      )}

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
