import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent, WheelEvent } from "react";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import { useForestMapStore } from "../../store/useForestMapStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";
import { getMapAtlas } from "../../world/renderMapAtlas";
import { findShortestRoadPath, getTerrainDims } from "../../world/terrainUtils";
import type { MapPOI, POIKind } from "../../world/terrainUtils";

const VIEW_W = 1600;
const VIEW_H = 1000;

const POI_META: Record<POIKind, { icon: string; color: string }> = {
  coffee: { icon: "☕", color: "#f59e0b" },
  grocery: { icon: "🛒", color: "#10b981" },
  gas: { icon: "⛽", color: "#ef4444" },
  picnic: { icon: "🧺", color: "#22c55e" },
  waterfall: { icon: "💧", color: "#22d3ee" },
  overlook: { icon: "🌅", color: "#fb7185" },
  boatYard: { icon: "🛠", color: "#fbbf24" },
  riverDock: { icon: "⚓", color: "#38bdf8" },
};

/**
 * Fullscreen 1:1 Interactive GPS Map rendering the illustrated /textures/pinehaven_map.png
 * directly with exact coordinate mapping: u = (x + 800) / 1600, v = (z + 500) / 1000.
 * Zero blocky pixels, clean 2-column layout (map left ~72%, sidebar right ~28%).
 */
export default function WorldMapModal() {
  const worldMapOpen = useBoatStore((s) => s.worldMapOpen);
  const gamePhase = useBoatStore((s) => s.gamePhase);
  const gpsTargetId = useBoatStore((s) => s.gpsTargetId);
  const tripPrep = useBoatStore((s) => s.tripPrep);
  const setField = useBoatStore((s) => s.setField);
  const mapData = useForestMapStore((s) => s.mapData);
  const terrainVersion = useForestMapStore((s) => s.terrainVersion);
  const players = useMultiplayerStore((s) => s.players);
  const selfId = useMultiplayerStore((s) => s.selfId);

  const atlas = useMemo(
    () => (worldMapOpen && gamePhase === "HUB_FOREST" ? getMapAtlas(mapData, terrainVersion) : null),
    [worldMapOpen, gamePhase, mapData, terrainVersion]
  );

  const dragRef = useRef<{ active: boolean; lx: number; ly: number }>({
    active: false,
    lx: 0,
    ly: 0,
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const pois = useMemo(() => mapData.pois ?? [], [mapData.pois]);
  const { sizeX, sizeZ, halfX, halfZ } = getTerrainDims(mapData);

  useEffect(() => {
    if (!worldMapOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "KeyM" || e.key === "m" || e.key === "M") {
        e.preventDefault();
        setField("worldMapOpen", false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [worldMapOpen, setField]);

  if (!worldMapOpen || gamePhase !== "HUB_FOREST") return null;

  const toView = (x: number, z: number): [number, number] => [
    ((x + halfX) / sizeX) * VIEW_W,
    ((z + halfZ) / sizeZ) * VIEW_H,
  ];

  const inCar = useBoatStore.getState().hubMode !== "ROAMING";
  const curX = inCar ? carPhysics.x : hubPlayerState.x;
  const curZ = inCar ? carPhysics.z : hubPlayerState.z;
  const [jeepX, jeepY] = toView(carPhysics.x, carPhysics.z);

  const activeSelectedId = selectedId ?? gpsTargetId ?? pois[0]?.id ?? null;
  const selectedPOI: MapPOI | undefined = pois.find((p) => p.id === activeSelectedId);

  const routeInfo = selectedPOI
    ? findShortestRoadPath(curX, curZ, selectedPOI.x, selectedPOI.z, mapData.roads)
    : null;
  const activeGpsPOI = gpsTargetId ? pois.find((p) => p.id === gpsTargetId) : null;
  const activeGpsRoute = activeGpsPOI
    ? findShortestRoadPath(curX, curZ, activeGpsPOI.x, activeGpsPOI.z, mapData.roads)
    : null;

  const buildPathD = (pts: [number, number][]) =>
    pts
      .map(([x, z], i) => {
        const [px, py] = toView(x, z);
        return `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`;
      })
      .join(" ");

  const isDone = (kind: POIKind) =>
    (kind === "coffee" && tripPrep.coffeePickedUp) ||
    (kind === "grocery" && tripPrep.groceriesBought) ||
    (kind === "overlook" && tripPrep.overlookVisited) ||
    (kind === "boatYard" && tripPrep.boatPlanned);

  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    setZoom((z) => Math.max(0.9, Math.min(3.4, z * (e.deltaY < 0 ? 1.14 : 0.88))));
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, lx: e.clientX, ly: e.clientY };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lx;
    const dy = e.clientY - dragRef.current.ly;
    dragRef.current.lx = e.clientX;
    dragRef.current.ly = e.clientY;
    setPan((p) => ({
      x: Math.max(-520, Math.min(520, p.x + dx)),
      y: Math.max(-340, Math.min(340, p.y + dy)),
    }));
  };
  const onUp = () => {
    dragRef.current.active = false;
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(4, 10, 18, 0.9)",
        backdropFilter: "blur(16px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 14,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          width: "min(96vw, 1280px)",
          height: "min(90vh, 760px)",
          borderRadius: 22,
          border: "1px solid rgba(255, 179, 71, 0.3)",
          background: "#07131e",
          boxShadow: "0 24px 70px rgba(0,0,0,0.68)",
          overflow: "hidden",
          display: "flex",
          flexDirection: "row",
        }}
      >
        {/* LEFT (~72%): Illustrated 16:9 Pinehaven Valley Map + crisp vector overlays */}
        <div
          onWheel={onWheel}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
          style={{
            position: "relative",
            flex: "1 1 72%",
            overflow: "hidden",
            background: "#0a2738",
            cursor: "grab",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              position: "relative",
              width: "100%",
              aspectRatio: "16 / 10",
              maxHeight: "100%",
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "center center",
            }}
          >
            <img
              src={atlas?.dataUrl ?? "/textures/pinehaven_map.png"}
              alt="Pinehaven Valley Map"
              draggable={false}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
                userSelect: "none",
              }}
            />

            <svg
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
            >
              {/* Glowing animated coral-gold GPS route line */}
              {activeGpsRoute && (
                <>
                  <path
                    d={buildPathD(activeGpsRoute.points)}
                    fill="none"
                    stroke="#ff6b4a"
                    strokeWidth={18}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.34}
                  />
                  <path
                    d={buildPathD(activeGpsRoute.points)}
                    fill="none"
                    stroke="#ffd166"
                    strokeWidth={7.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="16 10"
                  />
                </>
              )}

              {/* Live pulsing Jeep marker */}
              <circle cx={jeepX} cy={jeepY} r={22} fill="rgba(255, 255, 255, 0.25)" />
              <circle cx={jeepX} cy={jeepY} r={14} fill="#ffffff" stroke="#0f172a" strokeWidth={3.5} />
              <text x={jeepX} y={jeepY + 5.5} textAnchor="middle" fontSize={16}>
                🚙
              </text>

              {/* Players */}
              {Object.values(players).map((p) => {
                const px = p.id === selfId ? curX : p.localX;
                const pz = p.id === selfId ? curZ : p.localZ;
                const [sx, sy] = toView(px, pz);
                return (
                  <circle
                    key={p.id}
                    cx={sx}
                    cy={sy}
                    r={p.id === selfId ? 9 : 8}
                    fill={p.color}
                    stroke="#ffffff"
                    strokeWidth={2.5}
                  />
                );
              })}

              {/* Subtle clickable POI hit targets */}
              {pois.map((poi) => {
                const [px, py] = toView(poi.x, poi.z);
                const meta = POI_META[poi.kind];
                const active = poi.id === activeSelectedId;
                const isGps = poi.id === gpsTargetId;
                const done = isDone(poi.kind);
                return (
                  <g
                    key={poi.id}
                    transform={`translate(${px}, ${py})`}
                    style={{ cursor: "pointer" }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setSelectedId(poi.id)}
                  >
                    {(active || isGps) && (
                      <circle r={34} fill={isGps ? "#ff6b4a" : meta.color} opacity={0.34} />
                    )}
                    <circle
                      r={20}
                      fill={done ? "rgba(21,128,61,0.9)" : "rgba(9,17,30,0.8)"}
                      stroke={isGps ? "#ffd166" : meta.color}
                      strokeWidth={active ? 5 : 3.2}
                    />
                    <text textAnchor="middle" y={7} fontSize={18}>
                      {done ? "✓" : meta.icon}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div style={{ position: "absolute", top: 14, left: 14, display: "flex", gap: 6 }}>
            <button type="button" onClick={() => setZoom((z) => Math.min(3.4, z * 1.25))} style={{ width: 32, height: 32, borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(9,17,30,0.82)", color: "#fff", fontSize: 16, cursor: "pointer" }}>
              +
            </button>
            <button type="button" onClick={() => setZoom((z) => Math.max(0.9, z * 0.8))} style={{ width: 32, height: 32, borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(9,17,30,0.82)", color: "#fff", fontSize: 16, cursor: "pointer" }}>
              −
            </button>
            <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} style={{ padding: "0 10px", height: 32, borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(9,17,30,0.82)", color: "#e2e8f0", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
              Reset
            </button>
          </div>
        </div>

        {/* RIGHT (~28%): Destination & Route Sidebar */}
        <div
          style={{
            flex: "0 0 320px",
            display: "flex",
            flexDirection: "column",
            background: "rgba(10, 19, 32, 0.96)",
            borderLeft: "1px solid rgba(255,255,255,0.12)",
            color: "#f8fafc",
            padding: 14,
            gap: 10,
            overflowY: "auto",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: "#ffd166", letterSpacing: "0.05em" }}>
                PINEHAVEN VALLEY
              </div>
              <div style={{ fontSize: 10, color: "#94a3b8" }}>
                Scroll to zoom · Drag to pan · M / Esc
              </div>
            </div>
            <button
              type="button"
              onClick={() => setField("worldMapOpen", false)}
              style={{
                padding: "5px 11px",
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.2)",
                background: "rgba(30,41,59,0.7)",
                color: "#f8fafc",
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              ✕
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 5, flex: 1, overflowY: "auto" }}>
            {pois.map((poi) => {
              const meta = POI_META[poi.kind];
              const active = poi.id === activeSelectedId;
              const isGps = poi.id === gpsTargetId;
              const done = isDone(poi.kind);
              return (
                <button
                  key={poi.id}
                  type="button"
                  onClick={() => setSelectedId(poi.id)}
                  style={{
                    textAlign: "left",
                    padding: "8px 10px",
                    borderRadius: 12,
                    border: active ? `1px solid ${meta.color}` : "1px solid rgba(255,255,255,0.08)",
                    background: active ? "rgba(30,41,59,0.88)" : "rgba(15,23,42,0.55)",
                    color: "#f8fafc",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 15 }}>{done ? "✅" : meta.icon}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {poi.name}
                    </div>
                    <div style={{ fontSize: 10, color: "#94a3b8" }}>{poi.zone}</div>
                  </div>
                  {isGps && <span style={{ fontSize: 9, fontWeight: 800, color: "#ffd166" }}>GPS</span>}
                </button>
              );
            })}
          </div>

          {selectedPOI && routeInfo && (
            <div
              style={{
                padding: "12px 13px",
                borderRadius: 14,
                border: `1px solid ${POI_META[selectedPOI.kind].color}88`,
                background: "rgba(15, 23, 42, 0.92)",
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#fef3c7" }}>
                  {POI_META[selectedPOI.kind].icon} {selectedPOI.name}
                </div>
                <div style={{ fontSize: 12, fontWeight: 800, color: "#ffd166", whiteSpace: "nowrap" }}>
                  {routeInfo.distanceM >= 1000
                    ? `${(routeInfo.distanceM / 1000).toFixed(2)} km`
                    : `${routeInfo.distanceM} m`}
                </div>
              </div>
              <div style={{ fontSize: 11, color: "#cbd5e1" }}>{selectedPOI.tagline}</div>
              <div style={{ fontSize: 10, color: "#94a3b8" }}>Est. drive: ~{routeInfo.estMinutes} min</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  onClick={() => {
                    setField("gpsTargetId", selectedPOI.id);
                    setField("worldMapOpen", false);
                  }}
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: 10,
                    border: "none",
                    background: "linear-gradient(90deg, #ff6b4a, #ffd166)",
                    color: "#0f172a",
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  {gpsTargetId === selectedPOI.id ? "Route Active" : "Set GPS Route"}
                </button>
                {gpsTargetId === selectedPOI.id && (
                  <button
                    type="button"
                    onClick={() => setField("gpsTargetId", null)}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "1px solid rgba(255,255,255,0.22)",
                      background: "rgba(30,41,59,0.7)",
                      color: "#e2e8f0",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
