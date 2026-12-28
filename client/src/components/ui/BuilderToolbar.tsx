import {
  BOAT_PRESETS,
  hasHelm,
  parseTileKey,
  WOOD_SWATCHES,
} from "../../config/boatBlueprint";
import type { BoatBlueprint, BoatWindow } from "../../config/boatBlueprint";
import { ROUTE_META } from "../../config/chunksConfig";
import { LANDMARKS } from "../../config/forestConfig";
import { emitStatePatch, requestCarExit } from "../../network/socketClient";
import { resetBoatInput } from "../../store/boatInput";
import { useBuilderToolStore } from "../../store/builderToolState";
import { hubPlayerState, resetHubCarTo } from "../../store/hubState";
import type { BuilderTab, BuilderTool } from "../../store/builderToolState";
import { useBoatStore } from "../../store/useBoatStore";
import type { SelectedRoute } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

const TABS: Array<{ id: BuilderTab; label: string }> = [
  { id: "structure", label: "Structure" },
  { id: "windows", label: "Windows" },
  { id: "props", label: "Props" },
  { id: "presets", label: "Presets" },
  { id: "style", label: "Style" },
  { id: "delete", label: "Delete" },
];

const STRUCTURE_TOOLS: Array<{ id: BuilderTool; label: string }> = [
  { id: "floor", label: "Deck / Floor" },
  { id: "wall_solid", label: "Solid Wall" },
  { id: "roof_flat", label: "Flat Roof" },
  { id: "roof_curved", label: "Curved Roof" },
];

const PROP_TOOLS: Array<{ id: BuilderTool; label: string }> = [
  { id: "helm", label: "Helm" },
  { id: "stairs", label: "Stairs" },
  { id: "ladder", label: "Ladder" },
  { id: "bed", label: "Bed" },
  { id: "stove", label: "Stove" },
  { id: "lantern", label: "Lantern" },
  { id: "fairy_lights", label: "Fairy Lights" },
  { id: "campfire_chair", label: "Camp Chair" },
];

const chipStyle = (active: boolean, danger = false) => ({
  padding: "7px 12px",
  borderRadius: 11,
  border: active
    ? danger
      ? "1px solid rgba(248, 113, 113, 0.85)"
      : "1px solid rgba(74, 222, 128, 0.75)"
    : "1px solid rgba(255, 255, 255, 0.16)",
  background: active
    ? danger
      ? "rgba(185, 28, 28, 0.68)"
      : "rgba(42, 157, 143, 0.72)"
    : "rgba(30, 41, 59, 0.72)",
  color: "#f8fafc",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap" as const,
});

function SliderControl({
  label,
  value,
  min,
  max,
  step = 0.05,
  suffix = "",
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        fontSize: 11,
        color: "rgba(226, 232, 240, 0.9)",
        whiteSpace: "nowrap",
      }}
    >
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: 76, accentColor: "#38bdf8", cursor: "pointer" }}
      />
      <span style={{ fontVariantNumeric: "tabular-nums", minWidth: 36 }}>
        {format ? format(value) : `${value.toFixed(2)}${suffix}`}
      </span>
    </label>
  );
}

export default function BuilderToolbar() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const selectedRoute = useBoatStore((state) => state.selectedRoute);
  const builderFloor = useBoatStore((state) => state.builderFloor);
  const boatBlueprint = useBoatStore((state) => state.boatBlueprint);
  const setField = useBoatStore((state) => state.setField);
  const setBlueprint = useBoatStore((state) => state.setBlueprint);
  const setBlueprintMeta = useBoatStore((state) => state.setBlueprintMeta);
  const updateBlueprintTile = useBoatStore((state) => state.updateBlueprintTile);
  const updateWindow = useBoatStore((state) => state.updateWindow);
  const removeWindow = useBoatStore((state) => state.removeWindow);
  const setPlayerMode = useBoatStore((state) => state.setPlayerMode);

  const hasEntered = useMultiplayerStore((state) => state.hasEntered);

  const activeTab = useBuilderToolStore((state) => state.activeTab);
  const activeTool = useBuilderToolStore((state) => state.activeTool);
  const wallWidthScale = useBuilderToolStore((state) => state.wallWidthScale);
  const wallHeightScale = useBuilderToolStore((state) => state.wallHeightScale);
  const windowShape = useBuilderToolStore((state) => state.windowShape);
  const selectedWindowId = useBuilderToolStore((state) => state.selectedWindowId);
  const launchError = useBuilderToolStore((state) => state.launchError);
  const setTab = useBuilderToolStore((state) => state.setTab);
  const setTool = useBuilderToolStore((state) => state.setTool);
  const setWallParams = useBuilderToolStore((state) => state.setWallParams);
  const setWindowShape = useBuilderToolStore((state) => state.setWindowShape);
  const setSelectedWindowId = useBuilderToolStore((state) => state.setSelectedWindowId);
  const setLaunchError = useBuilderToolStore((state) => state.setLaunchError);

  if (!hasEntered || gamePhase !== "BOAT_BUILDER") return null;

  const selectedWindow =
    selectedWindowId
      ? boatBlueprint.windows.find((w) => w.id === selectedWindowId) ?? null
      : null;

  const broadcastBlueprint = (bp: BoatBlueprint) => {
    emitStatePatch({ boatBlueprint: bp });
  };

  const patchSelectedWindow = (patch: Partial<BoatWindow>) => {
    if (!selectedWindow) return;
    updateWindow(selectedWindow.id, patch);
    broadcastBlueprint(useBoatStore.getState().boatBlueprint);
  };

  const handleLoadPreset = (factory: () => BoatBlueprint) => {
    const bp = factory();
    setBlueprint(bp);
    setSelectedWindowId(null);
    setLaunchError(null);
    broadcastBlueprint(bp);
  };

  const handleTabClick = (tab: BuilderTab) => {
    setTab(tab);
    if (tab === "delete") setTool("delete");
    else if (tab === "windows") setTool("window");
    else if (tab === "structure") setTool("floor");
    else if (tab === "props") setTool("helm");
  };

  const handleSelectFloor = (floor: 0 | 1 | 2) => {
    setField("builderFloor", floor);
    // If switching to an empty upper floor, jump straight to Deck / Floor tool so
    // the snap-grid immediately appears ready for building (never hidden by Windows tab!).
    const hasFloorHere = Object.entries(boatBlueprint.tiles).some(([k, t]) => {
      const c = parseTileKey(k);
      return c && c.y === floor && t.floor;
    });
    if (!hasFloorHere || activeTool === "window") {
      setTab("structure");
      setTool("floor");
    }
  };

  const handleCopyFloorAbove = () => {
    if (builderFloor === 0) return;
    const prevFloor = builderFloor - 1;
    let added = 0;
    for (const [k, t] of Object.entries(boatBlueprint.tiles)) {
      const c = parseTileKey(k);
      if (!c || c.y !== prevFloor || !t.floor) continue;
      updateBlueprintTile(c.x, builderFloor, c.z, { floor: true });
      added++;
    }
    if (added > 0) {
      broadcastBlueprint(useBoatStore.getState().boatBlueprint);
    }
  };

  const handleSelectRoute = (route: SelectedRoute) => {
    const timeOfDay = route === "moonlight_falls" ? "night" : "sunset";
    setField("selectedRoute", route);
    setField("timeOfDay", timeOfDay);
    emitStatePatch({ selectedRoute: route, timeOfDay });
  };

  const handleDeliverBoat = () => {
    if (!hasHelm(boatBlueprint)) {
      setLaunchError("Place a Helm prop first so you can drive the boat!");
      setTab("props");
      setTool("helm");
      return;
    }

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    window.focus();
    useBuilderToolStore.getState().setDraggingWindow(false);
    resetBoatInput();
    requestCarExit();

    // Place local player & car cleanly outside the Boat Yard facing the open road/car
    // (When connected, server broadcasts `hub:spawn` to sync BOTH players identically!)
    hubPlayerState.x = LANDMARKS.boatYard.returnPlayerPos.x;
    hubPlayerState.z = LANDMARKS.boatYard.returnPlayerPos.z;
    hubPlayerState.rotY = LANDMARKS.boatYard.returnCamYaw;
    hubPlayerState.camYaw = LANDMARKS.boatYard.returnCamYaw;
    resetHubCarTo(
      LANDMARKS.boatYard.parkingPos.x,
      LANDMARKS.boatYard.parkingPos.z,
      LANDMARKS.boatYard.parkingPos.rotY
    );

    setSelectedWindowId(null);
    setLaunchError(null);
    setPlayerMode("ROAMING");
    setField("hubMode", "ROAMING");
    setField("isAnchored", false);
    setField("boatReadyAtDock", true);
    setField("gamePhase", "HUB_FOREST");
    emitStatePatch({
      gamePhase: "HUB_FOREST",
      boatReadyAtDock: true,
      boatBlueprint,
      selectedRoute,
      isAnchored: false,
      driverId: null,
    });
  };

  const showWallSliders = activeTab === "structure" && activeTool === "wall_solid";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 25,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top-center Floor Switcher */}
      <div
        style={{
          position: "absolute",
          top: 18,
          left: "50%",
          transform: "translateX(-50%)",
          display: "flex",
          alignItems: "center",
          gap: 10,
          pointerEvents: "auto",
          flexWrap: "wrap",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            padding: 4,
            borderRadius: 999,
            background: "rgba(15, 23, 42, 0.72)",
            border: "1px solid rgba(255, 255, 255, 0.16)",
            backdropFilter: "blur(12px)",
            gap: 4,
          }}
        >
          {([0, 1, 2] as const).map((floor) => (
            <button
              key={floor}
              type="button"
              onClick={() => handleSelectFloor(floor)}
              style={{
                padding: "7px 13px",
                borderRadius: 999,
                border: "none",
                background:
                  builderFloor === floor
                    ? "rgba(42, 157, 143, 0.85)"
                    : "transparent",
                color: "#f8fafc",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Floor {floor + 1}
            </button>
          ))}
        </div>
      </div>

      {/* Prominent Select River Route panel paired directly above Deliver Boat button */}
      <div
        style={{
          position: "absolute",
          top: 62,
          right: 18,
          width: "min(268px, calc(100vw - 36px))",
          padding: 12,
          borderRadius: 16,
          background: "rgba(15, 23, 42, 0.84)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
          backdropFilter: "blur(14px)",
          boxShadow: "0 14px 36px rgba(0, 0, 0, 0.4)",
          pointerEvents: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          color: "#f8fafc",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "rgba(148, 163, 184, 0.92)",
          }}
        >
          Select River Route
        </div>

        {(["pine_canyon", "moonlight_falls"] as const).map((routeId) => {
          const meta = ROUTE_META[routeId];
          const active = selectedRoute === routeId;
          return (
            <button
              key={routeId}
              type="button"
              onClick={() => handleSelectRoute(routeId)}
              style={{
                textAlign: "left",
                padding: "9px 11px",
                borderRadius: 12,
                border: active
                  ? `1.5px solid ${meta.accent}`
                  : "1px solid rgba(255, 255, 255, 0.14)",
                background: active
                  ? routeId === "moonlight_falls"
                    ? "rgba(79, 70, 229, 0.24)"
                    : "rgba(217, 119, 6, 0.22)"
                  : "rgba(30, 41, 59, 0.55)",
                boxShadow: active ? `0 0 18px ${meta.accent}33` : "none",
                color: "#f8fafc",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                gap: 3,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 700 }}>
                  {meta.title}
                </span>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: active ? meta.accent : "rgba(148, 163, 184, 0.35)",
                    flexShrink: 0,
                  }}
                />
              </div>
              <span
                style={{
                  fontSize: 11,
                  lineHeight: 1.32,
                  color: "rgba(203, 213, 225, 0.85)",
                }}
              >
                {meta.description}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={handleDeliverBoat}
          style={{
            marginTop: 2,
            width: "100%",
            padding: "10px 14px",
            borderRadius: 12,
            border: "1px solid rgba(74, 222, 128, 0.72)",
            background: "rgba(21, 128, 61, 0.9)",
            color: "#fff",
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: "0.02em",
            cursor: "pointer",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.32)",
            whiteSpace: "nowrap",
          }}
        >
          Deliver Boat to Launch Dock →
        </button>
      </div>

      {launchError && (
        <div
          style={{
            position: "absolute",
            top: 72,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "8px 16px",
            borderRadius: 999,
            background: "rgba(153, 27, 27, 0.88)",
            border: "1px solid rgba(248, 113, 113, 0.65)",
            color: "#fecaca",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {launchError}
        </div>
      )}

      {/* Bottom dark-glass Builder Toolbar */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          bottom: 16,
          transform: "translateX(-50%)",
          width: "min(780px, calc(100vw - 24px))",
          padding: "10px 14px",
          borderRadius: 18,
          background: "rgba(15, 23, 42, 0.86)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
          backdropFilter: "blur(14px)",
          boxShadow: "0 16px 40px rgba(0, 0, 0, 0.45)",
          pointerEvents: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          color: "#f8fafc",
          boxSizing: "border-box",
        }}
      >
        {/* Mode Tabs (horizontally scrollable on narrow mobile screens) */}
        <div
          className="builder-scroll"
          style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "nowrap" }}
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabClick(tab.id)}
                style={{
                  padding: "5px 10px",
                  borderRadius: 9,
                  border: "none",
                  background: active
                    ? tab.id === "delete"
                      ? "rgba(220, 38, 38, 0.78)"
                      : tab.id === "windows"
                        ? "rgba(14, 165, 233, 0.78)"
                        : "rgba(255, 255, 255, 0.18)"
                    : "transparent",
                  color: active ? "#fff" : "rgba(203, 213, 225, 0.82)",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {tab.label}
              </button>
            );
          })}
          <div
            style={{
              marginLeft: "auto",
              fontSize: 11,
              color: "rgba(148, 163, 184, 0.88)",
              whiteSpace: "nowrap",
            }}
          >
            {activeTab === "windows"
              ? "Click any wall to add · Drag window to move"
              : "Click blue outer grid to expand"}
          </div>
        </div>

        {/* Active Tab Tool Strip (horizontally scrollable on narrow mobile screens) */}
        <div
          className="builder-scroll"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "nowrap",
            paddingBottom: 2,
          }}
        >
          {activeTab === "structure" && (
            <>
              {STRUCTURE_TOOLS.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setTool(tool.id)}
                  style={chipStyle(activeTool === tool.id)}
                >
                  {tool.label}
                </button>
              ))}
              {builderFloor > 0 && (
                <button
                  type="button"
                  onClick={handleCopyFloorAbove}
                  style={{
                    ...chipStyle(false),
                    border: "1px solid rgba(56, 189, 248, 0.55)",
                    background: "rgba(14, 116, 144, 0.45)",
                  }}
                >
                  + Fill Floor {builderFloor + 1}
                </button>
              )}
            </>
          )}

          {activeTab === "windows" && (
            <>
              <button
                type="button"
                onClick={() => {
                  setWindowShape("rect");
                  setTool("window");
                  if (selectedWindow) patchSelectedWindow({ shape: "rect" });
                }}
                style={chipStyle(
                  selectedWindow ? selectedWindow.shape === "rect" : windowShape === "rect"
                )}
              >
                ▭ Rectangle / Square
              </button>
              <button
                type="button"
                onClick={() => {
                  setWindowShape("circle");
                  setTool("window");
                  if (selectedWindow) patchSelectedWindow({ shape: "circle" });
                }}
                style={chipStyle(
                  selectedWindow
                    ? selectedWindow.shape === "circle"
                    : windowShape === "circle"
                )}
              >
                ◯ Circular
              </button>
              {selectedWindow && (
                <button
                  type="button"
                  onClick={() => {
                    removeWindow(selectedWindow.id);
                    setSelectedWindowId(null);
                    broadcastBlueprint(useBoatStore.getState().boatBlueprint);
                  }}
                  style={{ ...chipStyle(true, true), marginLeft: "auto" }}
                >
                  Remove Window
                </button>
              )}
            </>
          )}

          {activeTab === "props" &&
            PROP_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => setTool(tool.id)}
                style={chipStyle(activeTool === tool.id)}
              >
                {tool.label}
              </button>
            ))}

          {activeTab === "presets" &&
            BOAT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleLoadPreset(preset.create)}
                style={chipStyle(boatBlueprint.name === preset.label)}
              >
                {preset.label}
              </button>
            ))}

          {activeTab === "style" && (
            <>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {WOOD_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Wood color ${hex}`}
                    onClick={() => {
                      setBlueprintMeta({ woodColor: hex });
                      broadcastBlueprint(useBoatStore.getState().boatBlueprint);
                    }}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      border:
                        boatBlueprint.woodColor === hex
                          ? "2px solid #f8fafc"
                          : "1px solid rgba(255,255,255,0.25)",
                      background: hex,
                      cursor: "pointer",
                    }}
                  />
                ))}
              </div>
              <input
                type="text"
                value={boatBlueprint.name}
                maxLength={24}
                onChange={(e) => {
                  setBlueprintMeta({ name: e.target.value });
                  broadcastBlueprint(useBoatStore.getState().boatBlueprint);
                }}
                placeholder="Boat Name"
                style={{
                  marginLeft: 8,
                  flex: 1,
                  minWidth: 160,
                  padding: "7px 12px",
                  borderRadius: 10,
                  border: "1px solid rgba(255,255,255,0.2)",
                  background: "rgba(2,6,23,0.6)",
                  color: "#f8fafc",
                  fontSize: 13,
                  outline: "none",
                }}
              />
            </>
          )}

          {activeTab === "delete" && (
            <button
              type="button"
              onClick={() => setTool("delete")}
              style={chipStyle(activeTool === "delete", true)}
            >
              Delete Tool (Window / Prop / Wall / Roof / Deck)
            </button>
          )}
        </div>

        {/* Selected Window Live Resize & Position Sliders (extend across multiple walls!) */}
        {activeTab === "windows" && selectedWindow && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 14,
              paddingTop: 6,
              borderTop: "1px solid rgba(255, 255, 255, 0.12)",
            }}
          >
            <SliderControl
              label="Width"
              value={selectedWindow.width}
              min={0.4}
              max={6.0}
              step={0.05}
              suffix="m"
              onChange={(width) => patchSelectedWindow({ width })}
            />
            <SliderControl
              label="Height"
              value={selectedWindow.height}
              min={0.35}
              max={1.85}
              step={0.05}
              suffix="m"
              onChange={(height) => patchSelectedWindow({ height })}
            />
            <SliderControl
              label="Slide Along"
              value={selectedWindow.offset}
              min={-4.0}
              max={4.0}
              step={0.05}
              suffix="m"
              onChange={(offset) => patchSelectedWindow({ offset })}
            />
            <SliderControl
              label="Elevation"
              value={selectedWindow.centerY}
              min={0.35}
              max={1.85}
              step={0.05}
              suffix="m"
              onChange={(centerY) => patchSelectedWindow({ centerY })}
            />
          </div>
        )}

        {/* Solid Wall Size Sliders */}
        {showWallSliders && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 14,
              paddingTop: 6,
              borderTop: "1px solid rgba(255, 255, 255, 0.12)",
            }}
          >
            <SliderControl
              label="Wall Width"
              value={wallWidthScale}
              min={0.35}
              max={1.0}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setWallParams({ wallWidthScale: v })}
            />
            <SliderControl
              label="Wall Height"
              value={wallHeightScale}
              min={0.3}
              max={1.0}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setWallParams({ wallHeightScale: v })}
            />
          </div>
        )}
      </div>
    </div>
  );
}
