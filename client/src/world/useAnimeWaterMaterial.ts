import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useBoatStore } from "../store/useBoatStore";
import type { TimeOfDay } from "../store/useBoatStore";

interface WaterPalette {
  shallow: string;
  mid: string;
  deep: string;
  foam: string;
  sunTint: string;
}

const ANIME_WATER_PALETTES: Record<TimeOfDay, WaterPalette> = {
  day: {
    shallow: "#2be4de", // Luminous Ghibli turquoise shallow water
    mid: "#119ec9",     // Vibrant cerulean coastal mid-water
    deep: "#0d57a6",    // Rich cobalt ocean depth
    foam: "#f5feff",    // Crisp painted white shoreline foam
    sunTint: "#fff9db",
  },
  sunset: {
    shallow: "#3cc9c4",
    mid: "#1e7ca1",
    deep: "#134273",
    foam: "#fff2df",
    sunTint: "#ffd59c",
  },
  night: {
    shallow: "#1b6b82",
    mid: "#0e3e66",
    deep: "#071d3a",
    foam: "#9bd6f0",
    sunTint: "#bae6fd",
  },
};

export const DEFAULT_SUN_POS: [number, number, number] = [58, 68, -72];

function createAnimeWaterMaterial(
  isRiver: boolean,
  initialTimeOfDay: TimeOfDay,
  sunPos: [number, number, number]
): THREE.ShaderMaterial {
  const p = ANIME_WATER_PALETTES[initialTimeOfDay];
  return new THREE.ShaderMaterial({
    transparent: isRiver,
    depthWrite: !isRiver,
    fog: true,
    uniforms: {
      ...THREE.UniformsLib.fog,
      uTime: { value: 0 },
      uShallow: { value: new THREE.Color(p.shallow) },
      uMid: { value: new THREE.Color(p.mid) },
      uDeep: { value: new THREE.Color(p.deep) },
      uFoam: { value: new THREE.Color(p.foam) },
      uSunTint: { value: new THREE.Color(p.sunTint) },
      uSunDir: { value: new THREE.Vector3(...sunPos).normalize() },
      uIsRiver: { value: isRiver ? 1.0 : 0.0 },
    },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec3 uShallow;
      uniform vec3 uMid;
      uniform vec3 uDeep;
      uniform vec3 uFoam;
      uniform vec3 uSunTint;
      uniform vec3 uSunDir;
      uniform float uIsRiver;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime;

        // Animated dual-layer stylized ripples (scrolls smoothly along river downstream UV!)
        vec2 uv1 = uIsRiver > 0.5
          ? vec2(vUv.x * 3.8 + sin(vUv.y * 2.2 - t * 0.9) * 0.18, vUv.y * 1.45 - t * 0.62)
          : p * 0.045 + vec2(t * 0.22, -t * 0.14);
        vec2 uv2 = uIsRiver > 0.5
          ? vec2(vUv.x * 7.2 - sin(vUv.y * 3.1 - t * 1.2) * 0.12, vUv.y * 2.6 - t * 0.98)
          : p * 0.085 + vec2(-t * 0.18, t * 0.2);
        float w1 = noise(uv1);
        float w2 = noise(uv2);
        float wave = w1 * 0.6 + w2 * 0.4;

        // Turquoise-to-cobalt gradient (coastal depth from X shoreline or river edge UV)
        float depthT;
        float shoreFoam = 0.0;
        float outAlpha = 1.0;
        if (uIsRiver > 0.5) {
          float edgeDist = abs(vUv.x - 0.5) * 2.0;
          float edgeWarp = (w1 - 0.5) * 0.18 + (w2 - 0.5) * 0.10;
          float warpedEdge = edgeDist + edgeWarp;
          depthT = clamp(1.0 - warpedEdge * 0.88, 0.0, 1.0);
          // Soft organic painted Ghibli bank-edge foam (no harsh binary white stripe!)
          float bankFoam = smoothstep(0.56, 0.84, warpedEdge) * (1.0 - smoothstep(0.86, 1.02, warpedEdge));
          float flowStreaks = smoothstep(0.60, 0.84, sin((vUv.y * 5.2 - t * 1.85) + w1 * 3.6) * 0.5 + 0.5);
          flowStreaks *= smoothstep(0.18, 0.72, w2) * (1.0 - edgeDist * 0.75);
          shoreFoam = bankFoam * 0.62 + flowStreaks * 0.28;
          // Soft feathered bank alpha blend so river dissolves naturally into grassy banks
          outAlpha = 1.0 - smoothstep(0.68, 0.98, warpedEdge);
        } else {
          // Approximate coastal shoreline band smoothly along eastern ocean x = 440..660
          float approxCoast = 510.0 + sin(p.y * 0.006) * 58.0 + cos(p.y * 0.014) * 26.0;
          float distOffshore = p.x - approxCoast;
          depthT = smoothstep(-25.0, 320.0, distOffshore);
          // Crisp animated anime white shoreline foam rings
          float ring = sin(distOffshore * 0.22 - t * 2.4 + wave * 3.5);
          float nearShore = 1.0 - smoothstep(12.0, 95.0, max(0.0, distOffshore));
          shoreFoam = step(0.62, ring) * nearShore * 0.95;
          shoreFoam += (1.0 - smoothstep(-10.0, 18.0, distOffshore)) * step(0.38, wave) * 0.7;
        }

        // Cel-inspired water gradient bands
        vec3 col = mix(uShallow, uMid, smoothstep(0.0, 0.42, depthT));
        col = mix(col, uDeep, smoothstep(0.38, 0.95, depthT));

        // Stylized caustic sheen ribbons on sunlit ripples
        float caustic = smoothstep(0.64, 0.72, abs(w1 - w2) + wave * 0.35);
        col = mix(col, uShallow * 1.12, caustic * 0.28);

        // Sparkling animated sun glints (Makoto Shinkai water diamond sparkles!)
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 sunDir = normalize(uSunDir);
        vec3 waveN = normalize(vec3((w1 - 0.5) * 0.28, 1.0, (w2 - 0.5) * 0.28));
        vec3 halfV = normalize(sunDir + viewDir);
        float spec = pow(max(dot(waveN, halfV), 0.0), 42.0);
        float sparkleNoise = noise(p * 0.32 + vec2(t * 0.9, -t * 0.65));
        float glint = smoothstep(0.58, 0.76, spec * 1.45 + sparkleNoise * 0.45);
        col += uSunTint * glint * 0.58;

        // Crisp stylized white wave crests & shoreline foam
        float crest = smoothstep(0.76, 0.82, wave) * (uIsRiver > 0.5 ? 0.24 : 0.32);
        col = mix(col, uFoam, clamp(shoreFoam + crest, 0.0, 1.0));

        gl_FragColor = vec4(col, outAlpha);
        #include <fog_fragment>
      }
    `,
  });
}

/**
 * Shared hook returning a reactive stylized anime water ShaderMaterial.
 * Automatically tracks timeOfDay + animates ripples and sun sparkles in useFrame.
 */
export function useAnimeWaterMaterial(
  isRiver: boolean,
  sunPos: [number, number, number] = DEFAULT_SUN_POS
): THREE.ShaderMaterial {
  const timeOfDay = useBoatStore((s) => s.timeOfDay);
  const matRef = useRef<THREE.ShaderMaterial | null>(null);

  const material = useMemo(
    () => createAnimeWaterMaterial(isRiver, "day", sunPos),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isRiver]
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
    const p = ANIME_WATER_PALETTES[timeOfDay];
    m.uniforms.uShallow.value.set(p.shallow);
    m.uniforms.uMid.value.set(p.mid);
    m.uniforms.uDeep.value.set(p.deep);
    m.uniforms.uFoam.value.set(p.foam);
    m.uniforms.uSunTint.value.set(p.sunTint);
    m.uniforms.uSunDir.value.set(...sunPos).normalize();
  }, [timeOfDay, sunPos]);

  useFrame((_, delta) => {
    const m = matRef.current;
    if (m) m.uniforms.uTime.value += Math.min(delta, 0.05);
  });

  return material;
}
