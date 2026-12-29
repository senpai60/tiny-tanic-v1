import { useEffect, useMemo, useRef, useState } from "react";
import { carPhysics, hubPlayerState } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import { useForestMapStore } from "../../store/useForestMapStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";
import { dampAngle } from "../../utils/math";
import { getMapAtlas } from "../../world/renderMapAtlas";
import { findShortestRoadPath, getTerrainDims } from "../../world/terrainUtils";

const MAP_SIZE = 138;
const VIEW_WORLD_RADIUS = 225;
// Over-crop diagonal (√2) so rotating the atlas never reveals dark corners inside the circle
const CROP_WORLD_RADIUS = VIEW_WORLD_RADIUS * 1.48;
const COMPASS_RIM_R = MAP_SIZE / 2 - 2;

/**
 * Circular Forza-style Heading-Up HUD GPS Minimap cropping & rotating the live 1:1
 * Pinehaven atlas so the player's forward direction always points UP, with an orbiting
 * North ('N') compass badge tracking true North (-Z).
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
  const northBadgeRef = useRef<HTMLDivElement>(null);
  const atlasCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothYawRef = useRef<number | null>(null);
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
    let lastNow = performance.now();
    let lastGpsMs = 0;
    let lastLabel = "";
    let cachedRoute: [number, number][] = [];
    const { sizeX, sizeZ, halfX, halfZ } = getTerrainDims(mapData);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const cvs = canvasRef.current;
      const ctx = cvs?.getContext("2d");
      const img = atlasCanvasRef.current;
      if (cvs && ctx) {
        const inCar = useBoatStore.getState().hubMode !== "ROAMING";
        const px = inCar ? carPhysics.x : hubPlayerState.x;
        const pz = inCar ? carPhysics.z : hubPlayerState.z;
        const targetYaw = inCar ? carPhysics.rotY : hubPlayerState.rotY;

        if (smoothYawRef.current === null) {
          smoothYawRef.current = targetYaw;
        } else {
          smoothYawRef.current = dampAngle(smoothYawRef.current, targetYaw, 12, dt);
        }
        const yaw = smoothYawRef.current;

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
        const half = MAP_SIZE / 2;
        ctx.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
        ctx.save();
        ctx.fillStyle = "#0a2738";
        ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

        // Rotate entire map world by +yaw around center so forward direction ALWAYS faces UP!
        ctx.save();
        ctx.translate(half, half);
        ctx.rotate(yaw);

        if (img && img.width > 0) {
          const sx = ((px + halfX - CROP_WORLD_RADIUS) / sizeX) * img.width;
          const sy = ((pz + halfZ - CROP_WORLD_RADIUS) / sizeZ) * img.height;
          const sw = ((CROP_WORLD_RADIUS * 2) / sizeX) * img.width;
          const sh = ((CROP_WORLD_RADIUS * 2) / sizeZ) * img.height;
          const drawSize = CROP_WORLD_RADIUS * 2 * scale;
          ctx.drawImage(img, sx, sy, sw, sh, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        }

        if (cachedRoute.length > 1) {
          ctx.beginPath();
          cachedRoute.forEach(([rx, rz], i) => {
            const dx = (rx - px) * scale;
            const dy = (rz - pz) * scale;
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
          const dx = (poi.x - px) * scale;
          const dy = (poi.z - pz) * scale;
          if (Math.hypot(dx, dy) > half + 8) continue;
          ctx.beginPath();
          ctx.arc(dx, dy, poi.id === gpsTargetId ? 4.4 : 2.8, 0, Math.PI * 2);
          ctx.fillStyle = poi.id === gpsTargetId ? "#ff6b4a" : "#fde68a";
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = "#0f172a";
          ctx.stroke();
        }

        ctx.restore();

        // Fixed forward-pointing player/car chevron at center (always facing UP!)
        ctx.translate(half, half);
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5, 4.8);
        ctx.lineTo(0, 2);
        ctx.lineTo(-5, 4.8);
        ctx.closePath();
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "#0f172a";
        ctx.stroke();
        ctx.restore();

        // Orbiting North ('N') compass badge tracking true North (-Z) on the circular rim!
        if (northBadgeRef.current) {
          const nx = half + Math.sin(yaw) * COMPASS_RIM_R;
          const ny = half - Math.cos(yaw) * COMPASS_RIM_R;
          northBadgeRef.current.style.left = `${nx}px`;
          northBadgeRef.current.style.top = `${ny}px`;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasEntered, gamePhase, activePOI, pois, gpsTargetId, mapData]);

  if (!hasEntered || gamePhase !== "HUB_FOREST") return null;

  return (
    <div style={{ position: "fixed", top: 60, left: 18, zIndex: 28, fontFamily: "system-ui, -apple-system, sans-serif" }}>
      <div style={{ position: "relative", width: MAP_SIZE, height: MAP_SIZE }}>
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

        {/* Live orbiting North ('N') compass indicator */}
        <div
          ref={northBadgeRef}
          style={{
            position: "absolute",
            left: MAP_SIZE / 2,
            top: 2,
            transform: "translate(-50%, -50%)",
            width: 19,
            height: 19,
            borderRadius: 999,
            background: "rgba(15, 23, 42, 0.94)",
            border: "1.5px solid #ef4444",
            color: "#fee2e2",
            fontSize: 10,
            fontWeight: 900,
            lineHeight: "16px",
            textAlign: "center",
            pointerEvents: "none",
            userSelect: "none",
            boxShadow: "0 2px 8px rgba(0,0,0,0.55)",
          }}
        >
          N
        </div>
      </div>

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
