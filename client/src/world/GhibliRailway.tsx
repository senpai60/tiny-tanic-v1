import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../utils/device";
import { RAILWAY_WAYPOINTS } from "./railwayData";
import { getTerrainHeight } from "./terrainUtils";

const TRAIN_ENGINE_MODEL_PATH = "/models/train_engine_ghibli.glb";

const TRACK_GAUGE_HALF = 0.98;
const TRAIN_SPEED = 11.5; // Calm scenic Ghibli cruising speed (~m/s)
const WHEEL_RADIUS = 0.48;
const MIN_WATER_DECK_Y = 2.85; // Keeps sea & river trestles gracefully above waves
const STEAM_COUNT = IS_MOBILE_GPU ? 12 : 20;

class RailwayBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

interface TrackSample {
  pos: THREE.Vector3;
  fwd: THREE.Vector3;
  right: THREE.Vector3;
  groundY: number;
  elevated: boolean;
}

function buildRailRibbonGeometry(
  samples: TrackSample[],
  offsetX: number,
  halfWidth: number,
  yOffset: number,
  drop: number
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const cx = s.pos.x + s.right.x * offsetX;
    const cz = s.pos.z + s.right.z * offsetX;
    const cy = s.pos.y + yOffset;
    const lx = cx - s.right.x * halfWidth;
    const lz = cz - s.right.z * halfWidth;
    const rx = cx + s.right.x * halfWidth;
    const rz = cz + s.right.z * halfWidth;
    const v = i / n;

    // 4 verts: left skirt bottom, left top, right top, right skirt bottom
    positions.push(
      lx, cy - drop, lz,
      lx, cy, lz,
      rx, cy, rz,
      rx, cy - drop, rz
    );
    uvs.push(0, v, 0.1, v, 0.9, v, 1, v);
  }

  for (let i = 0; i < n; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // CCW upward (+Y) facing normal!
    indices.push(a + 0, b + 0, b + 1, a + 0, b + 1, a + 1);
    indices.push(a + 1, b + 1, b + 2, a + 1, b + 2, a + 2);
    indices.push(a + 2, b + 2, b + 3, a + 2, b + 3, a + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Lightweight warm-charcoal BackSide Ghibli ink outline shader (matches HubCar & WindTurbines).
 */
function createTrainInkMaterial(thickness: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: new THREE.Color("#242126") },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 extruded = position + normalize(normal) * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });
}

interface SteamPuff {
  pos: THREE.Vector3;
  velY: number;
  age: number;
  life: number;
  baseScale: number;
}

const _tmpPos = new THREE.Vector3();
const _tmpNext = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();
const _tmpUp = new THREE.Vector3();
const _tmpMat = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpDummy = new THREE.Object3D();
const _worldUp = new THREE.Vector3(0, 1, 0);

function stepTrainFrame(
  grp: THREE.Group | null,
  sm: THREE.InstancedMesh | null,
  curve3D: THREE.CatmullRomCurve3,
  totalLength: number,
  wheels: THREE.Object3D[],
  glassMats: THREE.MeshStandardMaterial[],
  lampMats: THREE.MeshStandardMaterial[],
  puffs: SteamPuff[],
  state: { progress: number; wheelSpin: number; steamTimer: number; steamCursor: number },
  dt: number
): void {
  state.progress = (state.progress + (TRAIN_SPEED * dt) / totalLength) % 1;
  const u = state.progress;
  const uNext = (u + 0.0025) % 1;

  curve3D.getPointAt(u, _tmpPos);
  curve3D.getPointAt(uNext, _tmpNext);
  _tmpFwd.subVectors(_tmpNext, _tmpPos).normalize();
  _tmpRight.crossVectors(_tmpFwd, _worldUp).normalize();
  _tmpUp.crossVectors(_tmpRight, _tmpFwd).normalize();

  if (grp) {
    grp.position.set(_tmpPos.x, _tmpPos.y + 0.22, _tmpPos.z);
    _tmpMat.makeBasis(_tmpRight, _tmpUp, _tmpFwd.clone().negate());
    _tmpQuat.setFromRotationMatrix(_tmpMat);
    grp.quaternion.copy(_tmpQuat);
  }

  state.wheelSpin -= (TRAIN_SPEED * dt) / WHEEL_RADIUS;
  for (const w of wheels) {
    w.rotation.x = state.wheelSpin;
  }

  const tod = useBoatStore.getState().timeOfDay;
  const targetGlass = tod === "night" ? 1.25 : tod === "sunset" ? 0.65 : 0.06;
  const targetLamp = tod === "night" ? 3.4 : tod === "sunset" ? 2.2 : 0.9;
  const la = 1 - Math.exp(-3.5 * dt);
  for (const gm of glassMats) {
    gm.emissiveIntensity += (targetGlass - gm.emissiveIntensity) * la;
  }
  for (const lm of lampMats) {
    lm.emissiveIntensity += (targetLamp - lm.emissiveIntensity) * la;
  }

  state.steamTimer += dt;
  if (state.steamTimer >= 0.22) {
    state.steamTimer = 0;
    const p = puffs[state.steamCursor % puffs.length];
    state.steamCursor++;
    p.pos.set(
      _tmpPos.x + _tmpFwd.x * 2.72,
      _tmpPos.y + 3.92,
      _tmpPos.z + _tmpFwd.z * 2.72
    );
    p.age = 0;
    p.life = 2.8 + Math.random() * 0.9;
    p.velY = 1.65 + Math.random() * 0.55;
    p.baseScale = 0.42 + Math.random() * 0.22;
  }

  if (sm) {
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      if (p.age < p.life) {
        p.age += dt;
        p.pos.y += p.velY * dt;
        p.pos.x += dt * 0.35;
        const k = p.age / p.life;
        const sc = p.baseScale * (1 + k * 2.2) * (1 - k * k * 0.85);
        _tmpDummy.position.copy(p.pos);
        _tmpDummy.scale.setScalar(Math.max(0.001, sc));
      } else {
        _tmpDummy.position.set(0, -100, 0);
        _tmpDummy.scale.setScalar(0.001);
      }
      _tmpDummy.updateMatrix();
      sm.setMatrixAt(i, _tmpDummy.matrix);
    }
    sm.instanceMatrix.needsUpdate = true;
  }
}

function GhibliRailwayInner() {
  const gltf = useGLTF(TRAIN_ENGINE_MODEL_PATH, true);
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  const engineGroupRef = useRef<THREE.Group>(null);
  const tiesRef = useRef<THREE.InstancedMesh>(null);
  const piersRef = useRef<THREE.InstancedMesh>(null);
  const steamRef = useRef<THREE.InstancedMesh>(null);
  const animStateRef = useRef({
    progress: 0.76, // Start gliding visibly along the Sakura Coast / Umihama sea!
    wheelSpin: 0,
    steamTimer: 0,
    steamCursor: 0,
  });
  const wheelsRef = useRef<THREE.Object3D[]>([]);
  const glassMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const lampMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const steamPuffsRef = useRef<SteamPuff[]>(
    Array.from({ length: STEAM_COUNT }, () => ({
      pos: new THREE.Vector3(0, -100, 0),
      velY: 1.5,
      age: 99,
      life: 3.2,
      baseScale: 0.4,
    }))
  );

  // Build smoothed 3D closed railway curve + track geometries + instanced ties & trestle piers
  const trackData = useMemo(() => {
    void terrainVersion;
    const curve2D = new THREE.CatmullRomCurve3(
      RAILWAY_WAYPOINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      true,
      "catmullrom",
      0.5
    );
    const totalLen2D = curve2D.getLength();
    const SAMPLE_COUNT = 520;
    const rawPts: THREE.Vector3[] = [];
    const rawGround: number[] = [];

    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const p = curve2D.getPointAt(i / SAMPLE_COUNT);
      const gy = getTerrainHeight(p.x, p.z, mapData);
      rawGround.push(gy);
      // Float gracefully above water/riverbeds; hug gentle hills cleanly
      const railY = Math.max(gy + 0.42, MIN_WATER_DECK_Y);
      rawPts.push(new THREE.Vector3(p.x, railY, p.z));
    }

    // 6-pass circular smoothing keeps railway grade realistic & silky across valleys/bridges!
    let ys = rawPts.map((p) => p.y);
    for (let pass = 0; pass < 6; pass++) {
      const next = new Array<number>(SAMPLE_COUNT);
      for (let i = 0; i < SAMPLE_COUNT; i++) {
        const yPrev = ys[(i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
        const yCur = ys[i];
        const yNext = ys[(i + 1) % SAMPLE_COUNT];
        next[i] = Math.max(
          (yPrev + yCur * 2 + yNext) * 0.25,
          Math.max(rawGround[i] + 0.22, MIN_WATER_DECK_Y)
        );
      }
      ys = next;
    }

    const smoothedPts = rawPts.map((p, i) => new THREE.Vector3(p.x, ys[i], p.z));
    const curve3D = new THREE.CatmullRomCurve3(smoothedPts, true, "catmullrom", 0.5);
    const totalLength = curve3D.getLength();

    const samples: TrackSample[] = [];
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const a = smoothedPts[i];
      const b = smoothedPts[(i + 1) % SAMPLE_COUNT];
      const fwd = new THREE.Vector3().subVectors(b, a).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, _worldUp).normalize();
      samples.push({
        pos: a,
        fwd,
        right,
        groundY: rawGround[i],
        elevated: a.y - rawGround[i] > 1.15,
      });
    }

    const ballastGeo = buildRailRibbonGeometry(samples, 0, 1.85, 0.0, 0.65);
    const railLGeo = buildRailRibbonGeometry(samples, -TRACK_GAUGE_HALF, 0.08, 0.22, 0.14);
    const railRGeo = buildRailRibbonGeometry(samples, TRACK_GAUGE_HALF, 0.08, 0.22, 0.14);

    const ballastMat = new THREE.MeshStandardMaterial({
      color: "#807a72",
      roughness: 0.94,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: "#a8b2be",
      roughness: 0.42,
      metalness: 0.65,
    });
    const tieGeo = new THREE.BoxGeometry(2.65, 0.13, 0.34);
    const tieMat = new THREE.MeshStandardMaterial({
      color: "#5c3f28",
      roughness: 0.92,
    });
    const pierGeo = new THREE.BoxGeometry(2.2, 1, 0.55);
    const pierMat = new THREE.MeshStandardMaterial({
      color: "#6b4a32",
      roughness: 0.9,
    });
    const steamGeo = new THREE.IcosahedronGeometry(1, 1);
    const steamMat = new THREE.MeshToonMaterial({
      color: "#f4f8fc",
      transparent: true,
      opacity: 0.88,
    });

    // Build instanced wooden sleepers every ~2.4m (capped for crisp mobile FPS!)
    const tieMatrices: THREE.Matrix4[] = [];
    const tieStep = Math.max(1, Math.floor(SAMPLE_COUNT / Math.min(IS_MOBILE_GPU ? 420 : 620, totalLen2D / 2.6)));
    const dummy = new THREE.Object3D();
    for (let i = 0; i < SAMPLE_COUNT; i += tieStep) {
      const s = samples[i];
      dummy.position.set(s.pos.x, s.pos.y + 0.08, s.pos.z);
      dummy.rotation.set(0, Math.atan2(s.fwd.x, s.fwd.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      tieMatrices.push(dummy.matrix.clone());
    }

    // Build timber trestle piers automatically wherever track bridges water or deep valleys!
    const pierMatrices: THREE.Matrix4[] = [];
    for (let i = 0; i < SAMPLE_COUNT; i += 3) {
      const s = samples[i];
      if (!s.elevated) continue;
      const height = Math.max(1.2, s.pos.y - Math.min(s.groundY, -1.5));
      dummy.position.set(s.pos.x, s.pos.y - height * 0.5 - 0.12, s.pos.z);
      dummy.rotation.set(0, Math.atan2(s.fwd.x, s.fwd.z), 0);
      dummy.scale.set(1, height, 1);
      dummy.updateMatrix();
      pierMatrices.push(dummy.matrix.clone());
    }

    return {
      curve3D,
      totalLength,
      ballastGeo,
      railLGeo,
      railRGeo,
      ballastMat,
      railMat,
      tieGeo,
      tieMat,
      tieMatrices,
      pierGeo,
      pierMat,
      pierMatrices,
      steamGeo,
      steamMat,
    };
  }, [mapData, terrainVersion]);

  // Clone low-poly painted engine + wire spinning wheelsets, Ghibli ink outline & emissive night glow!
  const engineAssets = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const wheels: THREE.Object3D[] = [];
    const glassMats: THREE.MeshStandardMaterial[] = [];
    const lampMats: THREE.MeshStandardMaterial[] = [];
    const disposables: Array<{ dispose: () => void }> = [];
    const inkMat = createTrainInkMaterial(0.055);
    const edgeMat = new THREE.LineBasicMaterial({ color: "#242126", transparent: true, opacity: 0.72 });
    disposables.push(inkMat, edgeMat);

    const outlineTargets: THREE.Mesh[] = [];

    clone.traverse((obj) => {
      if (obj.name === "Wheel_F" || obj.name === "Wheel_M" || obj.name === "Wheel_R") {
        wheels.push(obj);
      }
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = !IS_MOBILE_GPU;
        obj.receiveShadow = true;
        obj.frustumCulled = true;

        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        const replaced = list.map((raw) => {
          const m = raw.clone() as THREE.MeshStandardMaterial;
          if (m.isMeshStandardMaterial) {
            if (m.name === "Mat_Train_Glass") {
              m.emissive.set("#ffd184");
              m.emissiveIntensity = 0.08;
              m.roughness = 0.14;
              glassMats.push(m);
            } else if (m.name === "Mat_Train_Headlamp") {
              m.emissive.set("#ffe6a3");
              m.emissiveIntensity = 1.2;
              m.toneMapped = false;
              lampMats.push(m);
            } else if (m.name === "Mat_Train_Painted") {
              m.roughness = 0.56;
              m.envMapIntensity = 0.48;
            }
          }
          disposables.push(m);
          return m;
        });
        obj.material = Array.isArray(obj.material) ? replaced : replaced[0];

        if (obj.name === "Engine_Body") {
          outlineTargets.push(obj);
        }
      }
    });

    // Add Ghibli warm-charcoal BackSide ink hull + crisp pen-and-ink EdgesGeometry on locomotive body!
    for (const target of outlineTargets) {
      const hull = new THREE.Mesh(target.geometry, inkMat);
      hull.castShadow = false;
      hull.receiveShadow = false;
      target.add(hull);

      const edgesGeo = new THREE.EdgesGeometry(target.geometry, 32);
      const lines = new THREE.LineSegments(edgesGeo, edgeMat);
      target.add(lines);
      disposables.push(edgesGeo);
    }

    return { scene: clone, wheels, glassMats, lampMats, disposables };
  }, [gltf.scene]);

  useEffect(() => {
    wheelsRef.current = engineAssets.wheels;
    glassMatsRef.current = engineAssets.glassMats;
    lampMatsRef.current = engineAssets.lampMats;
    return () => {
      wheelsRef.current = [];
      glassMatsRef.current = [];
      lampMatsRef.current = [];
      trackData.ballastGeo.dispose();
      trackData.railLGeo.dispose();
      trackData.railRGeo.dispose();
      trackData.ballastMat.dispose();
      trackData.railMat.dispose();
      trackData.tieGeo.dispose();
      trackData.tieMat.dispose();
      trackData.pierGeo.dispose();
      trackData.pierMat.dispose();
      trackData.steamGeo.dispose();
      trackData.steamMat.dispose();
      for (const d of engineAssets.disposables) d.dispose();
    };
  }, [trackData, engineAssets]);

  useLayoutEffect(() => {
    if (tiesRef.current) {
      for (let i = 0; i < trackData.tieMatrices.length; i++) {
        tiesRef.current.setMatrixAt(i, trackData.tieMatrices[i]);
      }
      tiesRef.current.count = trackData.tieMatrices.length;
      tiesRef.current.instanceMatrix.needsUpdate = true;
    }
    if (piersRef.current) {
      for (let i = 0; i < trackData.pierMatrices.length; i++) {
        piersRef.current.setMatrixAt(i, trackData.pierMatrices[i]);
      }
      piersRef.current.count = trackData.pierMatrices.length;
      piersRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [trackData]);

  // Move steam, wheels & locomotive inside useFrame (ZERO React re-renders!)
  useFrame((_, delta) => {
    stepTrainFrame(
      engineGroupRef.current,
      steamRef.current,
      trackData.curve3D,
      trackData.totalLength,
      wheelsRef.current,
      glassMatsRef.current,
      lampMatsRef.current,
      steamPuffsRef.current,
      animStateRef.current,
      Math.min(delta, 0.05)
    );
  });

  return (
    <group name="Ghibli_Scenic_Railway">
      {/* Gravel ballast roadbed + continuous twin steel rails */}
      <mesh geometry={trackData.ballastGeo} material={trackData.ballastMat} receiveShadow />
      <mesh geometry={trackData.railLGeo} material={trackData.railMat} receiveShadow />
      <mesh geometry={trackData.railRGeo} material={trackData.railMat} receiveShadow />

      {/* Instanced wooden railway sleepers/ties (1 draw call) */}
      <instancedMesh
        ref={tiesRef}
        args={[trackData.tieGeo, trackData.tieMat, Math.max(1, trackData.tieMatrices.length)]}
        receiveShadow
        frustumCulled={false}
      />

      {/* Automatic timber trestle piers spanning Wisteria River & Spirited Away sea track */}
      {trackData.pierMatrices.length > 0 && (
        <instancedMesh
          ref={piersRef}
          args={[trackData.pierGeo, trackData.pierMat, trackData.pierMatrices.length]}
          receiveShadow
          frustumCulled={false}
        />
      )}

      {/* Drifting cel-shaded white steam puffs (1 draw call) */}
      <instancedMesh
        ref={steamRef}
        args={[trackData.steamGeo, trackData.steamMat, STEAM_COUNT]}
        frustumCulled={false}
      />

      {/* Live animated painted crimson-and-cream Ghibli locomotive engine */}
      <group ref={engineGroupRef}>
        <primitive object={engineAssets.scene} />
      </group>
    </group>
  );
}

/**
 * Ultra-optimized Studio Ghibli scenic loop railway & vintage painted locomotive engine
 * (824 tris, 52 KB Draco+WebP GLB with normal-mapped rivets, louvers & ink outlines).
 */
export default function GhibliRailway() {
  return (
    <RailwayBoundary>
      <Suspense fallback={null}>
        <GhibliRailwayInner />
      </Suspense>
    </RailwayBoundary>
  );
}

useGLTF.preload(TRAIN_ENGINE_MODEL_PATH, true);
