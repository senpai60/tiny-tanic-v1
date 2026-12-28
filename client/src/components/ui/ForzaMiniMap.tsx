import { useEffect, useMemo, useRef } from "react";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import { useForestMapStore } from "../../store/useForestMapStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";
import { sampleRoadSpline } from "../../world/terrainUtils";

const MAP_SIZE = 132;

/**
 * Dynamic circular radar mini-map driven directly by forestMapData.json
 * (and live edits in ?editor=1). Updates player arrow via rAF DOM transform.
 */
export default function ForzaMiniMap() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const boatReadyAtDock = useBoatStore((state) => state.boatReadyAtDock);
  const mapData = useForestMapStore((state) => state.mapData);
  const arrowRef = useRef<SVGGElement>(null);

  const worldSpan = mapData.terrain.size;
  const toSvg = (x: number, z: number): [number, number] => [
    ((x + worldSpan / 2) / worldSpan) * MAP_SIZE,
    ((z + worldSpan / 2) / worldSpan) * MAP_SIZE,
  ];

  const roadPaths = useMemo(
    () =>
      mapData.roads.map((road) => {
        const pts = sampleRoadSpline(road, 8);
        return pts
          .map((p, i) => {
            const px = ((p.x + worldSpan / 2) / worldSpan) * MAP_SIZE;
            const py = ((p.z + worldSpan / 2) / worldSpan) * MAP_SIZE;
            return `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`;
          })
          .join(" ");
      }),
    [mapData.roads, worldSpan]
  );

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
        const px = ((x + worldSpan / 2) / worldSpan) * MAP_SIZE;
        const py = ((z + worldSpan / 2) / worldSpan) * MAP_SIZE;
        const deg = (-rotY * 180) / Math.PI;
        el.setAttribute("transform", `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${deg.toFixed(1)})`);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasEntered, gamePhase, worldSpan]);

  if (!hasEntered || gamePhase !== "HUB_FOREST") return null;

  const { spawn, boatYard, riverDock, overlooks } = mapData.landmarks;
  const [spX, spY] = toSvg(spawn.x, spawn.z);
  const [yardX, yardY] = toSvg(boatYard.x, boatYard.z);
  const [dockX, dockY] = toSvg(riverDock.x, riverDock.z);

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
        background: "rgba(9, 25, 36, 0.8)",
        backdropFilter: "blur(10px)",
        boxShadow: "0 10px 28px rgba(0, 0, 0, 0.42)",
      }}
    >
      <svg width={MAP_SIZE} height={MAP_SIZE} viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`}>
        <rect width={MAP_SIZE} height={MAP_SIZE} fill="#26402f" />
        {roadPaths.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={boatReadyAtDock ? "#4ade80" : "#e2e8f0"}
            strokeWidth={2.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.92}
          />
        ))}
        {overlooks.map((ov, i) => {
          const [ox, oy] = toSvg(ov.x, ov.z);
          return <circle key={i} cx={ox} cy={oy} r={2.8} fill="#38bdf8" />;
        })}
        <circle cx={spX} cy={spY} r={3.2} fill="#38bdf8" stroke="#0f172a" strokeWidth={1} />
        <circle cx={yardX} cy={yardY} r={4.2} fill="#fbbf24" stroke="#0f172a" strokeWidth={1.2} />
        <circle cx={dockX} cy={dockY} r={4.2} fill="#4ade80" stroke="#0f172a" strokeWidth={1.2} />
        <g ref={arrowRef} transform={`translate(${spX}, ${spY})`}>
          <polygon points="0,-6 4.5,4.5 0,2 -4.5,4.5" fill="#ffffff" stroke="#0f172a" strokeWidth={0.9} />
        </g>
      </svg>
    </div>
  );
}
