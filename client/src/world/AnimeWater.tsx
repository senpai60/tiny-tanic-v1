import { DEFAULT_SUN_POS, useAnimeWaterMaterial } from "./useAnimeWaterMaterial";

/**
 * Stylized Anime Ocean Surface for HUB_FOREST (replaces flat cyan rectangle).
 */
export function AnimeWaterOcean({
  sunPos = DEFAULT_SUN_POS,
}: {
  sunPos?: [number, number, number];
}) {
  const mat = useAnimeWaterMaterial(false, sunPos);
  return (
    <mesh position={[0, -0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mat}>
      <planeGeometry args={[3600, 3600]} />
    </mesh>
  );
}
