import { useEffect, useMemo, useRef, useState } from "react";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import { useForestMapStore } from "../../store/useForestMapStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";
import { getMapAtlas } from "../../world/renderMapAtlas";
import { findShortestRoadPath, getTerrainDims } from "../../world/terrainUtils";

const MAP_SIZE = 138;
const VIEW_WORLD_RADIUS = 235;

/**
 * Circular HUD GPS Minimap cropping & centering the crisp illustrated
 * /textures/pinehaven_map.png 1:1 around the player/Jeep!
 */
export default function ForzaMiniMap() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const boatReadyAtDock = useBoatStore((state) => state.boatReadyAtDock);
  const gpsTargetId = useBoatStore((state) => state.gpsTargetId);
  const setField = useBoatStore((state) => state.setField);
  const mapData = useForestMapStore((state) => state.mapData);
  const terrainVersion = useForestMapStore((state) => state.terrainVersion);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const atlasCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [distLabel, setDistLabel] = useState<string>("");

  const pois = useMemo(() => mapData.pois ?? [], [mapData.pois]);
  const activePOI = gpsTargetId ? pois.find((p) => p.id === gpsTargetId) : null;

  useEffect(() => {
    if (!hasEntered || gamePhase !== "HUB_FOREST") return;
    atlasCanvasRef.current = getMapAtlas(mapData, terrainVersion).canvas;
  }, [hasEntered, gamePhase, mapData, terrainVersion]);

  useEffect(() => {
    if (!hasEntered || gamePhase !== "HUB_FOREST") return;
    let rafId = 0;
    let lastGpsMs = 0;
    let lastLabel = "";
    let cachedRoute: [number, number][] = [];
    const { sizeX, sizeZ, halfX, halfZ } = getTerrainDims(mapData);

    const tick = (now: number) => {
      const cvs = canvasRef.current;
      const ctx = cvs?.getContext("2d");
      const img = atlasCanvasRef.current;
      if (cvs && ctx) {
        const inCar = useBoatStore.getState().hubMode !== "ROAMING";
        const px = inCar ? carPhysics.x : hubPlayerState.x;
        const pz = inCar ? carPhysics.z : hubPlayerState.z;
        const rotY = inCar ? carPhysics.rotY : hubPlayerState.rotY;

        if (activePOI && now - lastGpsMs > 450) {
          lastGpsMs = now;
          const route = findShortestRoadPath(px, pz, activePOI.x, activePOI.z, mapData.roads);
          cachedRoute = route.points;
          const txt =
            route.distanceM >= 1000
              ? `${(route.distanceM / 1000).toFixed(1)} km`
              : `${route.distanceM} m`;
          if (txt !== lastLabel) {
            lastLabel = txt;
            setDistLabel(txt);
          }
        } else if (!activePOI) {
          cachedRoute = [];
        }

        const scale = MAP_SIZE / (VIEW_WORLD_RADIUS * 2);
        ctx.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
        ctx.save();
        ctx.fillStyle = "#0a2738";
        ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

        if (img && img.width > 0) {
          const sx = ((px + halfX - VIEW_WORLD_RADIUS) / sizeX) * img.width;
          const sy = ((pz + halfZ - VIEW_WORLD_RADIUS) / sizeZ) * img.height;
          const sw = ((VIEW_WORLD_RADIUS * 2) / sizeX) * img.width;
          const sh = ((VIEW_WORLD_RADIUS * 2) / sizeZ) * img.height;
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, MAP_SIZE, MAP_SIZE);
        }

        if (cachedRoute.length > 1) {
          ctx.beginPath();
          cachedRoute.forEach(([rx, rz], i) => {
            const dx = MAP_SIZE / 2 + (rx - px) * scale;
            const dy = MAP_SIZE / 2 + (rz - pz) * scale;
            if (i === 0) ctx.moveTo(dx, dy);
            else ctx.lineTo(dx, dy);
          });
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.strokeStyle = "rgba(255, 107, 74, 0.4)";
          ctx.lineWidth = 7;
          ctx.stroke();
          ctx.strokeStyle = "#ffd166";
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        for (const poi of pois) {
          const dx = MAP_SIZE / 2 + (poi.x - px) * scale;
          const dy = MAP_SIZE / 2 + (poi.z - pz) * scale;
          if (dx < -6 || dx > MAP_SIZE + 6 || dy < -6 || dy > MAP_SIZE + 6) continue;
          ctx.beginPath();
          ctx.arc(dx, dy, poi.id === gpsTargetId ? 4.4 : 2.8, 0, Math.PI * 2);
          ctx.fillStyle = poi.id === gpsTargetId ? "#ff6b4a" : "#fde68a";
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = "#0f172a";
          ctx.stroke();
        }

        ctx.translate(MAP_SIZE / 2, MAP_SIZE / 2);
        ctx.rotate(-rotY);
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.lineTo(4.8, 4.5);
        ctx.lineTo(0, 2);
        ctx.lineTo(-4.8, 4.5);
        ctx.closePath();
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#0f172a";
        ctx.stroke();
        ctx.restore();
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasEntered, gamePhase, activePOI, pois, gpsTargetId, mapData]);

  if (!hasEntered || gamePhase !== "HUB_FOREST") return null;

  return (
    <div style={{ position: "fixed", top: 60, left: 18, zIndex: 28, fontFamily: "system-ui, -apple-system, sans-serif" }}>
      <button
        type="button"
        onClick={() => setField("worldMapOpen", true)}
        title="Open GPS Route Map (M)"
        style={{
          padding: 0,
          width: MAP_SIZE,
          height: MAP_SIZE,
          borderRadius: 999,
          overflow: "hidden",
          cursor: "pointer",
          border: `2px solid ${activePOI ? "rgba(255, 209, 102, 0.88)" : boatReadyAtDock ? "rgba(74, 222, 128, 0.72)" : "rgba(56, 189, 248, 0.65)"}`,
          background: "#0a2738",
          boxShadow: "0 10px 28px rgba(0, 0, 0, 0.48)",
          display: "block",
        }}
      >
        <canvas ref={canvasRef} width={MAP_SIZE} height={MAP_SIZE} style={{ width: MAP_SIZE, height: MAP_SIZE, display: "block" }} />
      </button>

      <button
        type="button"
        onClick={() => setField("worldMapOpen", true)}
        style={{
          marginTop: 6,
          padding: "4px 10px",
          borderRadius: 999,
          border: "1px solid rgba(255, 209, 102, 0.48)",
          background: "rgba(9, 17, 30, 0.86)",
          backdropFilter: "blur(10px)",
          color: "#fef3c7",
          fontSize: 10,
          fontWeight: 700,
          cursor: "pointer",
          whiteSpace: "nowrap",
          display: "block",
          maxWidth: 214,
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {activePOI ? `📍 ${activePOI.name} — ${distLabel || "..."}` : "🗺 Open GPS Map (M)"}
      </button>
    </div>
  );
}
