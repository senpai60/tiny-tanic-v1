import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useBoatStore } from "../../store/useBoatStore";

/**
 * Glowing floating paper sky lanterns around the Hidden Waterfall Finale cove.
 * Uses a SINGLE InstancedMesh with toneMapped: false emissive material so <Bloom>
 * paints rich warm halos with ZERO per-lantern lights (+1 soft cove pointLight).
 */
export default function SkyLanterns() {
  const active = useBoatStore(
    (state) =>
      state.gamePhase === "RIVER_VOYAGE" &&
      (state.lanternsActive || state.currentChunkIndex >= 7)
  );
  const quality = useBoatStore((state) => state.graphicsQuality);
  const count = quality === "lite" ? 45 : 70;

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const seeds = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const a = Math.sin(i * 19.37) * 43758.5453;
        const b = Math.sin(i * 47.11) * 43758.5453;
        const c = Math.sin(i * 83.29) * 43758.5453;
        const r1 = a - Math.floor(a);
        const r2 = b - Math.floor(b);
        const r3 = c - Math.floor(c);
        return {
          x: (r1 - 0.5) * 44,
          z: -18 - r2 * 44,
          baseY: r3 * 36,
          riseSpeed: 0.65 + (i % 5) * 0.16,
          swayPhase: r1 * Math.PI * 2,
          scale: 0.72 + r3 * 0.52,
        };
      }),
    [count]
  );

  useFrame((state) => {
    const im = meshRef.current;
    if (!im || !active) return;
    const t = state.clock.elapsedTime;

    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      const y = 1.5 + ((s.baseY + t * s.riseSpeed) % 40.5);
      const swayX = Math.sin(t * 0.65 + s.swayPhase) * 1.4;
      const swayZ = Math.cos(t * 0.52 + s.swayPhase) * 1.1;

      dummy.position.set(s.x + swayX, y, s.z + swayZ);
      dummy.rotation.set(
        Math.sin(t * 0.8 + s.swayPhase) * 0.08,
        t * 0.25 + s.swayPhase,
        Math.cos(t * 0.7 + s.swayPhase) * 0.08
      );
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
  });

  if (!active) return null;

  return (
    <group>
      <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
        <cylinderGeometry args={[0.28, 0.2, 0.56, 8]} />
        <meshStandardMaterial
          color="#ffe6b0"
          emissive="#ff9d3b"
          emissiveIntensity={2.4}
          toneMapped={false}
          roughness={0.6}
        />
      </instancedMesh>
      {/* Single warm soft glow lighting the waterfall cove water & boat */}
      <pointLight
        position={[0, 12, -32]}
        color="#ffaa4c"
        intensity={26}
        distance={68}
        decay={2}
      />
    </group>
  );
}
