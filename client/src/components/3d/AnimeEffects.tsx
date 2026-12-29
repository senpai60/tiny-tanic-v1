import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import type { TimeOfDay } from "../../store/useBoatStore";
import { useForestMapStore } from "../../store/useForestMapStore";
import { IS_MOBILE_GPU } from "../../utils/device";
import { getRoadEdgeClearance } from "../../world/terrainUtils";

const SKY_PALETTES: Record<
  TimeOfDay,
  {
    zenith: string;
    mid: string;
    horizon: string;
    horizonGlow: string;
    cloudTop: string;
    cloudMid: string;
    cloudShade: string;
    glow: string;
  }
> = {
  day: {
    zenith: "#146ee0",      // Vibrant cobalt-cerulean zenith
    mid: "#2280e6",         // Rich azure mid-sky visible behind & between clouds
    horizon: "#68b8fa",     // Crisp azure horizon (never clips to pure white!)
    horizonGlow: "#a2d4fc", // Gentle horizon mist keeping blue sky saturated
    cloudTop: "#ffffff",    // Crisp warm-white sunlit cumulus tops
    cloudMid: "#c2d2ef",    // Clean transition band
    cloudShade: "#8fa6d9",  // Soft lavender-periwinkle undersides
    glow: "#fff0bf",
  },
  sunset: {
    zenith: "#253e70",      // Natural twilight steel-blue zenith
    mid: "#6e8bb8",         // Calm golden-hour slate blue
    horizon: "#ffd29d",     // Warm natural golden-apricot horizon
    horizonGlow: "#fff0d6",
    cloudTop: "#fff5dc",
    cloudMid: "#b5b8d1",
    cloudShade: "#5f709c",
    glow: "#ffd99a",
  },
  night: {
    zenith: "#04091b",
    mid: "#0b1e42",
    horizon: "#1d3a68",
    horizonGlow: "#2d558c",
    cloudTop: "#405c8c",
    cloudMid: "#22365e",
    cloudShade: "#0e1a36",
    glow: "#7dd3fc",
  },
};

/**
 * Makoto Shinkai Painted Cloud Sky Dome (Custom GLSL ShaderMaterial):
 * Deep cobalt -> cerulean -> luminous turquoise-cyan horizon, domain-warped FBM
 * cel-stepped cumulus clouds (cream sunlit tops / sky-blue mids / periwinkle bases),
 * and a radiant warm sun disc with golden atmospheric halo.
 */
export function AnimeSkyDome({
  timeOfDay,
  sunPos,
}: {
  timeOfDay: TimeOfDay;
  sunPos: [number, number, number];
}) {
  const domeRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.ShaderMaterial | null>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uZenith: { value: new THREE.Color(SKY_PALETTES.day.zenith) },
          uMid: { value: new THREE.Color(SKY_PALETTES.day.mid) },
          uHorizon: { value: new THREE.Color(SKY_PALETTES.day.horizon) },
          uHorizonGlow: { value: new THREE.Color(SKY_PALETTES.day.horizonGlow) },
          uCloudTop: { value: new THREE.Color(SKY_PALETTES.day.cloudTop) },
          uCloudMid: { value: new THREE.Color(SKY_PALETTES.day.cloudMid) },
          uCloudShade: { value: new THREE.Color(SKY_PALETTES.day.cloudShade) },
          uGlow: { value: new THREE.Color(SKY_PALETTES.day.glow) },
          uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.7).normalize() },
          uTime: { value: 0 },
          uIsNight: { value: 0 },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            // Local direction so locking dome position to camera gives seamless infinite sky!
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uZenith;
          uniform vec3 uMid;
          uniform vec3 uHorizon;
          uniform vec3 uHorizonGlow;
          uniform vec3 uCloudTop;
          uniform vec3 uCloudMid;
          uniform vec3 uCloudShade;
          uniform vec3 uGlow;
          uniform vec3 uSunDir;
          uniform float uTime;
          uniform float uIsNight;
          varying vec3 vDir;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }

          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
            for (int i = 0; i < 5; i++) {
              v += a * noise(p);
              p = rot * p * 2.03 + vec2(1.7, 9.2);
              a *= 0.5;
            }
            return v;
          }

          void main() {
            vec3 dir = normalize(vDir);
            vec3 sDir = normalize(uSunDir);
            float h = clamp(dir.y, 0.0, 1.0);

            // Multi-stop Makoto Shinkai azure sky gradient
            vec3 col = mix(uHorizonGlow, uHorizon, smoothstep(0.0, 0.09, h));
            col = mix(col, uMid, smoothstep(0.06, 0.34, h));
            col = mix(col, uZenith, smoothstep(0.28, 0.88, h));

            // Subtle warm sun disc + controlled halo (prevents horizon whiteout!)
            float sunAmt = max(dot(dir, sDir), 0.0);
            float haloWide = pow(sunAmt, 9.0) * (uIsNight > 0.5 ? 0.12 : 0.14);
            float haloMid = pow(sunAmt, 42.0) * (uIsNight > 0.5 ? 0.20 : 0.28);
            float sunDisc = smoothstep(0.9968, 0.9982, sunAmt) * (uIsNight > 0.5 ? 0.55 : 0.96);
            col += uGlow * (haloWide + haloMid);
            col = mix(col, vec3(1.0, 0.985, 0.92), sunDisc);

            // Towering painterly Ghibli cumulus clouds with rich azure blue sky between them!
            if (dir.y > 0.03) {
              vec2 drift = vec2(uTime * 0.0045, uTime * 0.0018);
              float az = atan(dir.x, dir.z);
              float el = dir.y;
              vec2 towerUv = vec2(az * 2.35, el * 2.85) + drift * 2.2;
              vec2 warp = vec2(
                fbm(towerUv * 1.15),
                fbm(towerUv * 1.15 + vec2(4.8, 1.7))
              );
              float t1 = fbm(towerUv + (warp - 0.5) * 0.72);
              float t2 = fbm(towerUv * 2.25 + vec2(-2.1, 3.8));
              float t3 = fbm(towerUv * 4.4 + vec2(1.4, -2.7));
              float towerDensity = t1 * 0.62 + t2 * 0.26 + t3 * 0.12;

              // Balanced threshold so blue sky (#2280e6 -> #68b8fa) shines clearly between billowing banks
              float lowBankBoost = smoothstep(0.56, 0.05, el) * 0.16;
              float maskTower = smoothstep(0.50 - lowBankBoost, 0.55 - lowBankBoost, towerDensity);
              float horizonIn = smoothstep(0.03, 0.07, el);
              float topOut = 1.0 - smoothstep(0.46, 0.70, el);
              maskTower *= horizonIn * topOut;

              // Scattered wispy high-altitude cloud shreds against cobalt zenith
              vec2 wispUv = dir.xz / (el + 0.15) * 2.0 + drift * 1.6;
              float w1 = fbm(wispUv * vec2(1.3, 2.1) + vec2(7.1, -3.2));
              float w2 = fbm(wispUv * 3.5 - drift);
              float maskWisp = smoothstep(0.60, 0.69, w1 * 0.68 + w2 * 0.32)
                * smoothstep(0.30, 0.50, el)
                * (1.0 - smoothstep(0.84, 0.98, el));

              float mask = clamp(max(maskTower, maskWisp * 0.92), 0.0, 1.0);

              // Crisp cel-stepped warm-white (#ffffff) tops & lavender-periwinkle (#8fa6d9) undersides
              vec2 sunSampleOff = normalize(vec2(sDir.x, sDir.y) + vec2(0.0001)) * 0.16;
              float sunSample = fbm(towerUv + sunSampleOff + (warp - 0.5) * 0.48);
              float litRim = clamp((towerDensity - sunSample) * 4.4 + 0.50, 0.0, 1.0);
              float heightLit = smoothstep(0.08, 0.38, el) * 0.30 + sunAmt * 0.20;
              float shadeVal = clamp(litRim * 0.68 + heightLit, 0.0, 1.0);

              float bandMid = smoothstep(0.32, 0.38, shadeVal);
              float bandTop = smoothstep(0.56, 0.62, shadeVal);
              vec3 cloudCol = mix(uCloudShade, uCloudMid, bandMid);
              cloudCol = mix(cloudCol, uCloudTop, bandTop);

              cloudCol = mix(cloudCol, uCloudTop, maskWisp * (1.0 - maskTower) * 0.9);
              cloudCol += uGlow * pow(sunAmt, 14.0) * 0.08 * (1.0 - bandTop * 0.5);

              col = mix(col, cloudCol, mask * (uIsNight > 0.5 ? 0.36 : 0.98));
            }

            // Soft Milky Way shimmer at night
            if (uIsNight > 0.5) {
              float band = exp(-pow((dir.x * 0.72 + dir.y * 0.38 - 0.22) * 3.8, 2.0));
              col += vec3(0.14, 0.22, 0.42) * band * smoothstep(0.05, 0.4, h);
            }

            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    []
  );

  useEffect(() => {
    matRef.current = material;
    return () => {
      matRef.current = null;
      material.dispose();
    };
  }, [material]);

  const targetRef = useRef({
    zenith: new THREE.Color(SKY_PALETTES.day.zenith),
    mid: new THREE.Color(SKY_PALETTES.day.mid),
    horizon: new THREE.Color(SKY_PALETTES.day.horizon),
    horizonGlow: new THREE.Color(SKY_PALETTES.day.horizonGlow),
    cloudTop: new THREE.Color(SKY_PALETTES.day.cloudTop),
    cloudMid: new THREE.Color(SKY_PALETTES.day.cloudMid),
    cloudShade: new THREE.Color(SKY_PALETTES.day.cloudShade),
    glow: new THREE.Color(SKY_PALETTES.day.glow),
    sunDir: new THREE.Vector3(...sunPos).normalize(),
    isNight: 0,
  });

  useEffect(() => {
    const p = SKY_PALETTES[timeOfDay];
    const t = targetRef.current;
    t.zenith.set(p.zenith);
    t.mid.set(p.mid);
    t.horizon.set(p.horizon);
    t.horizonGlow.set(p.horizonGlow);
    t.cloudTop.set(p.cloudTop);
    t.cloudMid.set(p.cloudMid);
    t.cloudShade.set(p.cloudShade);
    t.glow.set(p.glow);
    t.sunDir.set(...sunPos).normalize();
    t.isNight = timeOfDay === "night" ? 1.0 : 0.0;
  }, [timeOfDay, sunPos]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const m = matRef.current;
    if (m) {
      m.uniforms.uTime.value += dt;
      // Smooth color & sun-direction transition across Day / Sunset / Night (zero snapping!)
      const a = 1 - Math.exp(-3.2 * dt);
      const t = targetRef.current;
      const wet = useBoatStore.getState().isRaining ? 1.0 : 0.0;
      m.uniforms.uZenith.value.lerp(t.zenith, a);
      m.uniforms.uMid.value.lerp(t.mid, a);
      m.uniforms.uHorizon.value.lerp(t.horizon, a);
      m.uniforms.uHorizonGlow.value.lerp(t.horizonGlow, a);
      m.uniforms.uCloudTop.value.lerp(t.cloudTop, a);
      m.uniforms.uCloudMid.value.lerp(t.cloudMid, a);
      // Slightly deepen cloud belly tint during wet weather for cozy overcast harmony
      const wetBelly = t.cloudShade.clone().multiplyScalar(1 - wet * 0.22);
      m.uniforms.uCloudShade.value.lerp(wetBelly, a);
      m.uniforms.uGlow.value.lerp(t.glow, a);
      m.uniforms.uSunDir.value.lerp(t.sunDir, a).normalize();
      m.uniforms.uIsNight.value += (t.isNight - m.uniforms.uIsNight.value) * a;
    }
    const dome = domeRef.current;
    if (dome) dome.position.copy(state.camera.position);
  });

  return (
    <mesh
      ref={domeRef}
      material={material}
      scale={[420, 420, 420]}
      renderOrder={-10}
      frustumCulled={false}
    >
      <sphereGeometry args={[1, 48, 32]} />
    </mesh>
  );
}

/**
 * Small flock of animated gliding white seagulls circling lazily high overhead.
 */
export function GlidingBirds() {
  const groupRefs = useRef<(THREE.Group | null)[]>([]);
  const wingLRefs = useRef<(THREE.Mesh | null)[]>([]);
  const wingRRefs = useRef<(THREE.Mesh | null)[]>([]);
  const gamePhase = useBoatStore((s) => s.gamePhase);

  const birds = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => ({
        radius: 34 + i * 9,
        height: 46 + (i % 3) * 14,
        speed: 0.25 + (i % 4) * 0.05,
        phase: i * 1.15,
      })),
    []
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const isHub = gamePhase === "HUB_FOREST";
    const cx = isHub ? carPhysics.x : 0;
    const cz = isHub ? carPhysics.z - 35 : -18;
    const baseY = isHub ? carPhysics.y : 0;

    birds.forEach((b, i) => {
      const g = groupRefs.current[i];
      if (!g) return;
      const a = t * b.speed + b.phase;
      const x = cx + Math.sin(a) * b.radius;
      const z = cz + Math.cos(a) * b.radius;
      const y = baseY + b.height + Math.sin(t * 0.9 + b.phase) * 1.8;
      g.position.set(x, y, z);
      g.rotation.y = a + Math.PI / 2;

      const flap = Math.sin(t * 4.8 + b.phase) * 0.42;
      const wl = wingLRefs.current[i];
      const wr = wingRRefs.current[i];
      if (wl) wl.rotation.z = flap;
      if (wr) wr.rotation.z = -flap;
    });
  });

  return (
    <group>
      {birds.map((_, i) => (
        <group
          key={i}
          ref={(el) => {
            groupRefs.current[i] = el;
          }}
        >
          <mesh
            ref={(el) => {
              wingLRefs.current[i] = el;
            }}
            position={[-0.45, 0, 0]}
          >
            <boxGeometry args={[0.9, 0.06, 0.26]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          <mesh
            ref={(el) => {
              wingRRefs.current[i] = el;
            }}
            position={[0.45, 0, 0]}
          >
            <boxGeometry args={[0.9, 0.06, 0.26]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Subtle drifting sakura petals around the player (and twilight fireflies at Night only!).
 */
export function FloatingPetals() {
  const petalCount = IS_MOBILE_GPU ? 28 : 54;
  const fireflyCount = IS_MOBILE_GPU ? 16 : 32;
  const petalRef = useRef<THREE.InstancedMesh>(null);
  const fireflyRef = useRef<THREE.InstancedMesh>(null);
  const dummyRef = useRef(new THREE.Object3D());

  const petalSeeds = useMemo(
    () =>
      Array.from({ length: petalCount }, (_, i) => ({
        ox: ((Math.sin(i * 12.7) * 43758.5) % 1) * 34,
        oy: ((Math.sin(i * 39.3) * 19283.1) % 1) * 11 + 1.5,
        oz: ((Math.sin(i * 71.9) * 31947.7) % 1) * 34,
        speed: 0.45 + (i % 5) * 0.14,
        phase: i * 0.9,
      })),
    [petalCount]
  );

  const fireflySeeds = useMemo(
    () =>
      Array.from({ length: fireflyCount }, (_, i) => ({
        ox: ((Math.sin(i * 23.1) * 19831.7) % 1) * 36,
        oy: ((Math.sin(i * 41.7) * 15923.3) % 1) * 5.2 + 0.8,
        oz: ((Math.sin(i * 59.3) * 28471.9) % 1) * 36,
        speed: 0.45 + (i % 4) * 0.18,
        phase: i * 1.4,
      })),
    [fireflyCount]
  );

  useLayoutEffect(() => {
    const im = petalRef.current;
    if (!im) return;
    const col = new THREE.Color();
    for (let i = 0; i < petalCount; i++) {
      if (i % 3 === 0) col.set("#ffb8d4");
      else if (i % 3 === 1) col.set("#ffd9e8");
      else col.set("#ffffff");
      im.setColorAt(i, col);
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }, [petalCount]);

  useFrame((state) => {
    const st = useBoatStore.getState();
    const t = state.clock.elapsedTime;
    const cx =
      st.gamePhase === "HUB_FOREST"
        ? st.hubMode !== "ROAMING"
          ? carPhysics.x
          : hubPlayerState.x
        : 0;
    const cy =
      st.gamePhase === "HUB_FOREST"
        ? st.hubMode !== "ROAMING"
          ? carPhysics.y
          : hubPlayerState.y
        : 0;
    const cz =
      st.gamePhase === "HUB_FOREST"
        ? st.hubMode !== "ROAMING"
          ? carPhysics.z
          : hubPlayerState.z
        : 0;

    const dummy = dummyRef.current;
    const pm = petalRef.current;
    if (pm) {
      for (let i = 0; i < petalCount; i++) {
        const s = petalSeeds[i];
        const dx = ((s.ox + t * s.speed * 1.5 + Math.sin(t * 0.9 + s.phase) * 2.0) % 36 + 36) % 36 - 18;
        const dy = ((s.oy - t * s.speed * 0.7) % 12 + 12) % 12 + 0.8;
        const dz = ((s.oz + Math.cos(t * 0.7 + s.phase) * 2.2) % 36 + 36) % 36 - 18;
        dummy.position.set(cx + dx, cy + dy, cz + dz);
        dummy.rotation.set(t * 1.4 + s.phase, t * 1.1 + s.phase, s.phase);
        dummy.scale.set(0.1, 0.02, 0.075);
        dummy.updateMatrix();
        pm.setMatrixAt(i, dummy.matrix);
      }
      pm.instanceMatrix.needsUpdate = true;
    }

    const fm = fireflyRef.current;
    if (fm) {
      const show = st.timeOfDay === "night";
      fm.visible = show;
      if (show) {
        const isHub = st.gamePhase === "HUB_FOREST";
        const mapData = isHub ? useForestMapStore.getState().mapData : null;
        for (let i = 0; i < fireflyCount; i++) {
          const s = fireflySeeds[i];
          const dx = ((s.ox + Math.sin(t * s.speed + s.phase) * 3.0) % 36 + 36) % 36 - 18;
          const dy = s.oy + Math.sin(t * 1.4 + s.phase) * 0.6;
          const dz = ((s.oz + Math.cos(t * s.speed * 0.85 + s.phase) * 3.0) % 36 + 36) % 36 - 18;
          const fx = cx + dx;
          const fz = cz + dz;
          // Hide stray glowing dots over asphalt roads & shoulders in Night mode!
          const onRoad = mapData ? getRoadEdgeClearance(fx, fz, mapData) < 3.2 : false;
          const pulse = onRoad ? 0 : 0.036 + Math.sin(t * 3.2 + s.phase) * 0.016;
          dummy.position.set(fx, cy + dy, fz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(pulse);
          dummy.updateMatrix();
          fm.setMatrixAt(i, dummy.matrix);
        }
        fm.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <group>
      <instancedMesh ref={petalRef} args={[undefined, undefined, petalCount]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.72} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={fireflyRef} args={[undefined, undefined, fireflyCount]} frustumCulled={false}>
        <sphereGeometry args={[1, 6, 6]} />
        <meshBasicMaterial color="#ffd480" transparent opacity={0.78} />
      </instancedMesh>
    </group>
  );
}
