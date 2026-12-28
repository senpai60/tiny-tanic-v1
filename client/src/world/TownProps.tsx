import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Text } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  PAVING_NORMAL_SCALE,
  usePavingPBR,
  useWoodPBR,
  WOOD_NORMAL_SCALE,
} from "../hooks/usePBRTextures";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import { TOWN_STREAM_POINTS, WISTERIA_RIVER_POINTS } from "./generateOpenWorldMap";
import { getTerrainHeight } from "./terrainUtils";

function buildWaterRibbon(
  points: [number, number][],
  y: number,
  width: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, y, z))
  );
  const samples = curve.getPoints(80);
  const n = samples.length;
  const pos = new Float32Array(n * 2 * 3);
  const idx: number[] = [];
  const half = width / 2;

  for (let i = 0; i < n; i++) {
    const p = samples[i];
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    pos[i * 6] = p.x - nx * half;
    pos[i * 6 + 1] = y;
    pos[i * 6 + 2] = p.z - nz * half;
    pos[i * 6 + 3] = p.x + nx * half;
    pos[i * 6 + 4] = y;
    pos[i * 6 + 5] = p.z + nz * half;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ParkingBay({ x, y, z, color }: { x: number; y: number; z: number; color: string }) {
  return (
    <group position={[x, y + 0.19, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[8.5, 5.2]} />
        <meshStandardMaterial color="#1f2937" roughness={0.86} polygonOffset polygonOffsetFactor={-1} />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.1, 2.45, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.82} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Exact 1:1 Pinehaven Valley 1600x1000 Architecture & Water Bodies:
 *   - 38° tilted 4x3 Pinehaven Town buildings (~36 cozy cottages/shops) + mini-plaza circle
 *   - Wisteria River (y=0.4) + Hidden Waterfall cliff curtain (+176, -330) + Wisteria overhangs
 *   - Pinehaven Town Stream (y=1.6)
 *   - 3 Bridges: Main Town Wooden Bridge, North Trail Bridge, Coastal Harbor Stone Bridge
 *   - Harbor stone breakwater jetty + all exact blueprint POIs
 */
export default function TownProps() {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const tripPrep = useBoatStore((s) => s.tripPrep);
  const woodPBR = useWoodPBR(2, 1);
  const pavingPBR = usePavingPBR(4, 4);

  const poleRef = useRef<THREE.InstancedMesh>(null);
  const globeRef = useRef<THREE.InstancedMesh>(null);
  const fairyRef = useRef<THREE.InstancedMesh>(null);
  const wisteriaRef = useRef<THREE.InstancedMesh>(null);
  const fireRef = useRef<THREE.Mesh>(null);

  const buildings = useMemo(() => mapData.buildings ?? [], [mapData.buildings]);
  const lamps = useMemo(() => mapData.streetlamps ?? [], [mapData.streetlamps]);
  const pois = useMemo(() => mapData.pois ?? [], [mapData.pois]);

  const coffeePOI = pois.find((p) => p.kind === "coffee");
  const groceryPOI = pois.find((p) => p.kind === "grocery");
  const gasPOI = pois.find((p) => p.kind === "gas");
  const picnicPOI = pois.find((p) => p.kind === "picnic");
  const overlookPOI = pois.find((p) => p.kind === "overlook");

  const poleGeo = useMemo(() => new THREE.CylinderGeometry(0.11, 0.14, 5.2, 6), []);
  const globeGeo = useMemo(() => new THREE.SphereGeometry(0.28, 8, 8), []);
  const fairyGeo = useMemo(() => new THREE.SphereGeometry(0.13, 6, 6), []);
  const wisteriaRiverGeo = useMemo(() => buildWaterRibbon(WISTERIA_RIVER_POINTS, 0.4, 34), []);
  const townStreamGeo = useMemo(() => buildWaterRibbon(TOWN_STREAM_POINTS, 1.6, 18), []);

  useEffect(() => {
    return () => {
      poleGeo.dispose();
      globeGeo.dispose();
      fairyGeo.dispose();
      wisteriaRiverGeo.dispose();
      townStreamGeo.dispose();
    };
  }, [poleGeo, globeGeo, fairyGeo, wisteriaRiverGeo, townStreamGeo]);

  // Overhead fairy-light strings around Café & central mini-plaza
  const fairyPositions = useMemo(() => {
    const out: Array<[number, number, number]> = [];
    for (let s = 0; s < 5; s++) {
      const cx = -360 + s * 14;
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const z = 208 + t * 22;
        const sag = Math.sin(t * Math.PI) * 1.2;
        out.push([cx, getTerrainHeight(cx, z, mapData) + 5.3 - sag, z]);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainVersion]);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    if (poleRef.current && globeRef.current) {
      lamps.forEach((l, i) => {
        const y = getTerrainHeight(l.x, l.z, mapData);
        dummy.position.set(l.x, y + 2.6, l.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(l.x, y + 5.3, l.z);
        dummy.updateMatrix();
        globeRef.current!.setMatrixAt(i, dummy.matrix);
      });
      poleRef.current.instanceMatrix.needsUpdate = true;
      globeRef.current.instanceMatrix.needsUpdate = true;
    }

    if (fairyRef.current) {
      fairyPositions.forEach(([x, y, z], i) => {
        dummy.position.set(x, y, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        fairyRef.current!.setMatrixAt(i, dummy.matrix);
      });
      fairyRef.current.instanceMatrix.needsUpdate = true;
    }

    // Lush hanging purple Wisteria clusters along both banks of Wisteria River
    if (wisteriaRef.current) {
      const col = new THREE.Color();
      const palette = ["#c084fc", "#a855f7", "#e879f9", "#d8b4fe"];
      for (let i = 0; i < 84; i++) {
        const seg = i % (WISTERIA_RIVER_POINTS.length - 1);
        const t = (i * 0.618) % 1;
        const side = i % 2 === 0 ? -1 : 1;
        const [ax, az] = WISTERIA_RIVER_POINTS[seg];
        const [bx, bz] = WISTERIA_RIVER_POINTS[seg + 1];
        const x = ax + (bx - ax) * t + side * (17 + (i % 4) * 3.5);
        const z = az + (bz - az) * t + side * (10 + (i % 3) * 3.2);
        const y = getTerrainHeight(x, z, mapData) + 3.4 + (i % 4) * 1.1;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, i * 0.85, 0);
        dummy.scale.set(1.3, 2.2 + (i % 3) * 0.8, 1.3);
        dummy.updateMatrix();
        wisteriaRef.current.setMatrixAt(i, dummy.matrix);
        col.set(palette[i % palette.length]);
        wisteriaRef.current.setColorAt(i, col);
      }
      wisteriaRef.current.instanceMatrix.needsUpdate = true;
      if (wisteriaRef.current.instanceColor) wisteriaRef.current.instanceColor.needsUpdate = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lamps, fairyPositions, terrainVersion]);

  useFrame((state) => {
    const m = fireRef.current;
    if (!m) return;
    const t = state.clock.elapsedTime;
    const s = 0.92 + Math.sin(t * 7.5) * 0.1 + Math.sin(t * 13.2) * 0.06;
    m.scale.set(s, 0.9 + Math.cos(t * 9.0) * 0.18, s);
  });

  const coffeeY = coffeePOI ? getTerrainHeight(coffeePOI.x, coffeePOI.z, mapData) : 5;
  const groceryY = groceryPOI ? getTerrainHeight(groceryPOI.x, groceryPOI.z, mapData) : 5;
  const gasY = gasPOI ? getTerrainHeight(gasPOI.x, gasPOI.z, mapData) : 5;
  const picnicY = picnicPOI ? getTerrainHeight(picnicPOI.x, picnicPOI.z, mapData) : 15;
  const overlookY = overlookPOI ? getTerrainHeight(overlookPOI.x, overlookPOI.z, mapData) : 116;
  const plazaY = getTerrainHeight(-300, 265, mapData);

  return (
    <group>
      {/* Wisteria River turquoise water ribbon (y=0.4) & Town Stream (y=1.6) */}
      <mesh geometry={wisteriaRiverGeo} receiveShadow>
        <meshStandardMaterial color="#18c3c9" emissive="#0e7490" emissiveIntensity={0.28} roughness={0.14} metalness={0.25} />
      </mesh>
      <mesh geometry={townStreamGeo} receiveShadow>
        <meshStandardMaterial color="#27c4d8" emissive="#0284c7" emissiveIntensity={0.22} roughness={0.15} metalness={0.22} />
      </mesh>

      {/* Hidden Waterfall Pool + plunging curtain from y=44 cliff at (+176, -330) */}
      <group position={[176, 0, -330]}>
        <mesh position={[0, 0.44, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[46, 28]} />
          <meshStandardMaterial color="#22d3ee" emissive="#0891b2" emissiveIntensity={0.32} roughness={0.1} />
        </mesh>
        <mesh position={[0, 22, -26]} rotation={[0.16, 0, 0]}>
          <planeGeometry args={[24, 46]} />
          <meshBasicMaterial color="#e0f9ff" transparent opacity={0.82} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.6, -18]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[10, 22, 24]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.55} depthWrite={false} />
        </mesh>
      </group>

      {/* Bridge 1: Main Town Wooden Bridge at (-159.1, +168.8) — aligned 100% with main-highway tangent */}
      <group position={[-159.1, 5.4, 168.8]} rotation={[0, 2.5345, 0]}>
        <mesh position={[0, 0.04, 0]} receiveShadow>
          <boxGeometry args={[14.8, 0.38, 28]} />
          <meshStandardMaterial color="#9c6c46" map={woodPBR.map} normalMap={woodPBR.normalMap} normalScale={WOOD_NORMAL_SCALE} roughness={0.85} />
        </mesh>
        {([-7.3, 7.3] as const).map((bx) => (
          <mesh key={bx} position={[bx, 0.85, 0]} castShadow={!IS_MOBILE_GPU}>
            <boxGeometry args={[0.42, 1.15, 28.2]} />
            <meshStandardMaterial color="#5c3a21" roughness={0.88} />
          </mesh>
        ))}
      </group>

      {/* Bridge 2: North Trail Wooden Bridge at (-455, +45) — aligned 100% with west-mountain-trail tangent */}
      <group position={[-455.0, 4.36, 45.0]} rotation={[0, -2.5473, 0]}>
        <mesh position={[0, 0.04, 0]} receiveShadow>
          <boxGeometry args={[9.4, 0.36, 22]} />
          <meshStandardMaterial color="#91623d" roughness={0.86} />
        </mesh>
        {([-4.6, 4.6] as const).map((bx) => (
          <mesh key={bx} position={[bx, 0.78, 0]}>
            <boxGeometry args={[0.36, 1.05, 22.2]} />
            <meshStandardMaterial color="#4a3222" roughness={0.88} />
          </mesh>
        ))}
      </group>

      {/* Bridge 3: Coastal Harbor Stone Bridge at (+465.2, -97.2) — aligned 100% with coastal-road tangent */}
      <group position={[465.2, 3.38, -97.2]} rotation={[0, -0.088, 0]}>
        <mesh position={[0, 0.06, 0]} receiveShadow>
          <boxGeometry args={[15.4, 0.56, 42]} />
          <meshStandardMaterial
            color="#d8d4cc"
            map={pavingPBR.map}
            normalMap={pavingPBR.normalMap}
            normalScale={PAVING_NORMAL_SCALE}
            roughnessMap={pavingPBR.roughnessMap}
            roughness={0.82}
          />
        </mesh>
        {([-7.6, 7.6] as const).map((bx) => (
          <mesh key={bx} position={[bx, 0.92, 0]} castShadow={!IS_MOBILE_GPU}>
            <boxGeometry args={[0.48, 1.25, 42.2]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.68} />
          </mesh>
        ))}
      </group>

      {/* Curved stone breakwater jetty protecting Harbor Cove */}
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = -0.8 + i * 0.28;
        const jx = 550 + Math.cos(a) * 44;
        const jz = -175 + Math.sin(a) * 48;
        return (
          <mesh key={`jet-${i}`} position={[jx, 0.8, jz]} rotation={[0, -a, 0]} receiveShadow>
            <boxGeometry args={[7.5, 2.8, 16]} />
            <meshStandardMaterial color="#78716c" roughness={0.94} flatShading />
          </mesh>
        );
      })}

      {/* Pinehaven Central Mini-Plaza Circle at (-300, +265) */}
      <group position={[-300, plazaY, 265]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <cylinderGeometry args={[7.8, 8.2, 0.24, 24]} />
          <meshStandardMaterial
            color="#e5ded3"
            map={pavingPBR.map}
            normalMap={pavingPBR.normalMap}
            normalScale={PAVING_NORMAL_SCALE}
            roughnessMap={pavingPBR.roughnessMap}
            roughness={0.86}
          />
        </mesh>
        <mesh position={[0, 0.55, 0]} castShadow={!IS_MOBILE_GPU}>
          <cylinderGeometry args={[2.8, 3.0, 0.72, 16]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.88, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[2.45, 18]} />
          <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={0.45} roughness={0.1} />
        </mesh>
        <mesh position={[0, 1.9, 0]}>
          <sphereGeometry args={[0.42, 10, 10]} />
          <meshStandardMaterial color="#e0f2fe" emissive="#7dd3fc" emissiveIntensity={1.2} toneMapped={false} />
        </mesh>
      </group>

      {/* Tilted 4x3 Pinehaven Town buildings (~36 charming cottages & shops) */}
      {buildings.map((b, i) => {
        const y = getTerrainHeight(b.x, b.z, mapData);
        return (
          <group key={`bld-${i}`} position={[b.x, y, b.z]} rotation={[0, b.rotY, 0]}>
            <mesh position={[0, b.h / 2, 0]} castShadow={!IS_MOBILE_GPU} receiveShadow>
              <boxGeometry args={[b.w, b.h, b.d]} />
              <meshStandardMaterial color={b.wallColor} roughness={0.86} />
            </mesh>
            <mesh position={[0, 0.4, 0]}>
              <boxGeometry args={[b.w + 0.16, 0.8, b.d + 0.16]} />
              <meshStandardMaterial color="#4b5563" roughness={0.92} />
            </mesh>
            <mesh position={[0, b.h + 1.4, 0]} rotation={[0, Math.PI / 4, 0]}>
              <coneGeometry args={[Math.max(b.w, b.d) * 0.84, 2.9, 4]} />
              <meshStandardMaterial color={b.roofColor} roughness={0.82} flatShading />
            </mesh>
            {b.style === "shop" && (
              <mesh position={[0, 2.85, b.d / 2 + 0.85]} rotation={[0.28, 0, 0]}>
                <boxGeometry args={[b.w * 0.86, 0.2, 1.9]} />
                <meshStandardMaterial color={i % 2 === 0 ? "#b45309" : "#0f766e"} roughness={0.78} />
              </mesh>
            )}
            {([-b.w * 0.26, b.w * 0.26] as const).map((wx, wi) => (
              <mesh key={wi} position={[wx, b.h * 0.52, b.d / 2 + 0.06]}>
                <boxGeometry args={[1.6, 1.45, 0.08]} />
                <meshStandardMaterial color="#fff3d6" emissive="#fbbf24" emissiveIntensity={1.55} toneMapped={false} />
              </mesh>
            ))}
          </group>
        );
      })}

      {/* Roast & Pine Café (-360, +220) */}
      {coffeePOI && (
        <group>
          <group position={[coffeePOI.x, coffeeY, coffeePOI.z]} rotation={[0, coffeePOI.rotY, 0]}>
            <mesh position={[0, 3.2, -5.5]} castShadow receiveShadow>
              <boxGeometry args={[13.6, 6.4, 10.2]} />
              <meshStandardMaterial color="#6e4733" roughness={0.85} />
            </mesh>
            <mesh position={[0, 6.95, -5.5]}>
              <boxGeometry args={[14.4, 1.2, 11.2]} />
              <meshStandardMaterial color="#2b1e16" roughness={0.8} />
            </mesh>
            <mesh position={[0, 0.14, 1.1]} receiveShadow>
              <boxGeometry args={[14.0, 0.28, 4.4]} />
              <meshStandardMaterial color="#b07d52" roughness={0.84} />
            </mesh>
            {([-4.8, -2.4, 0, 2.4, 4.8] as const).map((ax, si) => (
              <mesh key={si} position={[ax, 3.1, 0.4]} rotation={[0.25, 0, 0]}>
                <boxGeometry args={[2.35, 0.24, 3.1]} />
                <meshStandardMaterial color={si % 2 === 0 ? "#d97706" : "#fff7ed"} roughness={0.8} />
              </mesh>
            ))}
            <mesh position={[0, 1.9, -0.35]}>
              <boxGeometry args={[9.4, 2.5, 0.14]} />
              <meshStandardMaterial color="#fef3c7" emissive="#fb923c" emissiveIntensity={1.7} toneMapped={false} />
            </mesh>
            <mesh position={[0, 7.6, -0.2]}>
              <boxGeometry args={[6.4, 1.35, 0.24]} />
              <meshStandardMaterial color="#1e1b18" roughness={0.5} />
            </mesh>
            <Text position={[0, 7.6, -0.02]} fontSize={0.72} fontWeight={800} color="#fcd34d" anchorX="center" anchorY="middle">
              COFFEE
            </Text>
          </group>
          <ParkingBay x={coffeePOI.x} y={coffeeY} z={coffeePOI.z + 5.0} color={tripPrep.coffeePickedUp ? "#4ade80" : "#f59e0b"} />
        </group>
      )}

      {/* Valley Mart (-232, +260) */}
      {groceryPOI && (
        <group>
          <group position={[groceryPOI.x, groceryY, groceryPOI.z]} rotation={[0, groceryPOI.rotY, 0]}>
            <mesh position={[0, 3.2, -5.5]} castShadow receiveShadow>
              <boxGeometry args={[14.8, 6.4, 10.6]} />
              <meshStandardMaterial color="#475569" roughness={0.82} />
            </mesh>
            <mesh position={[0, 6.9, -5.5]}>
              <boxGeometry args={[15.4, 1.0, 11.2]} />
              <meshStandardMaterial color="#0f766e" roughness={0.75} />
            </mesh>
            {([-5.0, -2.5, 0, 2.5, 5.0] as const).map((ax, si) => (
              <mesh key={si} position={[ax, 3.18, 0.5]} rotation={[0.22, 0, 0]}>
                <boxGeometry args={[2.45, 0.22, 2.6]} />
                <meshStandardMaterial color={si % 2 === 0 ? "#0d9488" : "#f0fdfa"} roughness={0.78} />
              </mesh>
            ))}
            <mesh position={[0, 2.0, -0.1]}>
              <boxGeometry args={[11.0, 2.6, 0.14]} />
              <meshStandardMaterial color="#e0f2fe" emissive="#34d399" emissiveIntensity={1.5} toneMapped={false} />
            </mesh>
            <mesh position={[0, 7.6, -0.05]}>
              <boxGeometry args={[7.8, 1.35, 0.24]} />
              <meshStandardMaterial color="#0f172a" roughness={0.5} />
            </mesh>
            <Text position={[0, 7.6, 0.12]} fontSize={0.68} fontWeight={800} color="#6ee7b7" anchorX="center" anchorY="middle">
              GROCERIES
            </Text>
          </group>
          <ParkingBay x={groceryPOI.x} y={groceryY} z={groceryPOI.z - 5.0} color={tripPrep.groceriesBought ? "#4ade80" : "#2dd4bf"} />
        </group>
      )}

      {/* Gas & Rest Stop (-136, +360) */}
      {gasPOI && (
        <group position={[gasPOI.x, gasY, gasPOI.z]} rotation={[0, gasPOI.rotY, 0]}>
          {([-5.2, 5.2] as const).map((px) => (
            <mesh key={px} position={[px, 2.4, 0]}>
              <boxGeometry args={[0.6, 4.8, 0.6]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.6} />
            </mesh>
          ))}
          <mesh position={[0, 5.0, 0]}>
            <boxGeometry args={[13.6, 0.75, 7.6]} />
            <meshStandardMaterial color="#dc2626" roughness={0.55} />
          </mesh>
          <Text position={[0, 5.02, 3.88]} fontSize={0.52} fontWeight={800} color="#fef3c7" anchorX="center" anchorY="middle">
            GAS &amp; REST
          </Text>
        </group>
      )}

      {/* Forest Picnic Spot (+184, +90) */}
      {picnicPOI && (
        <group position={[picnicPOI.x, picnicY, picnicPOI.z]}>
          {([-3.2, 3.2] as const).map((px) => (
            <group key={px} position={[px, 0, 0]}>
              <mesh position={[0, 0.78, 0]}>
                <boxGeometry args={[2.8, 0.14, 1.4]} />
                <meshStandardMaterial color="#a47148" roughness={0.85} />
              </mesh>
              <mesh position={[0, 0.44, -0.95]}>
                <boxGeometry args={[2.8, 0.12, 0.45]} />
                <meshStandardMaterial color="#8d5b34" roughness={0.86} />
              </mesh>
              <mesh position={[0, 0.44, 0.95]}>
                <boxGeometry args={[2.8, 0.12, 0.45]} />
                <meshStandardMaterial color="#8d5b34" roughness={0.86} />
              </mesh>
            </group>
          ))}
          <Text position={[0, 2.6, 0]} fontSize={0.5} fontWeight={700} color="#fef3c7" anchorX="center" anchorY="middle">
            FOREST PICNIC SPOT
          </Text>
        </group>
      )}

      {/* Cloudpeak Sunset Overlook viewing deck & campfire (-256, -400) */}
      {overlookPOI && (
        <group position={[overlookPOI.x, overlookY, overlookPOI.z]}>
          <mesh position={[0, 0.16, 0]} receiveShadow>
            <boxGeometry args={[18, 0.32, 14]} />
            <meshStandardMaterial color="#9c6f44" map={woodPBR.map} normalMap={woodPBR.normalMap} normalScale={WOOD_NORMAL_SCALE} roughness={0.85} />
          </mesh>
          <mesh position={[0, 0.35, 0]}>
            <cylinderGeometry args={[1.1, 1.25, 0.5, 9]} />
            <meshStandardMaterial color="#57534e" roughness={0.95} flatShading />
          </mesh>
          <mesh ref={fireRef} position={[0, 1.05, 0]}>
            <coneGeometry args={[0.62, 1.55, 7]} />
            <meshStandardMaterial color="#fef08a" emissive="#f97316" emissiveIntensity={2.6} toneMapped={false} />
          </mesh>
          <pointLight position={[0, 2.0, 0]} color="#fb923c" intensity={18} distance={28} decay={2} />
          {([-4.2, 4.2] as const).map((bx) => (
            <mesh key={bx} position={[bx, 0.56, 3.2]} rotation={[0, bx < 0 ? 0.45 : -0.45, 0]}>
              <boxGeometry args={[2.8, 0.42, 0.72]} />
              <meshStandardMaterial color="#784b2a" roughness={0.86} />
            </mesh>
          ))}
          <mesh position={[0, 0.36, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[3.6, 4.05, 28]} />
            <meshBasicMaterial color={tripPrep.overlookVisited ? "#4ade80" : "#fb7185"} transparent opacity={0.78} depthWrite={false} />
          </mesh>
        </group>
      )}

      {/* Subtle overhanging purple Wisteria accent clusters near Hidden Waterfall only */}
      <instancedMesh ref={wisteriaRef} args={[undefined, undefined, 84]} visible={false}>
        <coneGeometry args={[1.6, 2.2, 5]} />
        <meshStandardMaterial color="#ffffff" roughness={0.86} flatShading />
      </instancedMesh>

      {/* Streetlamps */}
      {lamps.length > 0 && (
        <>
          <instancedMesh ref={poleRef} args={[poleGeo, undefined, lamps.length]} receiveShadow>
            <meshStandardMaterial color="#27272a" roughness={0.65} metalness={0.5} />
          </instancedMesh>
          <instancedMesh ref={globeRef} args={[globeGeo, undefined, lamps.length]}>
            <meshStandardMaterial color="#fef3c7" emissive="#fbbf24" emissiveIntensity={2.0} toneMapped={false} />
          </instancedMesh>
        </>
      )}

      {/* Fairy lights */}
      {fairyPositions.length > 0 && (
        <instancedMesh ref={fairyRef} args={[fairyGeo, undefined, fairyPositions.length]}>
          <meshStandardMaterial color="#fff7ed" emissive="#fdba74" emissiveIntensity={2.1} toneMapped={false} />
        </instancedMesh>
      )}
    </group>
  );
}
