import { Component, Suspense, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useBoatStore } from "../../../store/useBoatStore";
import { useForestMapStore } from "../../../store/useForestMapStore";
import { getTerrainHeight } from "../../../world/terrainUtils";

const TURBINE_MODEL_PATH = "/models/wind_turbine_ghibli.glb";

interface TurbineSpec {
  id: string;
  x: number;
  z: number;
  scale: number;
  /** Yaw in radians (0 = blades face +Z toward valley south) */
  rotY: number;
  speed: number;
  phase: number;
}

/**
 * Dramatic ridge-line wind farm perched on the highest elevations of Pinehaven Valley.
 * Every coordinate is far clear of roads/buildings (29m-274m clearance) and sits on
 * elevated peaks so spinning silhouettes rise high into the clouds from across the map.
 */
const TURBINE_SPECS: TurbineSpec[] = [
  // NW Cloudpeak Ridge (140m-170m elevation -> blade tips reach ~260m-295m!)
  { id: "nw_hero_1", x: -645, z: -420, scale: 1.32, rotY: 0.42, speed: 0.44, phase: 0.4 },
  { id: "nw_hero_2", x: -555, z: -365, scale: 1.18, rotY: 0.46, speed: 0.50, phase: 1.9 },
  { id: "nw_hero_3", x: -470, z: -430, scale: 1.08, rotY: 0.38, speed: 0.41, phase: 3.1 },
  { id: "nw_hero_4", x: -715, z: -340, scale: 1.12, rotY: 0.48, speed: 0.47, phase: 4.5 },
  // N/NE Waterfall Ridge (50m-68m elevation — visible looking north from town & highway)
  { id: "n_ridge_1", x: -175, z: -425, scale: 1.10, rotY: 0.12, speed: 0.52, phase: 0.9 },
  { id: "n_ridge_2", x: 75, z: -445, scale: 1.02, rotY: -0.18, speed: 0.46, phase: 2.4 },
  // W Town Backdrop Ridge (~33m elevation — tall skyline framed behind town roofs)
  { id: "w_town_1", x: -645, z: 55, scale: 1.05, rotY: 1.18, speed: 0.49, phase: 1.2 },
  // SE Coastal Headland (~32m elevation — overlooks turquoise ocean bay)
  { id: "se_coast_1", x: 250, z: 125, scale: 1.02, rotY: -0.82, speed: 0.55, phase: 3.8 },
];

class TurbineErrorBoundary extends Component<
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

/**
 * Crisp 3-step Studio Ghibli cel-shading ramp (cool shadow -> soft mid -> sunlit white).
 */
function createGhibliToonRamp(): THREE.DataTexture {
  const data = new Uint8Array([
    132, 132, 132, 255, // Crisp cool shaded side (never muddy black)
    208, 208, 208, 255, // Soft painted mid-tone
    255, 255, 255, 255, // Luminous sunlit highlight
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lightweight distance-adaptive Inverted-Hull Anime Ink Outline (matches HubCar's #242126).
 * Scales subtly with camera distance so outlines read cleanly both up close and across
 * the valley like a hand-inked Ghibli sketch, fading gracefully into sky haze at far range.
 */
function createTurbineInkMaterial(baseThickness: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uBaseThickness: { value: baseThickness },
      uInkColor: { value: new THREE.Color("#242126") },
      uFogColor: { value: new THREE.Color("#567aa6") },
      uNightMix: { value: 0.0 },
    },
    vertexShader: `
      uniform float uBaseThickness;
      varying float vDist;
      void main() {
        vec4 mvCenter = modelViewMatrix * vec4(position, 1.0);
        vDist = -mvCenter.z;
        // Scale extrusion with distance so far 500m skyline turbines keep crisp sketch lines
        float t = clamp(uBaseThickness + vDist * 0.00145, uBaseThickness, 0.92);
        vec3 extruded = position + normalize(normal) * t;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uInkColor;
      uniform vec3 uFogColor;
      uniform float uNightMix;
      varying float vDist;
      void main() {
        // Soft atmospheric blue-slate ink tint in the distance (never harsh black stickers!)
        float haze = smoothstep(220.0, 960.0, vDist) * 0.52;
        vec3 nightInk = vec3(0.06, 0.08, 0.14);
        vec3 baseCol = mix(uInkColor, nightInk, uNightMix);
        vec3 finalCol = mix(baseCol, uFogColor, haze);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

/**
 * Subtle hand-painted sketch detail texture (ring seams, soft panel wear & ink accents)
 * so the tall white mast & blades have painterly depth instead of looking plain.
 */
function createTowerSketchTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d")!;

  // Base off-white anime paper gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, "#fafcff");
  grad.addColorStop(0.65, "#f0f5fa");
  grad.addColorStop(1.0, "#d7e3ee");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);

  // Subtle vertical painted brush grain (gives sketch paper warmth)
  for (let i = 0; i < 42; i++) {
    const x = (i * 6.3) % 256;
    ctx.strokeStyle = i % 2 === 0 ? "rgba(130, 158, 192, 0.10)" : "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + Math.sin(i) * 2, 512);
    ctx.stroke();
  }

  // Crisp horizontal steel-segment ring seams with soft dark sketch lines
  const seams = [92, 184, 276, 368, 446];
  for (const sy of seams) {
    ctx.strokeStyle = "rgba(48, 56, 72, 0.42)";
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(256, sy);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(0, sy + 2);
    ctx.lineTo(256, sy + 2);
    ctx.stroke();
  }

  // Tiny subtle rivet dots along seams
  ctx.fillStyle = "rgba(48, 56, 72, 0.25)";
  for (const sy of seams) {
    for (let rx = 8; rx < 256; rx += 16) {
      ctx.beginPath();
      ctx.arc(rx, sy - 4, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface TurbineRuntime {
  scene: THREE.Group;
  rotor: THREE.Object3D | null;
  beaconMat: THREE.MeshStandardMaterial | null;
  whiteMats: THREE.MeshToonMaterial[];
  redMats: THREE.MeshToonMaterial[];
}

function isUnderNode(obj: THREE.Object3D, name: string): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.name === name) return true;
    cur = cur.parent;
  }
  return false;
}

function stepTurbinesFrame(
  list: TurbineRuntime[],
  inkMats: THREE.ShaderMaterial[],
  t: number,
  dt: number
): void {
  const { isRaining, timeOfDay } = useBoatStore.getState();
  const windBoost = isRaining ? 1.55 : 1.0;
  const isNight = timeOfDay === "night";
  const isSunset = timeOfDay === "sunset";
  const isDark = isNight || isSunset;

  // Sync outline haze color & cel-shade mood smoothly with Day / Sunset / Night
  const targetNight = isNight ? 1.0 : isSunset ? 0.35 : 0.0;
  const fogHex = isNight ? "#162d54" : isSunset ? "#b99c92" : "#567aa6";
  const whiteEmis = isNight ? "#243b61" : isSunset ? "#c99a82" : "#8bb8e8";
  const whiteEmisInt = isNight ? 0.25 : isSunset ? 0.16 : 0.14;
  const lerpA = 1 - Math.exp(-3.0 * dt);

  tmpFogColor.set(fogHex);
  tmpWhiteEmis.set(whiteEmis);
  for (const im of inkMats) {
    im.uniforms.uNightMix.value += (targetNight - im.uniforms.uNightMix.value) * lerpA;
    im.uniforms.uFogColor.value.lerp(tmpFogColor, lerpA);
  }

  for (let i = 0; i < list.length; i++) {
    const rt = list[i];
    const spec = TURBINE_SPECS[i];
    if (rt.rotor) {
      rt.rotor.rotation.z -= spec.speed * windBoost * dt;
    }
    if (rt.beaconMat) {
      const pulse = Math.sin(t * 2.4 + spec.phase * 1.7) > 0.35 ? 1.0 : 0.12;
      rt.beaconMat.emissiveIntensity = isDark ? pulse * 3.2 : pulse * 0.65;
    }
    for (const wm of rt.whiteMats) {
      wm.emissive.lerp(tmpWhiteEmis, lerpA);
      wm.emissiveIntensity += (whiteEmisInt - wm.emissiveIntensity) * lerpA;
    }
  }
}

function WindTurbinesInner() {
  const gltf = useGLTF(TURBINE_MODEL_PATH, true);
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  const placements = useMemo(() => {
    void terrainVersion;
    return TURBINE_SPECS.map((spec) => {
      // Ground flush into ridge top (model's deep concrete plinth extends 10m underground!)
      const y = getTerrainHeight(spec.x, spec.z, mapData) - 0.6;
      return { ...spec, y };
    });
  }, [mapData, terrainVersion]);

  const { runtimes, sharedResources, inkMats } = useMemo(() => {
    const toonRamp = createGhibliToonRamp();
    const sketchTex = createTowerSketchTexture();
    const towerInk = createTurbineInkMaterial(0.11);
    const bladeInk = createTurbineInkMaterial(0.085);
    const baseInk = createTurbineInkMaterial(0.14);

    const disposables: Array<{ dispose: () => void }> = [
      toonRamp,
      sketchTex,
      towerInk,
      bladeInk,
      baseInk,
    ];

    const list: TurbineRuntime[] = TURBINE_SPECS.map((spec) => {
      const clone = gltf.scene.clone(true);
      let rotor: THREE.Object3D | null = null;
      let beaconMat: THREE.MeshStandardMaterial | null = null;
      const whiteMats: THREE.MeshToonMaterial[] = [];
      const redMats: THREE.MeshToonMaterial[] = [];
      const outlineJobs: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];

      clone.traverse((obj) => {
        if (obj.name === "Turbine_Rotor") {
          rotor = obj;
          obj.rotation.z = spec.phase;
        }
        if (obj instanceof THREE.Mesh) {
          const isBeacon = isUnderNode(obj, "Turbine_Beacon");
          const isBlade = isUnderNode(obj, "Turbine_Rotor");
          const isBase = isUnderNode(obj, "Turbine_Base");

          obj.castShadow = false;
          obj.receiveShadow = true;
          obj.frustumCulled = true;

          const rawList = Array.isArray(obj.material) ? obj.material : [obj.material];
          const replaced = rawList.map((raw) => {
            const mName = raw?.name ?? "";

            if (mName === "Mat_Turbine_Beacon" || isBeacon) {
              const bm = new THREE.MeshStandardMaterial({
                color: "#ff3b2f",
                emissive: "#ff3020",
                emissiveIntensity: 0.8,
                roughness: 0.25,
                toneMapped: false,
              });
              beaconMat = bm;
              disposables.push(bm);
              return bm;
            }

            if (mName === "Mat_Turbine_White") {
              const wm = new THREE.MeshToonMaterial({
                color: "#f4f8fc",
                map: isBlade ? null : sketchTex,
                gradientMap: toonRamp,
                emissive: "#8bb8e8",
                emissiveIntensity: 0.14,
              });
              whiteMats.push(wm);
              disposables.push(wm);
              return wm;
            }

            if (mName === "Mat_Turbine_Red") {
              const rm = new THREE.MeshToonMaterial({
                color: "#e64a33",
                gradientMap: toonRamp,
                emissive: "#a82414",
                emissiveIntensity: 0.08,
              });
              redMats.push(rm);
              disposables.push(rm);
              return rm;
            }

            if (mName === "Mat_Turbine_Dark") {
              const dm = new THREE.MeshToonMaterial({
                color: "#3d4c5e",
                gradientMap: toonRamp,
              });
              disposables.push(dm);
              return dm;
            }

            // Concrete plinth base
            const cm = new THREE.MeshToonMaterial({
              color: "#9aa8b3",
              map: sketchTex,
              gradientMap: toonRamp,
            });
            disposables.push(cm);
            return cm;
          });

          obj.material = Array.isArray(obj.material) ? replaced : replaced[0];

          // Queue matching Ghibli BackSide ink outline (attached directly to each mesh so blades spin with it!)
          if (!isBeacon) {
            outlineJobs.push({
              mesh: obj,
              mat: isBlade ? bladeInk : isBase ? baseInk : towerInk,
            });
          }
        }
      });

      for (const job of outlineJobs) {
        const hull = new THREE.Mesh(job.mesh.geometry, job.mat);
        hull.castShadow = false;
        hull.receiveShadow = false;
        hull.frustumCulled = true;
        hull.renderOrder = 0;
        job.mesh.add(hull);
      }

      return { scene: clone, rotor, beaconMat, whiteMats, redMats };
    });

    return {
      runtimes: list,
      sharedResources: disposables,
      inkMats: [towerInk, bladeInk, baseInk],
    };
  }, [gltf.scene]);

  const runtimesRef = useRef<TurbineRuntime[]>([]);
  const inkMatsRef = useRef<THREE.ShaderMaterial[]>([]);
  useEffect(() => {
    runtimesRef.current = runtimes;
    inkMatsRef.current = inkMats;
    return () => {
      for (const res of sharedResources) {
        res.dispose();
      }
      runtimesRef.current = [];
      inkMatsRef.current = [];
    };
  }, [runtimes, sharedResources, inkMats]);

  useFrame((state, delta) => {
    stepTurbinesFrame(
      runtimesRef.current,
      inkMatsRef.current,
      state.clock.elapsedTime,
      Math.min(delta, 0.05)
    );
  });

  return (
    <group name="Pinehaven_WindTurbines">
      {placements.map((p, i) => (
        <primitive
          key={p.id}
          object={runtimes[i].scene}
          position={[p.x, p.y, p.z]}
          rotation={[0, p.rotY, 0]}
          scale={p.scale}
        />
      ))}
    </group>
  );
}

const tmpFogColor = new THREE.Color();
const tmpWhiteEmis = new THREE.Color();

/**
 * Towering Studio Ghibli / Shinkai wind turbines mounted on high ridge lines across Pinehaven Valley.
 * Features cel-shaded 3-step toon lighting, painted sketch ring seams, and distance-adaptive
 * warm-charcoal BackSide ink outlines matching the hero SUV.
 */
export default function WindTurbines() {
  return (
    <TurbineErrorBoundary>
      <Suspense fallback={null}>
        <WindTurbinesInner />
      </Suspense>
    </TurbineErrorBoundary>
  );
}

useGLTF.preload(TURBINE_MODEL_PATH, true);
