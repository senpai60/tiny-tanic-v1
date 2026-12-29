import { Component, Suspense, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { useGLTF, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import { IS_MOBILE_GPU } from "../../utils/device";
import type { TreeInstanceItem } from "./InstancedGLBForest";

export const GHIBLI_GREEN_GLB = "/models/tree_ghibli_green.glb";
export const GHIBLI_SAKURA_GLB = "/models/tree_ghibli_sakura.glb";
export const GHIBLI_GREEN_LOD_TEX = "/textures/tree_lod_green.webp";
export const GHIBLI_SAKURA_LOD_TEX = "/textures/tree_lod_sakura.webp";

const CLOSE_LOD_DIST = IS_MOBILE_GPU ? 68 : 85;
const FAR_LOD_DIST = IS_MOBILE_GPU ? 340 : 480;
const CLOSE_SQ = CLOSE_LOD_DIST * CLOSE_LOD_DIST;
const FAR_SQ = FAR_LOD_DIST * FAR_LOD_DIST;
const MAX_CLOSE_GREEN = IS_MOBILE_GPU ? 180 : 280;
const MAX_CLOSE_SAKURA = IS_MOBILE_GPU ? 90 : 140;

class LODErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

interface GouachePalette {
  lit: string;
  mid: string;
  shadow: string;
  bark: string;
}

const GREEN_PALETTE: GouachePalette = {
  lit: "#a8d86b",    // Sunlit gouache lime
  mid: "#52915f",    // Sage midtone
  shadow: "#183e4f", // Deep cool blue-teal shadow
  bark: "#26333a",
};

const SAKURA_PALETTE: GouachePalette = {
  lit: "#ffdfe9",    // Crisp pastel sakura blossom (no pure-white blowout)
  mid: "#f09bb6",    // Soft rose midtone
  shadow: "#7d517a", // Cool dusty lavender-rose shadow
  bark: "#3b2c34",
};

interface ExtractedHeroPart {
  key: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  isFoliage: boolean;
}

const SHARED_LOD_WIND = { value: 0 };
const SHARED_LOD_SUN_DIR = { value: new THREE.Vector3(-68, 48, 34).normalize() };
const SHARED_LOD_IS_NIGHT = { value: 0 };

function createTreeShadowDiscTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.49
    );
    grad.addColorStop(0, "rgba(28, 88, 72, 0.92)");
    grad.addColorStop(0.55, "rgba(28, 88, 72, 0.56)");
    grad.addColorStop(1, "rgba(28, 88, 72, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function buildGouacheHeroMaterial(
  src: THREE.Material,
  isFoliage: boolean,
  palette: GouachePalette,
  cacheKey: string
): THREE.MeshStandardMaterial {
  const std = src.clone() as THREE.MeshStandardMaterial;
  std.roughness = isFoliage ? 0.92 : 0.95;
  std.metalness = 0.0;
  std.envMapIntensity = 0.0;

  if (isFoliage) {
    // Crisp feathery gouache brushstroke cutout (alphaTest 0.56 + sky-peeking edge dabs)
    std.alphaTest = 0.56;
    std.transparent = false;
    std.depthWrite = true;
    std.side = THREE.DoubleSide;
    std.color.set("#ffffff");

    std.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = SHARED_LOD_WIND;
      shader.uniforms.uSunDir = SHARED_LOD_SUN_DIR;
      shader.uniforms.uIsNight = SHARED_LOD_IS_NIGHT;
      shader.uniforms.uColLit = { value: new THREE.Color(palette.lit) };
      shader.uniforms.uColMid = { value: new THREE.Color(palette.mid) };
      shader.uniforms.uColShadow = { value: new THREE.Color(palette.shadow) };

      shader.vertexShader =
        `uniform float uWindTime;
        varying vec3 vGouacheWorldN;
        varying vec3 vGouacheLocalPos;\n` +
        shader.vertexShader
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            float hMask = clamp((position.y - 1.5) * 0.14, 0.0, 1.0);
            float ph = uWindTime * 1.45 + instanceMatrix[3][0] * 0.17 + instanceMatrix[3][2] * 0.13;
            transformed.x += sin(ph) * 0.12 * hMask;
            transformed.z += cos(ph * 0.82) * 0.08 * hMask;
            vGouacheLocalPos = position;`
          )
          .replace(
            "#include <worldpos_vertex>",
            `#include <worldpos_vertex>
            vec3 localN = normalize(objectNormal);
            mat3 instRot = mat3(instanceMatrix);
            vGouacheWorldN = normalize(instRot * localN);`
          );

      shader.fragmentShader =
        `uniform vec3 uSunDir;
        uniform float uIsNight;
        uniform vec3 uColLit;
        uniform vec3 uColMid;
        uniform vec3 uColShadow;
        varying vec3 vGouacheWorldN;
        varying vec3 vGouacheLocalPos;
        float dabHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }\n` +
        shader.fragmentShader
          .replace(
            "#include <alphatest_fragment>",
            `// Crisp feathery gouache brush-dab edge breakup (dialed back at night for clean anime silhouettes!)
            float dab = dabHash(floor(vGouacheLocalPos.xy * 14.5 + vGouacheLocalPos.z * 9.0));
            diffuseColor.a -= (1.0 - smoothstep(0.56, 0.92, diffuseColor.a)) * dab * (0.26 * (1.0 - uIsNight * 0.78));
            if (uIsNight > 0.35) {
              diffuseColor.a = smoothstep(0.46, 0.62, diffuseColor.a);
            }
            #include <alphatest_fragment>`
          )
          .replace(
            "#include <lights_fragment_end>",
            `#include <lights_fragment_end>
            // Smooth spherical dome 3-band gouache cel shading matching Kazuo Oga reference!
            // Add subtle upward crown lift so back-lit meadow trees stay vibrant green/sage
            // instead of falling into 85% dull slate-grey shadow (#183e4f).
            float ndl = dot(normalize(vGouacheWorldN), normalize(uSunDir)) * 0.5 + 0.5;
            float crownLift = clamp((vGouacheLocalPos.y - 2.6) * 0.036, 0.0, 0.20);
            float texVal = clamp(dot(diffuseColor.rgb, vec3(0.333)) * 0.30 - 0.12, -0.10, 0.12);
            float bandVal = clamp(ndl * 0.80 + crownLift + texVal, 0.0, 1.0);

            float sMid = smoothstep(0.24, 0.35, bandVal);
            float sLit = smoothstep(0.60, 0.72, bandVal);
            vec3 celCol = mix(uColShadow, uColMid, sMid);
            celCol = mix(celCol, uColLit, sLit);

            float dayWeight = 1.0 - uIsNight;
            reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, celCol, dayWeight);
            reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(0.0), dayWeight * 0.96);
            reflectedLight.directSpecular *= (1.0 - dayWeight);`
          );
    };
    std.customProgramCacheKey = () => `${cacheKey}-dab-v4`;
  } else {
    std.color.set(palette.bark);
  }
  std.needsUpdate = true;
  return std;
}

function useExtractedHeroParts(
  modelPath: string,
  targetHeight: number,
  palette: GouachePalette,
  cachePrefix: string
): ExtractedHeroPart[] {
  const gltf = useGLTF(modelPath, true);
  const parts = useMemo(() => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    bounds.getSize(size);
    bounds.getCenter(center);

    const normScale = targetHeight / Math.max(0.01, size.y);
    const normMatrix = new THREE.Matrix4().compose(
      new THREE.Vector3(
        -center.x * normScale,
        -bounds.min.y * normScale,
        -center.z * normScale
      ),
      new THREE.Quaternion(),
      new THREE.Vector3(normScale, normScale, normScale)
    );

    const list: ExtractedHeroPart[] = [];
    let idx = 0;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const baseMat = rawMats[0];
      if (!baseMat) return;

      const label = `${obj.name} ${baseMat.name}`.toLowerCase();
      const isFoliage =
        !label.includes("trunk") &&
        !label.includes("bark") &&
        !label.includes("stem") &&
        !label.includes("wood");

      const baked = obj.geometry.clone();
      baked.applyMatrix4(new THREE.Matrix4().multiplyMatrices(normMatrix, obj.matrixWorld));
      baked.computeBoundingSphere();

      const mat = buildGouacheHeroMaterial(
        baseMat,
        isFoliage,
        palette,
        `${cachePrefix}-${isFoliage ? "foliage" : "bark"}-v1`
      );
      list.push({
        key: `${cachePrefix}-${idx++}`,
        geometry: baked,
        material: mat,
        isFoliage,
      });
    });
    return list;
  }, [gltf.scene, targetHeight, palette, cachePrefix]);

  useEffect(() => {
    return () => {
      for (const p of parts) {
        p.geometry.dispose();
        p.material.dispose();
      }
    };
  }, [parts]);

  return parts;
}

/**
 * Cylindrical Y-axis camera-facing InstancedMesh billboard shader for 1,500–2,200 far painted trees.
 * Directly re-grades canopy luma onto the exact close-tree 3-tone gouache palette so mid-distance
 * billboards never look greyish or washed out compared to hero 3D trees!
 */
function buildBillboardMaterial(
  tex: THREE.Texture,
  palette: GouachePalette
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: tex },
      uColLit: { value: new THREE.Color(palette.lit) },
      uColMid: { value: new THREE.Color(palette.mid) },
      uColShadow: { value: new THREE.Color(palette.shadow) },
      uHazeColor: { value: new THREE.Color("#6498d4") },
      uIsNight: { value: 0 },
      uFarDist: { value: FAR_LOD_DIST },
      uHazeStart: { value: 195.0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vCamDist;

      void main() {
        // Instance center & scale extracted directly from instanceMatrix (1 draw call!)
        vec3 center = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
        float sy = length(vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]));

        // Cylindrical Y-axis billboard facing camera horizontally
        vec2 toCam = cameraPosition.xz - center.xz;
        float dist = length(toCam);
        vec2 fwd = dist > 0.001 ? toCam / dist : vec2(0.0, 1.0);
        vec3 right = vec3(fwd.y, 0.0, -fwd.x);

        // Gentle breeze lean at top of sprite
        float sway = sin(uTime * 1.1 + center.x * 0.07 + center.z * 0.05) * 0.25 * uv.y;
        vec3 worldPos = center + right * (position.x * sx + sway) + vec3(0.0, position.y * sy, 0.0);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        vUv = uv;
        vCamDist = dist;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uColLit;
      uniform vec3 uColMid;
      uniform vec3 uColShadow;
      uniform vec3 uHazeColor;
      uniform float uIsNight;
      uniform float uFarDist;
      uniform float uHazeStart;
      varying vec2 vUv;
      varying float vCamDist;

      void main() {
        vec4 col = texture2D(uMap, vUv);
        if (col.a < 0.48) discard;

        // Re-map baked sprite colors directly onto the exact vibrant 3-tone gouache palette!
        float lum = dot(col.rgb, vec3(0.299, 0.587, 0.114));
        vec3 canopyCol = mix(uColShadow, uColMid, smoothstep(0.06, 0.14, lum));
        canopyCol = mix(canopyCol, uColLit, smoothstep(0.26, 0.42, lum));
        // Preserve dark trunk tone cleanly below canopy (vUv.y < 0.26)
        vec3 matched = mix(col.rgb, canopyCol, smoothstep(0.18, 0.28, vUv.y));

        // Subtle atmospheric haze ONLY at far distance (mid-range stays vibrant & matched!)
        float haze = smoothstep(uHazeStart, uFarDist * 0.98, vCamDist) * 0.36;
        vec3 hazeCol = mix(uHazeColor, vec3(0.09, 0.18, 0.34), uIsNight);
        vec3 tint = mix(matched, matched * vec3(0.32, 0.42, 0.58), uIsNight);
        vec3 finalCol = mix(tint, hazeCol, haze);

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

function createBillboardQuadGeometry(width: number, height: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(width, height, 1, 1);
  // Shift bottom of trunk cleanly to y = 0
  g.translate(0, height * 0.46, 0);
  return g;
}

function GhibliLODForestInner({
  greenTrees,
  sakuraTrees,
  backdropTrees = [],
}: {
  greenTrees: TreeInstanceItem[];
  sakuraTrees: TreeInstanceItem[];
  backdropTrees?: TreeInstanceItem[];
}) {
  const greenParts = useExtractedHeroParts(GHIBLI_GREEN_GLB, 14.5, GREEN_PALETTE, "ghibli-green");
  const sakuraParts = useExtractedHeroParts(GHIBLI_SAKURA_GLB, 11.4, SAKURA_PALETTE, "ghibli-sakura");

  const [rawGreenTex, rawSakuraTex] = useTexture([GHIBLI_GREEN_LOD_TEX, GHIBLI_SAKURA_LOD_TEX]);

  const { greenLodTex, sakuraLodTex } = useMemo(() => {
    const gt = rawGreenTex.clone();
    gt.colorSpace = THREE.SRGBColorSpace;
    gt.anisotropy = 4;
    gt.needsUpdate = true;

    const st = rawSakuraTex.clone();
    st.colorSpace = THREE.SRGBColorSpace;
    st.anisotropy = 4;
    st.needsUpdate = true;

    return { greenLodTex: gt, sakuraLodTex: st };
  }, [rawGreenTex, rawSakuraTex]);

  const greenBillboardMat = useMemo(
    () => buildBillboardMaterial(greenLodTex, GREEN_PALETTE),
    [greenLodTex]
  );
  const sakuraBillboardMat = useMemo(
    () => buildBillboardMaterial(sakuraLodTex, SAKURA_PALETTE),
    [sakuraLodTex]
  );
  const greenBillboardGeo = useMemo(() => createBillboardQuadGeometry(16.0, 16.0), []);
  const sakuraBillboardGeo = useMemo(() => createBillboardQuadGeometry(14.0, 14.0), []);

  // Soft cool-teal ground shadow discs for distant hill trees (>75m) so zero trees look floating!
  const shadowDiscTex = useMemo(() => createTreeShadowDiscTexture(), []);
  const shadowDiscGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(11.5, 11.5);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const shadowDiscMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: shadowDiscTex,
        color: "#1c5848",
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    [shadowDiscTex]
  );

  const greenMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const sakuraMatRef = useRef<THREE.ShaderMaterial | null>(null);

  useEffect(() => {
    greenMatRef.current = greenBillboardMat;
    sakuraMatRef.current = sakuraBillboardMat;
    return () => {
      greenMatRef.current = null;
      sakuraMatRef.current = null;
      greenBillboardMat.dispose();
      sakuraBillboardMat.dispose();
      greenBillboardGeo.dispose();
      sakuraBillboardGeo.dispose();
      greenLodTex.dispose();
      sakuraLodTex.dispose();
      shadowDiscGeo.dispose();
      shadowDiscMat.dispose();
      shadowDiscTex.dispose();
    };
  }, [
    greenBillboardMat,
    sakuraBillboardMat,
    greenBillboardGeo,
    sakuraBillboardGeo,
    greenLodTex,
    sakuraLodTex,
    shadowDiscGeo,
    shadowDiscMat,
    shadowDiscTex,
  ]);

  const closeGreenRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const closeSakuraRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const farGreenRef = useRef<THREE.InstancedMesh>(null);
  const farSakuraRef = useRef<THREE.InstancedMesh>(null);
  const backdropRef = useRef<THREE.InstancedMesh>(null);
  const farShadowDiscRef = useRef<THREE.InstancedMesh>(null);

  const dummyRef = useRef(new THREE.Object3D());
  const shadowDummyRef = useRef(new THREE.Object3D());
  const lastUpdatePosRef = useRef(new THREE.Vector3(99999, 0, 99999));
  const timerRef = useRef(1.0);

  const bucketGroup = (
    items: TreeInstanceItem[],
    px: number,
    pz: number,
    maxClose: number,
    closeMeshes: (THREE.InstancedMesh | null)[],
    farMesh: THREE.InstancedMesh | null,
    dummy: THREE.Object3D,
    shadowDiscMesh: THREE.InstancedMesh | null,
    shadowOffset: number
  ): number => {
    let closeCount = 0;
    let farCount = 0;
    let discWritten = shadowOffset;
    const sDummy = shadowDummyRef.current;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const dx = it.x - px;
      const dz = it.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 > FAR_SQ) continue;

      dummy.position.set(it.x, it.y ?? 0, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.setScalar(it.scale);
      dummy.updateMatrix();

      if (d2 <= CLOSE_SQ && closeCount < maxClose) {
        for (let pi = 0; pi < closeMeshes.length; pi++) {
          const cm = closeMeshes[pi];
          if (cm) cm.setMatrixAt(closeCount, dummy.matrix);
        }
        closeCount++;
      } else if (farMesh) {
        farMesh.setMatrixAt(farCount, dummy.matrix);
        farCount++;
        if (shadowDiscMesh) {
          // Offset slightly away from sun so distant canopy shadows read naturally on hillsides
          sDummy.position.set(it.x - 1.6 * it.scale, (it.y ?? 0) + 0.35, it.z + 1.8 * it.scale);
          sDummy.rotation.set(0, 0, 0);
          sDummy.scale.set(it.scale, 1, it.scale);
          sDummy.updateMatrix();
          shadowDiscMesh.setMatrixAt(discWritten++, sDummy.matrix);
        }
      }
    }

    for (let pi = 0; pi < closeMeshes.length; pi++) {
      const cm = closeMeshes[pi];
      if (!cm) continue;
      cm.count = closeCount;
      cm.instanceMatrix.needsUpdate = true;
    }
    if (farMesh) {
      farMesh.count = farCount;
      farMesh.instanceMatrix.needsUpdate = true;
    }
    return discWritten;
  };

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const st = useBoatStore.getState();

    SHARED_LOD_WIND.value = t;
    const isNight = st.timeOfDay === "night" ? 1.0 : 0.0;
    SHARED_LOD_IS_NIGHT.value = isNight;
    if (st.timeOfDay === "sunset") {
      SHARED_LOD_SUN_DIR.value.set(64, 34, -88).normalize();
    } else if (st.timeOfDay === "night") {
      SHARED_LOD_SUN_DIR.value.set(-28, 40, -90).normalize();
    } else {
      SHARED_LOD_SUN_DIR.value.set(-68, 48, 34).normalize();
    }

    const gMat = greenMatRef.current;
    const sMat = sakuraMatRef.current;
    if (gMat) {
      gMat.uniforms.uTime.value = t;
      gMat.uniforms.uIsNight.value = isNight;
    }
    if (sMat) {
      sMat.uniforms.uTime.value = t;
      sMat.uniforms.uIsNight.value = isNight;
    }

    // Throttle distance bucketing to ~3Hz or >6m travel (zero frame hitches!)
    const inCar = st.hubMode !== "ROAMING";
    const px = inCar ? carPhysics.x : hubPlayerState.x;
    const pz = inCar ? carPhysics.z : hubPlayerState.z;
    timerRef.current += dt;
    const movedSq =
      (px - lastUpdatePosRef.current.x) ** 2 + (pz - lastUpdatePosRef.current.z) ** 2;

    if (timerRef.current > 0.32 || movedSq > 36) {
      timerRef.current = 0;
      lastUpdatePosRef.current.set(px, 0, pz);
      const dummy = dummyRef.current;
      const sd = farShadowDiscRef.current;
      let discCount = bucketGroup(
        greenTrees,
        px,
        pz,
        MAX_CLOSE_GREEN,
        closeGreenRefs.current,
        farGreenRef.current,
        dummy,
        sd,
        0
      );
      discCount = bucketGroup(
        sakuraTrees,
        px,
        pz,
        MAX_CLOSE_SAKURA,
        closeSakuraRefs.current,
        farSakuraRef.current,
        dummy,
        sd,
        discCount
      );
      if (sd) {
        sd.count = discCount;
        sd.instanceMatrix.needsUpdate = true;
      }
    }
  });

  // Ensure initial rebucketing whenever tree arrays change (e.g. World Editor edits)
  useEffect(() => {
    lastUpdatePosRef.current.set(99999, 0, 99999);
    timerRef.current = 1.0;
  }, [greenTrees, sakuraTrees]);

  // Populate static 1-draw-call painted forest wall on mountain slopes directly behind Pinehaven Town
  useEffect(() => {
    const im = backdropRef.current;
    if (!im || backdropTrees.length === 0) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < backdropTrees.length; i++) {
      const it = backdropTrees[i];
      dummy.position.set(it.x, it.y ?? 0, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.setScalar(it.scale);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.count = backdropTrees.length;
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }, [backdropTrees]);

  return (
    <group>
      {/* CLOSE TIER (0m - 85m): Hero gouache foliage-card GLBs with 3-band cel shader & cast shadows */}
      {greenParts.map((part, i) => (
        <instancedMesh
          key={part.key}
          ref={(el) => {
            closeGreenRefs.current[i] = el;
          }}
          args={[part.geometry, part.material, MAX_CLOSE_GREEN]}
          castShadow
          receiveShadow={false}
          frustumCulled={false}
        />
      ))}
      {sakuraParts.map((part, i) => (
        <instancedMesh
          key={part.key}
          ref={(el) => {
            closeSakuraRefs.current[i] = el;
          }}
          args={[part.geometry, part.material, MAX_CLOSE_SAKURA]}
          castShadow
          receiveShadow={false}
          frustumCulled={false}
        />
      ))}

      {/* FAR TIER (85m - 480m): 1,500-2,200 cylindrical Y-axis camera-facing painted billboard sprites */}
      {greenTrees.length > 0 && (
        <instancedMesh
          ref={farGreenRef}
          args={[greenBillboardGeo, greenBillboardMat, greenTrees.length]}
          frustumCulled={false}
        />
      )}
      {sakuraTrees.length > 0 && (
        <instancedMesh
          ref={farSakuraRef}
          args={[sakuraBillboardGeo, sakuraBillboardMat, sakuraTrees.length]}
          frustumCulled={false}
        />
      )}
      {/* FAR TIER SHADOW DISCS (>75m): Ground every distant hill tree in cool teal (#1c5848) */}
      {greenTrees.length + sakuraTrees.length > 0 && (
        <instancedMesh
          ref={farShadowDiscRef}
          args={[shadowDiscGeo, shadowDiscMat, greenTrees.length + sakuraTrees.length]}
          frustumCulled={false}
          renderOrder={1}
        />
      )}
      {/* DENSE TOWN-BACKDROP MOUNTAIN FOREST WALL (1 single draw call!) */}
      {backdropTrees.length > 0 && (
        <instancedMesh
          ref={backdropRef}
          args={[greenBillboardGeo, greenBillboardMat, backdropTrees.length]}
          frustumCulled={false}
        />
      )}
    </group>
  );
}

/**
 * Pass 2 — 2-Tier LOD Kazuo Oga / Studio Ghibli Painted Gouache Forest:
 *   - Close Tier (0m–85m): tree_ghibli_green.glb + tree_ghibli_sakura.glb
 *   - Far Tier (85m–480m): tree_lod_green.webp + tree_lod_sakura.webp cylindrical billboards
 *   - Backdrop Wall: dense painted green billboards blanketing hills directly behind town
 */
export default function GhibliLODForest({
  greenTrees,
  sakuraTrees,
  backdropTrees = [],
}: {
  greenTrees: TreeInstanceItem[];
  sakuraTrees: TreeInstanceItem[];
  backdropTrees?: TreeInstanceItem[];
}) {
  return (
    <LODErrorBoundary>
      <Suspense fallback={null}>
        <GhibliLODForestInner
          greenTrees={greenTrees}
          sakuraTrees={sakuraTrees}
          backdropTrees={backdropTrees}
        />
      </Suspense>
    </LODErrorBoundary>
  );
}

useGLTF.preload(GHIBLI_GREEN_GLB, true);
useGLTF.preload(GHIBLI_SAKURA_GLB, true);
useTexture.preload(GHIBLI_GREEN_LOD_TEX);
useTexture.preload(GHIBLI_SAKURA_LOD_TEX);
