import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useBoatStore } from "../../store/useBoatStore";

const BOX_W = 32;
const BOX_H = 22;
const BOX_D = 32;

/**
 * Zero-lag camera-following rain system rendered in a SINGLE InstancedMesh draw call!
 * Recycles streaks modulo a 32x22x32 bounding box centered around the camera.
 */
export default function RainSystem() {
  const isRaining = useBoatStore((state) => state.isRaining);
  const quality = useBoatStore((state) => state.graphicsQuality);
  const count = quality === "lite" ? 300 : 600;

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const { camera } = useThree();

  const drops = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const r1 = Math.sin(i * 12.9898) * 43758.5453;
        const r2 = Math.sin(i * 78.233) * 43758.5453;
        const r3 = Math.sin(i * 39.425) * 43758.5453;
        return {
          ox: (r1 - Math.floor(r1) - 0.5) * BOX_W,
          oy: (r2 - Math.floor(r2)) * BOX_H,
          oz: (r3 - Math.floor(r3) - 0.5) * BOX_D,
          speed: 19 + (i % 7) * 1.4,
        };
      }),
    [count]
  );

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    const im = meshRef.current;
    if (!im || !isRaining) return;
    const t = state.clock.elapsedTime;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;

    for (let i = 0; i < count; i++) {
      const d = drops[i];
      const oy = (((d.oy - t * d.speed) % BOX_H) + BOX_H) % BOX_H;
      const ox = (((d.ox - t * 1.8 + BOX_W / 2) % BOX_W) + BOX_W) % BOX_W - BOX_W / 2;

      dummy.position.set(cx + ox, Math.max(0.2, cy - 6 + oy), cz + d.oz);
      dummy.rotation.set(0, 0, -0.09);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
  });

  if (!isRaining) return null;

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} frustumCulled={false}>
      <boxGeometry args={[0.025, 0.72, 0.025]} />
      <meshBasicMaterial
        color="#cbd5e1"
        transparent
        opacity={0.38}
        depthWrite={false}
      />
    </instancedMesh>
  );
}
