import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import type { TimeOfDay } from "../../store/useBoatStore";
import { IS_MOBILE_GPU } from "../../utils/device";

const SKY_PALETTES: Record<
  TimeOfDay,
  { zenith: string; mid: string; horizon: string; cloudTop: string; cloudShade: string; glow: string }
> = {
  day: {
    zenith: "#0d4fa8",    // Iconic Makoto Shinkai crisp cobalt zenith
    mid: "#3aa0f5",       // Clear vibrant azure sky
    horizon: "#d8f2ff",   // Bright luminous blue-white horizon
    cloudTop: "#ffffff",  // Crisp sunlit white cumulus tops
    cloudShade: "#b5d4f5",// Soft cool sky-blue cloud undersides
    glow: "#fff7de",
  },
  sunset: {
    zenith: "#253e70",    // Natural twilight steel-blue zenith (zero neon pink!)
    mid: "#6e8bb8",       // Calm golden-hour slate blue
    horizon: "#ffd29d",   // Warm natural golden-apricot horizon
    cloudTop: "#fff0d6",  // Sunlit cream-gold cloud rims
    cloudShade: "#8c9ec2",// Cool dusk-blue cloud undersides
    glow: "#ffe4b5",
  },
  night: {
    zenith: "#04091b",
    mid: "#0b1e42",
    horizon: "#1d3a68",
    cloudTop: "#334d7a",
    cloudShade: "#0e1a36",
    glow: "#7dd3fc",
  },
};

/**
 * Crisp Makoto Shinkai Anime Clear Sky Dome with high drifting procedural
 * FBM cumulus clouds painted right inside the fragment shader (0 low-poly balls,
 * 0 clouds colliding with Cloudpeak Mountain Pass, 1 single draw call!).
 */
export function AnimeSkyDome({
  timeOfDay,
  sunPos,
}: {
  timeOfDay: TimeOfDay;
  sunPos: [number, number, number];
}) {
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
          uCloudTop: { value: new THREE.Color(SKY_PALETTES.day.cloudTop) },
          uCloudShade: { value: new THREE.Color(SKY_PALETTES.day.cloudShade) },
          uGlow: { value: new THREE.Color(SKY_PALETTES.day.glow) },
          uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.7).normalize() },
          uTime: { value: 0 },
          uIsNight: { value: 0 },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vDir = normalize(wp.xyz);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uZenith;
          uniform vec3 uMid;
          uniform vec3 uHorizon;
          uniform vec3 uCloudTop;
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
            for (int i = 0; i < 5; i++) {
              v += a * noise(p);
              p = p * 2.04 + vec2(1.7, 9.2);
              a *= 0.5;
            }
            return v;
          }

          void main() {
            vec3 dir = normalize(vDir);
            float h = clamp(dir.y, 0.0, 1.0);

            // Clear azure anime sky gradient
            vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.30, h));
            col = mix(col, uZenith, smoothstep(0.24, 0.88, h));

            // Sun / moon glow halo
            float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
            col += uGlow * pow(sunAmt, 14.0) * (uIsNight > 0.5 ? 0.16 : 0.28);
            col += vec3(1.0, 0.99, 0.94) * pow(sunAmt, 160.0) * (uIsNight > 0.5 ? 0.3 : 0.72);

            // High crisp anime cumulus cloud deck (painted cleanly in shader above horizon!)
            if (dir.y > 0.06) {
              vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.15;
              cloudUv += vec2(uTime * 0.008, uTime * 0.0035);
              float base = fbm(cloudUv);
              float detail = fbm(cloudUv * 2.4 + vec2(3.1, -1.7));
              float d = base * 0.78 + detail * 0.22;

              // Crisp anime cloud mask (stays high, clean gaps showing blue sky!)
              float mask = smoothstep(0.55, 0.68, d);
              mask *= smoothstep(0.06, 0.20, dir.y);
              mask *= (1.0 - smoothstep(0.75, 0.98, dir.y) * 0.35);

              // Subtle sunlit top vs soft cool blue cloud underside
              float lit = smoothstep(0.56, 0.74, fbm(cloudUv + normalize(uSunDir.xz) * 0.08));
              vec3 cloudCol = mix(uCloudShade, uCloudTop, clamp(lit * 0.8 + sunAmt * 0.35, 0.0, 1.0));
              col = mix(col, cloudCol, mask * (uIsNight > 0.5 ? 0.38 : 0.92));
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

  useEffect(() => {
    const m = matRef.current;
    if (!m) return;
    const p = SKY_PALETTES[timeOfDay];
    m.uniforms.uZenith.value.set(p.zenith);
    m.uniforms.uMid.value.set(p.mid);
    m.uniforms.uHorizon.value.set(p.horizon);
    m.uniforms.uCloudTop.value.set(p.cloudTop);
    m.uniforms.uCloudShade.value.set(p.cloudShade);
    m.uniforms.uGlow.value.set(p.glow);
    m.uniforms.uSunDir.value.set(...sunPos).normalize();
    m.uniforms.uIsNight.value = timeOfDay === "night" ? 1.0 : 0.0;
  }, [timeOfDay, sunPos]);

  useFrame((_, delta) => {
    const m = matRef.current;
    if (m) m.uniforms.uTime.value += Math.min(delta, 0.05);
  });

  return (
    <mesh material={material} scale={[1600, 1600, 1600]} renderOrder={-10}>
      <sphereGeometry args={[1, 32, 24]} />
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
        for (let i = 0; i < fireflyCount; i++) {
          const s = fireflySeeds[i];
          const dx = ((s.ox + Math.sin(t * s.speed + s.phase) * 3.0) % 36 + 36) % 36 - 18;
          const dy = s.oy + Math.sin(t * 1.4 + s.phase) * 0.6;
          const dz = ((s.oz + Math.cos(t * s.speed * 0.85 + s.phase) * 3.0) % 36 + 36) % 36 - 18;
          const pulse = 0.065 + Math.sin(t * 3.2 + s.phase) * 0.028;
          dummy.position.set(cx + dx, cy + dy, cz + dz);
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
        <meshBasicMaterial color="#ffffff" transparent opacity={0.8} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={fireflyRef} args={[undefined, undefined, fireflyCount]} frustumCulled={false}>
        <sphereGeometry args={[1, 6, 6]} />
        <meshBasicMaterial color="#ffe082" toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
