import { useEffect, useMemo, useRef } from "react";
import { LANDMARKS, ROAD_SAMPLES } from "../../config/forestConfig";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

const MAP_SIZE = 132;
const WORLD_SPAN = 920; // Maps x/z (-460..+460) neatly inside radar

function toSvg(x: number, z: number): [number, number] {
  const px = ((x + WORLD_SPAN / 2) / WORLD_SPAN) * MAP_SIZE;
  const py = ((z + WORLD_SPAN / 2) / WORLD_SPAN) * MAP_SIZE;
  return [px, py];
}

/**
 * Compact Forza Horizon–style circular island radar mini-map for HUB_FOREST.
 * Updates live player/car arrow directly via DOM SVG transform (zero React re-renders!).
 */
export default function ForzaMiniMap() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const boatReadyAtDock = useBoatStore((state) => state.boatReadyAtDock);
  const arrowRef = useRef<SVGGElement>(null);

  const roadPath = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i < ROAD_SAMPLES.length; i += 4) {
      const [px, py] = toSvg(ROAD_SAMPLES[i].x, ROAD_SAMPLES[i].z);
      pts.push(`${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    return pts.join(" ");
  }, []);

  useEffect(() => {
    if (!hasEntered || gamePhase !== "HUB_FOREST") return;
    let rafId = 0;
    const tick = () => {
      const el = arrowRef.current;
      if (el) {
        const inCar = useBoatStore.getState().hubMode !== "ROAMING";
        const x = inCar ? carPhysics.x : hubPlayerState.x;
        const z = inCar ? carPhysics.z : hubPlayerState.z;
        const rotY = inCar ? carPhysics.rotY : hubPlayerState.rotY;
        const [px, py] = toSvg(x, z);
        const deg = (-rotY * 180) / Math.PI;
        el.setAttribute("transform", `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${deg.toFixed(1)})`);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasEntered, gamePhase]);

  if (!hasEntered || gamePhase !== "HUB_FOREST") return null;

  const [lakeX, lakeY] = toSvg(LANDMARKS.geeseLake.x, LANDMARKS.geeseLake.z);
  const [sinkX, sinkY] = toSvg(LANDMARKS.sinkhole.x, LANDMARKS.sinkhole.z);
  const [yardX, yardY] = toSvg(LANDMARKS.boatYard.padX, LANDMARKS.boatYard.padZ);
  const [dockX, dockY] = toSvg(
    LANDMARKS.riverDock.parkingPos.x,
    LANDMARKS.riverDock.parkingPos.z
  );
  const [snowX, snowY] = toSvg(355, -210);

  return (
    <div
      style={{
        position: "fixed",
        top: 62,
        left: 18,
        zIndex: 28,
        pointerEvents: "none",
        width: MAP_SIZE,
        height: MAP_SIZE,
        borderRadius: 999,
        overflow: "hidden",
        border: `2px solid ${boatReadyAtDock ? "rgba(74, 222, 128, 0.72)" : "rgba(251, 191, 36, 0.65)"}`,
        background: "rgba(9, 25, 36, 0.78)",
        backdropFilter: "blur(10px)",
        boxShadow: "0 10px 28px rgba(0, 0, 0, 0.42)",
      }}
    >
      <svg width={MAP_SIZE} height={MAP_SIZE} viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`}>
        {/* Peninsula island shape */}
        <circle cx={MAP_SIZE / 2} cy={MAP_SIZE / 2 + 2} r={54} fill="#2d4c36" opacity={0.92} />
        {/* Eastern snowy mountain range */}
        <ellipse cx={snowX} cy={snowY} rx={17} ry={25} fill="#d6e2ef" opacity={0.75} />
        {/* Geese Lake */}
        <circle cx={lakeX} cy={lakeY} r={5.5} fill="#38bdf8" opacity={0.8} />
        {/* Central Sinkhole */}
        <circle cx={sinkX} cy={sinkY} r={6.8} fill="#0b1218" stroke="#64748b" strokeWidth={1.2} />
        {/* Full winding forest road */}
        <path
          d={roadPath}
          fill="none"
          stroke={boatReadyAtDock ? "#4ade80" : "#fbbf24"}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.9}
        />
        {/* Boat Yard waypoint */}
        <circle cx={yardX} cy={yardY} r={4.2} fill="#fbbf24" stroke="#0f172a" strokeWidth={1.2} />
        {/* River Launch Dock waypoint */}
        <circle cx={dockX} cy={dockY} r={4.2} fill="#4ade80" stroke="#0f172a" strokeWidth={1.2} />
        {/* Live rotated player/car arrow */}
        <g ref={arrowRef} transform={`translate(${MAP_SIZE / 2}, ${MAP_SIZE / 2})`}>
          <polygon points="0,-6 4.5,4.5 0,2 -4.5,4.5" fill="#ffffff" stroke="#0f172a" strokeWidth={0.9} />
        </g>
      </svg>
    </div>
  );
}
