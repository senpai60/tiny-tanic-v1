import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { useGroundPBR } from "../hooks/usePBRTextures";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { registerDrivableMesh } from "./colliderRegistry";
import { getBakedHeightfield, getTerrainDims } from "./terrainUtils";

/**
 * Single-Draw-Call Smooth Fragment-Blended Ghibli Terrain:
 *   - Built directly from getBakedHeightfield()'s Float32Array (288x180)
 *     so GPU triangles match getTerrainHeight() barycentric physics down to 0.0001m!
 *   - Smooth fragment-level slope blend (ZERO per-triangle sawtooth teeth!)
 *     into painterly mossy slate-olive cliff rock (#4b5c54 sunlit / #2d3f42 shaded)
 *     and warm coastal shoreline sand.
 */
export default function ForestTerrain({
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  onPointerDown?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerMove?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerUp?: (e: ThreeEvent<PointerEvent>) => void;
}) {
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);

  const grassWebP = useGroundPBR(48, 30);

  const groundMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const terrainMeshRef = useRef<THREE.Mesh>(null);

  const geometry = useMemo(() => {
    const { sizeX, sizeZ } = getTerrainDims(mapData);
    const hf = getBakedHeightfield(mapData);
    // EXACT 1:1 vertex match with getBakedHeightfield() Float32Array & PlaneGeometry diagonal!
    const geo = new THREE.PlaneGeometry(sizeX, sizeZ, hf.segX, hf.segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, hf.heights[i]);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainVersion, mapData.roads, mapData.terrain.size, mapData.terrain.sizeX, mapData.terrain.sizeZ]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  // Register rebuilt smooth terrain mesh with the wheel-raycast ColliderRegistry
  useEffect(() => registerDrivableMesh(terrainMeshRef.current, "terrain"), [geometry]);

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: "#8cc244",
      map: grassWebP.map,
      roughnessMap: grassWebP.roughnessMap,
      roughness: 0.94,
    });

    const cloudTimeUniform = { value: 0 };
    const isNightUniform = { value: 0 };
    mat.userData.cloudTimeUniform = cloudTimeUniform;
    mat.userData.isNightUniform = isNightUniform;

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCloudTime = cloudTimeUniform;
      shader.uniforms.uIsNight = isNightUniform;
      shader.vertexShader =
        `varying vec3 vMacroWorldPos;
        varying vec3 vTerrainWorldNormal;\n` +
        shader.vertexShader
          .replace(
            "#include <worldpos_vertex>",
            `#include <worldpos_vertex>
            vMacroWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
            vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
          );
      shader.fragmentShader =
        `varying vec3 vMacroWorldPos;
        varying vec3 vTerrainWorldNormal;
        uniform float uCloudTime;
        uniform float uIsNight;
        float macroHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float macroNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(macroHash(i), macroHash(i + vec2(1.0, 0.0)), u.x),
            mix(macroHash(i + vec2(0.0, 1.0)), macroHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }\n` +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
            vec2 mp = vMacroWorldPos.xz;
            float texDetail = clamp(dot(diffuseColor.rgb, vec3(0.333)) * 1.45, 0.88, 1.12);
            float nMacro = macroNoise(mp * 0.012) * 0.65 + macroNoise(mp * 0.03 + vec2(4.2, 1.7)) * 0.35;
            diffuseColor.rgb = mix(vec3(0.34, 0.68, 0.14), vec3(0.46, 0.78, 0.15), nMacro) * texDetail;`
          )
          .replace(
            "#include <lights_fragment_end>",
            `#include <lights_fragment_end>
            vec2 cPos = vMacroWorldPos.xz * 0.011 + vec2(uCloudTime * 0.018, uCloudTime * 0.008);
            float cn = macroNoise(cPos) * 0.65 + macroNoise(cPos * 2.1 + vec2(3.4, -1.9)) * 0.35;
            float cloudLit = smoothstep(0.36, 0.60, cn);

            float sunLum = dot(reflectedLight.directDiffuse, vec3(0.333));
            float realLit = smoothstep(0.05, 0.22, sunLum);
            float combinedLit = realLit * mix(0.32, 1.0, cloudLit);

            vec3 colCastShadow = vec3(0.012, 0.075, 0.056);   // linear ~ #1d4d42 cool emerald-teal shadow
            vec3 colCloudShade = vec3(0.021, 0.100, 0.037);   // linear ~ #285936 deep forest-green cloud shade
            vec3 colSunlit = vec3(0.285, 0.562, 0.068);       // warm painterly olive-lime matching grass base
            vec3 colSunCrest = vec3(0.520, 0.695, 0.125);     // warm golden-chartreuse sunlit crest

            // Fine multi-scale gouache brushstroke / stipple micro-detail (eliminates flat sheets!)
            float stippleA = macroNoise(vMacroWorldPos.xz * 0.22 + vec2(1.7, -3.4));
            float stippleB = macroNoise(vMacroWorldPos.xz * 0.68 + vec2(-5.2, 2.8));
            float brushMicro = (stippleA * 0.58 + stippleB * 0.42) * 0.24 + 0.88;
            float texBreak = clamp(macroNoise(vMacroWorldPos.xz * 0.045) * 0.22 + 0.89, 0.86, 1.14) * brushMicro;

            vec3 grassCol = mix(colCastShadow, colCloudShade, smoothstep(0.0, 0.42, realLit));
            grassCol = mix(grassCol, mix(colSunlit, colSunCrest, smoothstep(0.45, 0.85, cn)), combinedLit) * texBreak;

            // Smooth fragment-level grass -> mossy slate-olive cliff rock blend with crevice AO!
            float rockNoise = macroNoise(vMacroWorldPos.xz * 0.065) * 0.10 - 0.05;
            float grassMask = smoothstep(0.58, 0.84, vTerrainWorldNormal.y + rockNoise * 0.8);
            float creviceAO = smoothstep(0.42, 0.88, vTerrainWorldNormal.y) * 0.34 + 0.66;
            vec3 rockSun = vec3(0.078, 0.114, 0.094);   // linear ~ #4e5e56 mossy slate-olive sunlit
            vec3 rockShade = vec3(0.022, 0.042, 0.048); // linear ~ #283a3f shaded cliff crevice
            float rockStipple = clamp(0.76 + macroNoise(vMacroWorldPos.xz * 0.16) * 0.24 + stippleB * 0.18, 0.72, 1.18);
            vec3 rockCol = mix(rockShade, rockSun, combinedLit) * rockStipple * creviceAO;

            // Smooth coastal shoreline sand blend (y < 2.4m) with fine painted sand grain
            float sandMask = 1.0 - smoothstep(0.9, 2.4, vMacroWorldPos.y + rockNoise * 3.5);
            vec3 sandCol = mix(vec3(0.24, 0.28, 0.26), vec3(0.82, 0.68, 0.44), combinedLit) * clamp(0.90 + stippleB * 0.18, 0.88, 1.10);

            vec3 finalDay = mix(rockCol, grassCol, grassMask);
            finalDay = mix(finalDay, sandCol, sandMask * grassMask);
            // Soft AO darkening right along the grass-to-cliff transition seam
            finalDay *= 1.0 - (1.0 - abs(grassMask * 2.0 - 1.0)) * 0.16;

            float dayWeight = 1.0 - uIsNight;
            reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, finalDay, dayWeight);
            reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(0.0), dayWeight * 0.92);
            reflectedLight.directSpecular *= (1.0 - dayWeight * 0.85);`
          );
    };
    mat.customProgramCacheKey = () => "ghibli-smooth-terrain-v4";
    return mat;
  }, [grassWebP]);

  useEffect(() => {
    groundMatRef.current = material;
    return () => {
      groundMatRef.current = null;
      material.dispose();
    };
  }, [material]);

  useFrame((state, delta) => {
    const st = useBoatStore.getState();
    const raining = st.isRaining;
    const alpha = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    const targetGroundR = raining ? 0.5 : 0.94;
    const targetEnv = raining ? 0.95 : 0.6;

    const gm = groundMatRef.current;
    if (gm) {
      gm.roughness += (targetGroundR - gm.roughness) * alpha;
      gm.envMapIntensity += (targetEnv - gm.envMapIntensity) * alpha;
      if (gm.userData.cloudTimeUniform) {
        gm.userData.cloudTimeUniform.value = state.clock.elapsedTime;
      }
      if (gm.userData.isNightUniform) {
        gm.userData.isNightUniform.value = st.timeOfDay === "night" ? 1.0 : 0.0;
      }
    }
  });

  return (
    <mesh
      ref={terrainMeshRef}
      geometry={geometry}
      material={material}
      receiveShadow
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    />
  );
}
