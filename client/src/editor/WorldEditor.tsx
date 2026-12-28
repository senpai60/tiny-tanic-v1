import { useRef } from "react";
import type { ChangeEvent } from "react";
import { carPhysics, resetHubCarTo, resetHubPlayerTo } from "../store/hubState";
import { useBoatStore } from "../store/useBoatStore";
import {
  CAN_OPEN_EDITOR,
  useForestMapStore,
} from "../store/useForestMapStore";
import { useMultiplayerStore } from "../store/useMultiplayerStore";
import type {
  EditorTab,
  LandmarkTarget,
  PropBrushKind,
} from "../store/useForestMapStore";
import { generatePinehavenOpenWorldMap } from "../world/generateOpenWorldMap";
import {
  carveRoadsIntoTerrain,
  createAlpineValleyMapData,
  createFlatMapData,
  getTerrainHeight,
} from "../world/terrainUtils";
import type {
  ForestMapData,
  RoadEdge,
  RoadSurface,
  TerrainBrushMode,
} from "../world/terrainUtils";

const btn = (active = false, accent = "#2a9d8f") => ({
  padding: "6px 10px",
  borderRadius: 9,
  border: active ? `1px solid ${accent}` : "1px solid rgba(255,255,255,0.14)",
  background: active ? `${accent}44` : "rgba(30,41,59,0.7)",
  color: "#f8fafc",
  fontSize: 11,
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap" as const,
});

/**
 * Developer-Only 3D Forest World & Road Builder UI.
 * Strictly mounted ONLY when `?editor=1` is present in the URL.
 */
export default function WorldEditor() {
  const fileRef = useRef<HTMLInputElement>(null);

  const mapData = useForestMapStore((s) => s.mapData);
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const photoMode = useBoatStore((state) => state.photoMode);
  const editorActive = useForestMapStore((s) => s.editorActive);
  const editorTab = useForestMapStore((s) => s.editorTab);
  const brushMode = useForestMapStore((s) => s.brushMode);
  const brushRadius = useForestMapStore((s) => s.brushRadius);
  const brushStrength = useForestMapStore((s) => s.brushStrength);
  const activeRoadId = useForestMapStore((s) => s.activeRoadId);
  const selectedPointIdx = useForestMapStore((s) => s.selectedPointIdx);
  const propKind = useForestMapStore((s) => s.propKind);
  const propAction = useForestMapStore((s) => s.propAction);
  const propRadius = useForestMapStore((s) => s.propRadius);
  const propDensity = useForestMapStore((s) => s.propDensity);
  const selectedLandmark = useForestMapStore((s) => s.selectedLandmark);
  const undoCount = useForestMapStore((s) => s.undoStack.length);
  const toast = useForestMapStore((s) => s.editorToast);

  const setEditorActive = useForestMapStore((s) => s.setEditorActive);
  const setEditorTab = useForestMapStore((s) => s.setEditorTab);
  const setBrush = useForestMapStore((s) => s.setBrush);
  const setActiveRoadId = useForestMapStore((s) => s.setActiveRoadId);
  const setPropBrush = useForestMapStore((s) => s.setPropBrush);
  const setSelectedLandmark = useForestMapStore((s) => s.setSelectedLandmark);
  const setEditorToast = useForestMapStore((s) => s.setEditorToast);
  const undo = useForestMapStore((s) => s.undo);
  const pushUndo = useForestMapStore((s) => s.pushUndo);
  const replaceMapData = useForestMapStore((s) => s.replaceMapData);
  const updateHeights = useForestMapStore((s) => s.updateHeights);
  const updateRoad = useForestMapStore((s) => s.updateRoad);
  const addRoad = useForestMapStore((s) => s.addRoad);
  const deleteRoad = useForestMapStore((s) => s.deleteRoad);
  const setLandmark = useForestMapStore((s) => s.setLandmark);

  if (!CAN_OPEN_EDITOR && !editorActive) return null;
  if (photoMode) return null;

  const flash = (msg: string) => {
    setEditorToast(msg);
    window.setTimeout(() => {
      if (useForestMapStore.getState().editorToast === msg) {
        useForestMapStore.getState().setEditorToast(null);
      }
    }, 2600);
  };

  // When not actively editing, show a compact dev pill to jump into Edit Mode!
  if (!editorActive) {
    if (!hasEntered || gamePhase !== "HUB_FOREST") return null;
    return (
      <button
        type="button"
        onClick={() => setEditorActive(true)}
        style={{
          position: "fixed",
          top: 56,
          right: 18,
          zIndex: 55,
          padding: "6px 13px",
          borderRadius: 999,
          border: "1px solid rgba(56, 189, 248, 0.72)",
          background: "rgba(15, 23, 42, 0.82)",
          backdropFilter: "blur(12px)",
          color: "#bae6fd",
          fontSize: 12,
          fontWeight: 700,
          cursor: "pointer",
          fontFamily: "system-ui, -apple-system, sans-serif",
          boxShadow: "0 4px 16px rgba(0,0,0,0.35)",
        }}
      >
        Edit Map
      </button>
    );
  }

  const activeRoad = mapData.roads.find((r) => r.id === activeRoadId);

  const handleSaveToDisk = async () => {
    try {
      const res = await fetch("/__dev/save-forest-map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mapData),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (json.ok) flash("Saved to src/data/forestMapData.json!");
      else flash(`Save error: ${json.error ?? "failed"}`);
    } catch {
      flash("Dev middleware offline — use Export JSON instead.");
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(mapData)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "forestMapData.json";
    a.click();
    URL.revokeObjectURL(url);
    flash("Exported forestMapData.json");
  };

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as ForestMapData;
      if (!data?.terrain?.heights || !Array.isArray(data.roads)) {
        flash("Invalid JSON map format");
        return;
      }
      replaceMapData(data);
      flash("Imported map JSON!");
    } catch {
      flash("Failed to parse JSON file");
    }
  };

  const handleCarveRoads = () => {
    pushUndo();
    updateHeights(carveRoadsIntoTerrain(mapData));
    flash("Carved & conformed terrain to all roads!");
  };

  const handleTestDrive = () => {
    const sp = mapData.landmarks.spawn;
    const h = getTerrainHeight(sp.x, sp.z, mapData);
    resetHubCarTo(sp.x, sp.z, sp.rotY);
    resetHubPlayerTo(sp.x - 2, sp.z + 2, sp.rotY, sp.rotY);
    carPhysics.y = h;
    const boatStore = useBoatStore.getState();
    boatStore.setField("gamePhase", "HUB_FOREST");
    boatStore.setField("hubMode", "CAR_DRIVER");
    setEditorActive(false);
  };

  const handleDeleteSelectedPoint = () => {
    if (!activeRoad || selectedPointIdx === null || activeRoad.points.length <= 2) return;
    pushUndo();
    const nextPts = activeRoad.points.filter((_, i) => i !== selectedPointIdx);
    updateRoad(activeRoad.id, { points: nextPts });
    useForestMapStore.getState().setSelectedPointIdx(null);
  };

  const handleNewRoad = () => {
    const sp = mapData.landmarks.spawn;
    const h = getTerrainHeight(sp.x, sp.z, mapData);
    addRoad({
      id: `road-${Date.now().toString(36).slice(-4)}`,
      points: [
        [sp.x + 12, h, sp.z],
        [sp.x + 32, h, sp.z - 22],
      ],
      width: 9,
      surface: "alpine_tarmac",
      leftEdge: "guardrail",
      rightEdge: "none",
      chevrons: true,
    });
    flash("Added new branch road!");
  };

  return (
    <div
      style={{
        position: "fixed",
        top: 16,
        left: 16,
        bottom: 16,
        width: 288,
        zIndex: 60,
        borderRadius: 16,
        border: "1px solid rgba(255,255,255,0.16)",
        background: "rgba(15, 23, 42, 0.88)",
        backdropFilter: "blur(14px)",
        color: "#f8fafc",
        fontFamily: "system-ui, -apple-system, sans-serif",
        display: "flex",
        flexDirection: "column",
        padding: 12,
        gap: 10,
        boxShadow: "0 18px 44px rgba(0,0,0,0.5)",
        overflowY: "auto",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#7dd3fc" }}>
            Forest World Editor
          </div>
          <div style={{ fontSize: 10, color: "rgba(148,163,184,0.85)" }}>
            WASD Fly · Right-Drag Look · Ctrl+Z Undo
          </div>
        </div>
        <button type="button" onClick={undo} disabled={undoCount === 0} style={btn(false)}>
          Undo ({undoCount})
        </button>
      </div>

      {/* Tabs */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4 }}>
        {(["terrain", "roads", "props", "landmarks"] as EditorTab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setEditorTab(t)}
            style={{ ...btn(editorTab === t, "#0ea5e9"), padding: "6px 4px", textTransform: "capitalize" }}
          >
            {t === "landmarks" ? "Save" : t}
          </button>
        ))}
      </div>

      {/* TAB 1: Terrain Sculptor */}
      {editorTab === "terrain" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {(["raise", "lower", "smooth", "flatten", "ridge"] as TerrainBrushMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setBrush({ brushMode: m })}
                style={{ ...btn(brushMode === m, "#38bdf8"), textTransform: "capitalize" }}
              >
                {m}
              </button>
            ))}
          </div>
          <label style={{ fontSize: 11, display: "flex", flexDirection: "column", gap: 3 }}>
            <span>Radius: {brushRadius}m</span>
            <input
              type="range"
              min={6}
              max={64}
              value={brushRadius}
              onChange={(e) => setBrush({ brushRadius: Number(e.target.value) })}
            />
          </label>
          <label style={{ fontSize: 11, display: "flex", flexDirection: "column", gap: 3 }}>
            <span>Strength: {brushStrength.toFixed(2)}</span>
            <input
              type="range"
              min={0.2}
              max={2.4}
              step={0.1}
              value={brushStrength}
              onChange={(e) => setBrush({ brushStrength: Number(e.target.value) })}
            />
          </label>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" onClick={() => replaceMapData(createFlatMapData())} style={{ ...btn(), flex: 1 }}>
              Clear Flat
            </button>
            <button type="button" onClick={() => replaceMapData(createAlpineValleyMapData())} style={{ ...btn(), flex: 1 }}>
              Alpine Valley
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              replaceMapData(generatePinehavenOpenWorldMap());
              flash("Reset to Pinehaven 1000x1000 Open World!");
            }}
            style={{ ...btn(true, "#2a9d8f"), padding: "8px 10px", fontWeight: 700 }}
          >
            Reset to Pinehaven Open World
          </button>
        </div>
      )}

      {/* TAB 2: Road Builder */}
      {editorTab === "roads" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 10, color: "#94a3b8" }}>
            Click terrain to add point · Drag sphere XZ · Shift+Drag Y height
          </div>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {mapData.roads.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setActiveRoadId(r.id)}
                style={btn(r.id === activeRoadId, "#f59e0b")}
              >
                {r.id} ({r.points.length})
              </button>
            ))}
            <button type="button" onClick={handleNewRoad} style={btn(false, "#22c55e")}>
              + Branch
            </button>
          </div>

          {activeRoad && (
            <>
              <label style={{ fontSize: 11, display: "flex", flexDirection: "column", gap: 3 }}>
                <span>Width: {activeRoad.width.toFixed(1)}m</span>
                <input
                  type="range"
                  min={5}
                  max={16}
                  step={0.5}
                  value={activeRoad.width}
                  onChange={(e) => updateRoad(activeRoad.id, { width: Number(e.target.value) })}
                />
              </label>

              <div style={{ fontSize: 11, fontWeight: 600 }}>Surface</div>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {(["asphalt_yellow", "alpine_tarmac", "gravel"] as RoadSurface[]).map((sf) => (
                  <button
                    key={sf}
                    type="button"
                    onClick={() => updateRoad(activeRoad.id, { surface: sf })}
                    style={btn(activeRoad.surface === sf, "#38bdf8")}
                  >
                    {sf === "asphalt_yellow" ? "Asphalt Yellow" : sf === "alpine_tarmac" ? "Alpine" : "Gravel"}
                  </button>
                ))}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                <label style={{ fontSize: 10 }}>
                  Left Edge
                  <select
                    value={activeRoad.leftEdge}
                    onChange={(e) => updateRoad(activeRoad.id, { leftEdge: e.target.value as RoadEdge })}
                    style={{ width: "100%", marginTop: 2, padding: 4, borderRadius: 6, background: "#0f172a", color: "#fff" }}
                  >
                    <option value="none">None</option>
                    <option value="guardrail">Guardrail</option>
                    <option value="stone_wall">Stone Wall</option>
                  </select>
                </label>
                <label style={{ fontSize: 10 }}>
                  Right Edge
                  <select
                    value={activeRoad.rightEdge}
                    onChange={(e) => updateRoad(activeRoad.id, { rightEdge: e.target.value as RoadEdge })}
                    style={{ width: "100%", marginTop: 2, padding: 4, borderRadius: 6, background: "#0f172a", color: "#fff" }}
                  >
                    <option value="none">None</option>
                    <option value="guardrail">Guardrail</option>
                    <option value="stone_wall">Stone Wall</option>
                  </select>
                </label>
              </div>

              <label style={{ fontSize: 11, display: "flex", gap: 6, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={activeRoad.chevrons}
                  onChange={(e) => updateRoad(activeRoad.id, { chevrons: e.target.checked })}
                />
                Auto Curve Chevron Signs
              </label>

              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" onClick={handleDeleteSelectedPoint} disabled={selectedPointIdx === null} style={{ ...btn(false, "#ef4444"), flex: 1 }}>
                  Delete Point
                </button>
                {mapData.roads.length > 1 && (
                  <button type="button" onClick={() => deleteRoad(activeRoad.id)} style={{ ...btn(true, "#dc2626"), flex: 1 }}>
                    Delete Road
                  </button>
                )}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={handleCarveRoads}
            style={{ ...btn(true, "#f59e0b"), padding: "10px 12px", fontWeight: 800 }}
          >
            Carve / Conform Terrain to Roads
          </button>
        </div>
      )}

      {/* TAB 3: Foliage & Props Brush */}
      {editorTab === "props" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 5 }}>
            {(["trees", "rocks", "bushes"] as PropBrushKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setPropBrush({ propKind: k })}
                style={{ ...btn(propKind === k, "#22c55e"), flex: 1, textTransform: "capitalize" }}
              >
                {k}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 5 }}>
            <button type="button" onClick={() => setPropBrush({ propAction: "paint" })} style={{ ...btn(propAction === "paint", "#22c55e"), flex: 1 }}>
              Paint
            </button>
            <button type="button" onClick={() => setPropBrush({ propAction: "erase" })} style={{ ...btn(propAction === "erase", "#ef4444"), flex: 1 }}>
              Erase
            </button>
          </div>
          <label style={{ fontSize: 11, display: "flex", flexDirection: "column", gap: 3 }}>
            <span>Radius: {propRadius}m</span>
            <input type="range" min={5} max={45} value={propRadius} onChange={(e) => setPropBrush({ propRadius: Number(e.target.value) })} />
          </label>
          <label style={{ fontSize: 11, display: "flex", flexDirection: "column", gap: 3 }}>
            <span>Density: {propDensity}/stroke</span>
            <input type="range" min={1} max={12} value={propDensity} onChange={(e) => setPropBrush({ propDensity: Number(e.target.value) })} />
          </label>
          <div style={{ fontSize: 10, color: "#94a3b8" }}>
            Trees: {mapData.props.trees.length} · Rocks: {mapData.props.rocks.length} · Bushes: {mapData.props.bushes.length}
          </div>
        </div>
      )}

      {/* TAB 4: Landmarks, Save & Test Drive */}
      {editorTab === "landmarks" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 10, color: "#94a3b8" }}>
            Pick a landmark and click terrain to place it.
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}>
            {(
              [
                ["spawn", "Spawn (Jeep)"],
                ["boatYard", "Boat Yard"],
                ["riverDock", "River Dock"],
                ["overlook", "+ Overlook"],
              ] as Array<[LandmarkTarget, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedLandmark(id)}
                style={btn(selectedLandmark === id, "#38bdf8")}
              >
                {label}
              </button>
            ))}
          </div>

          {selectedLandmark !== "overlook" && (
            <label style={{ fontSize: 11, display: "flex", flexDirection: "column", gap: 3 }}>
              <span>Rotate: {Math.round((mapData.landmarks[selectedLandmark].rotY * 180) / Math.PI)}°</span>
              <input
                type="range"
                min={-3.14}
                max={3.14}
                step={0.05}
                value={mapData.landmarks[selectedLandmark].rotY}
                onChange={(e) => {
                  const prev = mapData.landmarks[selectedLandmark];
                  setLandmark(selectedLandmark, { ...prev, rotY: Number(e.target.value) });
                }}
              />
            </label>
          )}
        </div>
      )}

      {/* Persistent bottom Save / Export / Import / Test Drive bar */}
      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 6, paddingTop: 8, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
        <button type="button" onClick={handleSaveToDisk} style={{ ...btn(true, "#22c55e"), padding: "9px 12px", fontWeight: 800 }}>
          Save Map (forestMapData.json)
        </button>
        <div style={{ display: "flex", gap: 5 }}>
          <button type="button" onClick={handleExport} style={{ ...btn(), flex: 1 }}>
            Export JSON
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} style={{ ...btn(), flex: 1 }}>
            Import JSON
          </button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={handleImport} />
        </div>
        <button type="button" onClick={handleTestDrive} style={{ ...btn(true, "#f59e0b"), padding: "9px 12px", fontWeight: 800 }}>
          Test Drive Here
        </button>
        {toast && (
          <div style={{ fontSize: 11, color: "#86efac", textAlign: "center", fontWeight: 600 }}>
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
