import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import {
  useGroundPBR,
  useRockPBR,
  useSandPBR,
} from "../hooks/usePBRTextures";
import { useBoatStore } from "../store/useBoatStore";
import { useForestMapStore } from "../store/useForestMapStore";
import { getTerrainDims } from "./terrainUtils";

/**
 * 3-Material painted anime .webp heightmap terrain:
 *   - Group 0: grass_painted_diff + grass_painted_rough (hills & meadows)
 *   - Group 1: rock_anime_diff (cliffs, normal.y < 0.78)
 *   - Group 2: sand_anime_diff (beaches, harbor shore & riverbeds, y < 2.2)
 * Zero normal maps, crisp mobile/iPhone WebGL performance.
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
  const rockWebP = useRockPBR(36, 24);
  const sandWebP = useSandPBR(42, 28);

  const groundMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rockMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const sandMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const geometry = useMemo(() => {
    const { heights } = mapData.terrain;
    const { sizeX, sizeZ, segmentsX, segmentsZ } = getTerrainDims(mapData);
    const geo = new THREE.PlaneGeometry(sizeX, sizeZ, segmentsX, segmentsZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, heights[i] ?? 0);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    const idxAttr = geo.index;
    const norAttr = geo.attributes.normal as THREE.BufferAttribute;
    if (idxAttr) {
      const groundIdx: number[] = [];
      const rockIdx: number[] = [];
      const sandIdx: number[] = [];
      for (let i = 0; i < idxAttr.count; i += 3) {
        const a = idxAttr.getX(i);
        const b = idxAttr.getX(i + 1);
        const c = idxAttr.getX(i + 2);
        const avgNy = (norAttr.getY(a) + norAttr.getY(b) + norAttr.getY(c)) / 3;
        const avgY = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
        if (avgNy < 0.78) {
          rockIdx.push(a, b, c);
        } else if (avgY < 2.2) {
          sandIdx.push(a, b, c);
        } else {
          groundIdx.push(a, b, c);
        }
      }
      const merged = new Uint32Array(
        groundIdx.length + rockIdx.length + sandIdx.length
      );
      merged.set(groundIdx, 0);
      merged.set(rockIdx, groundIdx.length);
      merged.set(sandIdx, groundIdx.length + rockIdx.length);
      geo.setIndex(new THREE.BufferAttribute(merged, 1));
      geo.clearGroups();
      geo.addGroup(0, groundIdx.length, 0);
      geo.addGroup(groundIdx.length, rockIdx.length, 1);
      geo.addGroup(groundIdx.length + rockIdx.length, sandIdx.length, 2);
    }

    geo.computeBoundingSphere();
    return geo;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainVersion, mapData.terrain.size, mapData.terrain.sizeX, mapData.terrain.sizeZ]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const materials = useMemo(() => {
    const gMat = new THREE.MeshStandardMaterial({
      color: "#8cc244", // Matched smoothly to painterly olive-lime sunlit grass base
      map: grassWebP.map,
      roughnessMap: grassWebP.roughnessMap,
      roughness: 0.94,
    });
    // Pass 2 Kazuo Oga / Ghibli meadow shading:
    //   - Sunlit albedo strictly matched to #a4d94c / #a8dc50
    //   - Broad slow-drifting soft cloud shadow patches (#a8dc50 -> #337d52)
    //   - Cast tree shadows shift to deep cool emerald-teal (#1d5d46 -> #2b784e), NEVER grey!
    const cloudTimeUniform = { value: 0 };
    const isNightUniform = { value: 0 };
    gMat.userData.cloudTimeUniform = cloudTimeUniform;
    gMat.userData.isNightUniform = isNightUniform;

    gMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCloudTime = cloudTimeUniform;
      shader.uniforms.uIsNight = isNightUniform;
      shader.vertexShader =
        `varying vec3 vMacroWorldPos;\n` +
        shader.vertexShader.replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
          vMacroWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );
      shader.fragmentShader =
        `varying vec3 vMacroWorldPos;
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
        shader.fragmentShader.replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          vec2 mp = vMacroWorldPos.xz;
          // Preserve subtle painted brushwork while aligning sunlit tint tightly to #a4d94c
          float texDetail = clamp(dot(diffuseColor.rgb, vec3(0.333)) * 1.45, 0.88, 1.12);
          float nMacro = macroNoise(mp * 0.012) * 0.65 + macroNoise(mp * 0.03 + vec2(4.2, 1.7)) * 0.35;
          diffuseColor.rgb = mix(vec3(0.34, 0.68, 0.14), vec3(0.46, 0.78, 0.15), nMacro) * texDetail;`
        ).replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          // Slow-drifting broad painterly cloud shadow bands across the meadow
          vec2 cPos = vMacroWorldPos.xz * 0.011 + vec2(uCloudTime * 0.018, uCloudTime * 0.008);
          float cn = macroNoise(cPos) * 0.65 + macroNoise(cPos * 2.1 + vec2(3.4, -1.9)) * 0.35;
          float cloudLit = smoothstep(0.36, 0.60, cn);

          // Convert real Three.js direct shadow illumination into deep cool emerald-teal vs luminous sunlit lime
          float sunLum = dot(reflectedLight.directDiffuse, vec3(0.333));
          float realLit = smoothstep(0.05, 0.22, sunLum);
          float combinedLit = realLit * mix(0.32, 1.0, cloudLit);

          vec3 colCastShadow = vec3(0.012, 0.075, 0.056);   // linear ~ #1d4d42 cool emerald-teal shadow
          vec3 colCloudShade = vec3(0.021, 0.100, 0.037);   // linear ~ #285936 deep forest-green cloud shade
          vec3 colSunlit = vec3(0.285, 0.562, 0.068);       // warm painterly olive-lime matching grass base!
          vec3 colSunCrest = vec3(0.520, 0.695, 0.125);     // warm golden-chartreuse sunlit crest

          float texBreak = clamp(macroNoise(vMacroWorldPos.xz * 0.045) * 0.22 + 0.89, 0.88, 1.12);
          vec3 ghibliLit = mix(colCastShadow, colCloudShade, smoothstep(0.0, 0.42, realLit));
          ghibliLit = mix(ghibliLit, mix(colSunlit, colSunCrest, smoothstep(0.45, 0.85, cn)), combinedLit) * texBreak;

          // Keep night mood respectful while giving day/sunset exact Kazuo Oga contrast!
          float dayWeight = 1.0 - uIsNight;
          reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, ghibliLit, dayWeight);
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(0.0), dayWeight * 0.92);
          reflectedLight.directSpecular *= (1.0 - dayWeight * 0.85);`
        );
    };
    gMat.customProgramCacheKey = () => "ghibli-velvet-terrain-v2";

    const rMat = new THREE.MeshStandardMaterial({
      color: "#ded6ce",
      map: rockWebP.map,
      roughness: 0.94,
    });
    const sMat = new THREE.MeshStandardMaterial({
      color: "#fff3d6",
      map: sandWebP.map,
      roughness: 0.9,
    });
    return [gMat, rMat, sMat];
  }, [grassWebP, rockWebP, sandWebP]);

  useEffect(() => {
    groundMatRef.current = materials[0];
    rockMatRef.current = materials[1];
    sandMatRef.current = materials[2];
    return () => {
      materials[0].dispose();
      materials[1].dispose();
      materials[2].dispose();
    };
  }, [materials]);

  useFrame((state, delta) => {
    const st = useBoatStore.getState();
    const raining = st.isRaining;
    const alpha = 1 - Math.exp(-3.0 * Math.min(delta, 0.05));
    const targetGroundR = raining ? 0.5 : 0.94;
    const targetRockR = raining ? 0.52 : 0.94;
    const targetSandR = raining ? 0.48 : 0.9;
    const targetEnv = raining ? 0.95 : 0.6;

    const gm = groundMatRef.current;
    const rm = rockMatRef.current;
    const sm = sandMatRef.current;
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
    if (rm) {
      rm.roughness += (targetRockR - rm.roughness) * alpha;
      rm.envMapIntensity += (targetEnv - rm.envMapIntensity) * alpha;
    }
    if (sm) {
      sm.roughness += (targetSandR - sm.roughness) * alpha;
      sm.envMapIntensity += (targetEnv - sm.envMapIntensity) * alpha;
    }
  });

  return (
    <mesh
      geometry={geometry}
      material={materials}
      receiveShadow
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    />
  );
}
