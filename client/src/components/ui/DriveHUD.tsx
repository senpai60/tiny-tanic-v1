import { useEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { findClimbableTiles, findHelmTile } from "../../config/boatBlueprint";
import {
  getChunksForRoute,
  INVENTORY_ITEMS,
  INVENTORY_ORDER,
} from "../../config/chunksConfig";
import { emitStatePatch } from "../../network/socketClient";
import {
  COOK_DURATION_MS,
  executeVoyageInteract,
  releaseHelm,
  toggleAnchor,
} from "../../store/boatActions";
import { boatInput, boatPhysics, playerState } from "../../store/boatInput";
import type { InputAxes } from "../../store/boatInput";
import { useBoatStore } from "../../store/useBoatStore";
import type { TimeOfDay } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

function touchButtonHandlers(axis: keyof InputAxes) {
  const press = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    boatInput.touch[axis] = true;
  };
  const release = () => {
    boatInput.touch[axis] = false;
  };
  return {
    onPointerDown: press,
    onPointerUp: release,
    onPointerLeave: release,
    onPointerCancel: release,
  };
}

const padButtonStyle = {
  width: 56,
  height: 56,
  borderRadius: 16,
  border: "1px solid rgba(255, 255, 255, 0.25)",
  background: "rgba(15, 23, 42, 0.55)",
  backdropFilter: "blur(10px)",
  color: "#f8fafc",
  fontSize: 20,
  fontWeight: 600,
  cursor: "pointer",
  touchAction: "none" as const,
  userSelect: "none" as const,
  WebkitUserSelect: "none" as const,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.25)",
};

const promptBtnStyle = (borderColor: string, bgColor: string, textColor = "#f8fafc") => ({
  padding: "9px 16px",
  borderRadius: 999,
  border: `1px solid ${borderColor}`,
  background: bgColor,
  backdropFilter: "blur(10px)",
  color: textColor,
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
  whiteSpace: "nowrap" as const,
});

const TIME_OPTIONS: Array<{ id: TimeOfDay; label: string }> = [
  { id: "day", label: "Day" },
  { id: "sunset", label: "Sunset" },
  { id: "night", label: "Night" },
];

export default function DriveHUD() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const selectedRoute = useBoatStore((state) => state.selectedRoute);
  const timeOfDay = useBoatStore((state) => state.timeOfDay);
  const playerMode = useBoatStore((state) => state.playerMode);
  const nearHelm = useBoatStore((state) => state.nearHelm);
  const nearLadder = useBoatStore((state) => state.nearLadder);
  const nearStove = useBoatStore((state) => state.nearStove);
  const nearBed = useBoatStore((state) => state.nearBed);
  const nearDrop = useBoatStore((state) => state.nearDrop);
  const nearDockZone = useBoatStore((state) => state.nearDockZone);
  const isAnchored = useBoatStore((state) => state.isAnchored);
  const inventory = useBoatStore((state) => state.inventory);
  const cookingStartedAt = useBoatStore((state) => state.cookingStartedAt);
  const chickenReady = useBoatStore((state) => state.chickenReady);
  const playerFloor = useBoatStore((state) => state.playerFloor);
  const boatBlueprint = useBoatStore((state) => state.boatBlueprint);
  const setField = useBoatStore((state) => state.setField);
  const currentChunkIndex = useBoatStore((state) => state.currentChunkIndex);
  const autoTurningToast = useBoatStore((state) => state.autoTurningToast);
  const activityToast = useBoatStore((state) => state.activityToast);
  const showTouchControls = useBoatStore((state) => state.showTouchControls);
  const isRaining = useBoatStore((state) => state.isRaining);
  const lanternsActive = useBoatStore((state) => state.lanternsActive);

  const routeChunks = getChunksForRoute(selectedRoute);
  const currentChunk = routeChunks[currentChunkIndex] ?? routeChunks[0];

  const selfId = useMultiplayerStore((state) => state.selfId);
  const driverId = useMultiplayerStore((state) => state.driverId);
  const players = useMultiplayerStore((state) => state.players);
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);

  const [hiddenMilestone, setHiddenMilestone] = useState<string | null>(null);
  const isDriving = playerMode === "DRIVING";
  const isChilling = playerMode === "CHILLING";
  const milestoneBanner =
    hasEntered && hiddenMilestone !== currentChunk.milestone
      ? currentChunk.milestone
      : null;

  useEffect(() => {
    if (!hasEntered) return;
    const shown = currentChunk.milestone;
    const id = window.setTimeout(() => setHiddenMilestone(shown), 2800);
    return () => window.clearTimeout(id);
  }, [hasEntered, currentChunk.milestone]);

  const lockedByOther = driverId !== null && driverId !== selfId;
  const driverName =
    lockedByOther && driverId && players[driverId]
      ? players[driverId].name
      : "Someone";

  const speedRef = useRef<HTMLSpanElement>(null);
  const cookBarRef = useRef<HTMLDivElement>(null);
  const cookTextRef = useRef<HTMLSpanElement>(null);

  // Update speed readout directly via DOM ref (zero React re-renders per frame)
  useEffect(() => {
    if (!isDriving && !lockedByOther) return;
    let rafId = 0;
    const tick = () => {
      if (speedRef.current) {
        const knots = Math.max(0, boatPhysics.speed * 1.94384);
        speedRef.current.textContent = `${knots < 0.1 ? "0.0" : knots.toFixed(1)} kn`;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isDriving, lockedByOther]);

  // Update 12s cooking progress bar directly via DOM refs (zero React re-renders)
  useEffect(() => {
    if (cookingStartedAt === null) return;
    let rafId = 0;
    const tick = () => {
      const elapsed = Date.now() - cookingStartedAt;
      const pct = Math.max(0, Math.min(100, (elapsed / COOK_DURATION_MS) * 100));
      const secsLeft = Math.max(0, Math.ceil((COOK_DURATION_MS - elapsed) / 1000));
      if (cookBarRef.current) {
        cookBarRef.current.style.width = `${pct}%`;
      }
      if (cookTextRef.current) {
        cookTextRef.current.textContent = `Cooking Night Trip Chicken... (${secsLeft}s)`;
      }
      if (elapsed < COOK_DURATION_MS) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cookingStartedAt]);

  if (!hasEntered || gamePhase !== "RIVER_VOYAGE") return null;

  const canClimbUp = findClimbableTiles(boatBlueprint).some(
    (c) =>
      c.coord.y === playerFloor &&
      playerFloor < 2 &&
      Math.hypot(playerState.x - c.localX, playerState.z - c.localZ) <= 1.25
  );

  const hasBoatHelm = findHelmTile(boatBlueprint) !== null;

  const onInteractClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    executeVoyageInteract();
  };

  const onLeaveHelmClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    releaseHelm();
  };

  const onAnchorClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    toggleAnchor();
  };

  const onTimeSelect = (tod: TimeOfDay) => {
    setField("timeOfDay", tod);
    emitStatePatch({ timeOfDay: tod });
  };

  const showToast = autoTurningToast || activityToast || milestoneBanner;
  const collectedCount = inventory.length;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 20,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top-left compact Trip Checklist directly under RoomBadge */}
      <div
        style={{
          position: "absolute",
          top: 62,
          left: 18,
          padding: "9px 12px",
          borderRadius: 14,
          border: "1px solid rgba(255, 255, 255, 0.16)",
          background: "rgba(15, 23, 42, 0.68)",
          backdropFilter: "blur(12px)",
          color: "#f8fafc",
          fontSize: 12,
          display: "flex",
          flexDirection: "column",
          gap: 5,
          minWidth: 168,
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.25)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "rgba(148, 163, 184, 0.92)",
            marginBottom: 1,
          }}
        >
          <span>Trip Checklist</span>
          <span>
            {collectedCount}/{INVENTORY_ORDER.length}
          </span>
        </div>
        {INVENTORY_ORDER.map((id) => {
          const item = INVENTORY_ITEMS[id];
          const done = inventory.includes(id);
          return (
            <div
              key={id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 7,
                color: done ? "#bbf7d0" : "rgba(226, 232, 240, 0.78)",
                textDecoration: done ? "line-through" : "none",
                fontWeight: done ? 600 : 500,
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 4,
                  border: done
                    ? "1px solid #4ade80"
                    : `1px solid ${item.color}aa`,
                  background: done ? "rgba(34, 197, 94, 0.35)" : "transparent",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 10,
                  flexShrink: 0,
                  color: "#4ade80",
                }}
              >
                {done ? "✓" : ""}
              </span>
              <span>{item.shortLabel}</span>
            </div>
          );
        })}
      </div>

      {/* Top-right synced Time of Day switcher under PhaseSwitcher */}
      <div
        style={{
          position: "absolute",
          top: 56,
          right: 18,
          display: "flex",
          gap: 3,
          padding: 3,
          borderRadius: 999,
          border: "1px solid rgba(255, 255, 255, 0.18)",
          background: "rgba(15, 23, 42, 0.68)",
          backdropFilter: "blur(12px)",
          pointerEvents: "auto",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.25)",
        }}
      >
        {TIME_OPTIONS.map((opt) => {
          const active = timeOfDay === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onTimeSelect(opt.id)}
              style={{
                padding: "4px 10px",
                borderRadius: 999,
                border: "none",
                background: active
                  ? opt.id === "night"
                    ? "rgba(79, 70, 229, 0.85)"
                    : opt.id === "sunset"
                      ? "rgba(217, 119, 6, 0.85)"
                      : "rgba(14, 165, 233, 0.85)"
                  : "transparent",
                color: active ? "#fff" : "rgba(203, 213, 225, 0.78)",
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {opt.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            const next = !isRaining;
            setField("isRaining", next);
            emitStatePatch({ isRaining: next });
          }}
          style={{
            padding: "4px 10px",
            borderRadius: 999,
            border: "none",
            background: isRaining ? "rgba(14, 165, 233, 0.85)" : "transparent",
            color: isRaining ? "#fff" : "rgba(203, 213, 225, 0.78)",
            fontSize: 11,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Rain
        </button>
        {currentChunkIndex >= 6 && (
          <button
            type="button"
            onClick={() => {
              const next = !lanternsActive;
              setField("lanternsActive", next);
              emitStatePatch({ lanternsActive: next });
            }}
            style={{
              padding: "4px 10px",
              borderRadius: 999,
              border: "none",
              background: lanternsActive ? "rgba(245, 158, 11, 0.85)" : "transparent",
              color: lanternsActive ? "#fff" : "rgba(253, 230, 138, 0.88)",
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Lanterns
          </button>
        )}
      </div>

      {/* Top-center contextual [F] prompts & speedometer */}
      <div
        style={{
          position: "absolute",
          top: 18,
          left: "50%",
          transform: "translateX(-50%)",
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          justifyContent: "center",
          pointerEvents: "auto",
          maxWidth: "min(620px, calc(100vw - 260px))",
        }}
      >
        {/* Supply drop prompt (highest priority when near a glowing crate) */}
        {nearDrop && (
          <button
            type="button"
            onClick={onInteractClick}
            style={promptBtnStyle(
              "rgba(250, 204, 21, 0.75)",
              "rgba(113, 63, 18, 0.82)",
              "#fef9c3"
            )}
          >
            Press [F] to Collect {nearDrop.label}
          </button>
        )}

        {/* Anchor / Raise Anchor prompt while driving ([G] key so [F] always leaves helm!) */}
        {isDriving && (isAnchored || nearDockZone) && (
          <button
            type="button"
            onClick={onAnchorClick}
            style={promptBtnStyle(
              isAnchored
                ? "rgba(56, 189, 248, 0.75)"
                : "rgba(134, 239, 172, 0.75)",
              isAnchored
                ? "rgba(12, 74, 110, 0.82)"
                : "rgba(20, 83, 45, 0.82)"
            )}
          >
            {isAnchored
              ? "Press [G] to Raise Anchor"
              : "Press [G] to Anchor Boat"}
          </button>
        )}

        {/* Chilling on bed exit prompt */}
        {isChilling && (
          <button
            type="button"
            onClick={onInteractClick}
            style={promptBtnStyle(
              "rgba(244, 114, 182, 0.7)",
              "rgba(131, 24, 67, 0.78)"
            )}
          >
            Press [F] to Stand Up
          </button>
        )}

        {/* Ladder / Stairs prompt */}
        {!isDriving && !isChilling && nearLadder && (
          <button
            type="button"
            onClick={onInteractClick}
            style={promptBtnStyle(
              "rgba(125, 211, 252, 0.65)",
              "rgba(15, 23, 42, 0.74)",
              "#e0f2fe"
            )}
          >
            {canClimbUp ? "Press [F] to Go Up" : "Press [F] to Go Down"}
          </button>
        )}

        {/* Stove — Night Trip Chicken prompt */}
        {!isDriving && !isChilling && nearStove && (
          <button
            type="button"
            onClick={onInteractClick}
            style={promptBtnStyle(
              chickenReady
                ? "rgba(250, 204, 21, 0.82)"
                : "rgba(251, 146, 60, 0.72)",
              chickenReady
                ? "rgba(161, 98, 7, 0.88)"
                : "rgba(124, 45, 18, 0.78)"
            )}
          >
            {chickenReady
              ? "Chicken Ready! Press [F] to Eat 🍗"
              : cookingStartedAt !== null
                ? "Cooking..."
                : "Press [F] to Cook Chicken"}
          </button>
        )}

        {/* Bed — Chill Mode prompt */}
        {!isDriving && !isChilling && nearBed && (
          <button
            type="button"
            onClick={onInteractClick}
            style={promptBtnStyle(
              "rgba(244, 114, 182, 0.68)",
              "rgba(15, 23, 42, 0.74)"
            )}
          >
            Press [F] to Sit / Chill
          </button>
        )}

        {/* Helm Take / Leave prompt */}
        {isDriving ? (
          <button
            type="button"
            onClick={onLeaveHelmClick}
            style={promptBtnStyle(
              "rgba(251, 191, 36, 0.68)",
              "rgba(180, 83, 9, 0.78)"
            )}
          >
            Press [F] to Leave Helm
          </button>
        ) : (
          !isChilling &&
          nearHelm &&
          hasBoatHelm &&
          (lockedByOther ? (
            <div
              style={{
                padding: "9px 16px",
                borderRadius: 999,
                border: "1px solid rgba(248, 113, 113, 0.55)",
                background: "rgba(15, 23, 42, 0.74)",
                backdropFilter: "blur(10px)",
                color: "#fecaca",
                fontSize: 13,
                fontWeight: 600,
                boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
              }}
            >
              {driverName} is driving
            </div>
          ) : (
            <button
              type="button"
              onClick={onInteractClick}
              style={promptBtnStyle(
                "rgba(134, 239, 172, 0.58)",
                "rgba(15, 23, 42, 0.72)"
              )}
            >
              Press [F] to Take Helm
            </button>
          ))
        )}

        {(isDriving || lockedByOther) && (
          <div
            style={{
              padding: "8px 13px",
              borderRadius: 999,
              border: "1px solid rgba(255, 255, 255, 0.2)",
              background: "rgba(15, 23, 42, 0.58)",
              backdropFilter: "blur(10px)",
              color: isAnchored ? "#7dd3fc" : "#e2e8f0",
              fontSize: 12,
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              minWidth: 74,
              textAlign: "center",
            }}
          >
            {isAnchored ? "ANCHORED" : <span ref={speedRef}>0.0 kn</span>}
          </div>
        )}
      </div>

      {/* Live 12-second cooking progress bar (zero React re-renders per frame) */}
      {cookingStartedAt !== null && (
        <div
          style={{
            position: "absolute",
            top: 66,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "8px 14px",
            borderRadius: 14,
            border: "1px solid rgba(251, 146, 60, 0.65)",
            background: "rgba(15, 23, 42, 0.82)",
            backdropFilter: "blur(12px)",
            color: "#ffedd5",
            fontSize: 12,
            fontWeight: 600,
            minWidth: 230,
            display: "flex",
            flexDirection: "column",
            gap: 6,
            boxShadow: "0 10px 26px rgba(0, 0, 0, 0.35)",
          }}
        >
          <span ref={cookTextRef} style={{ textAlign: "center" }}>
            Cooking Night Trip Chicken... (12s)
          </span>
          <div
            style={{
              height: 6,
              borderRadius: 999,
              background: "rgba(255, 255, 255, 0.14)",
              overflow: "hidden",
            }}
          >
            <div
              ref={cookBarRef}
              style={{
                width: "0%",
                height: "100%",
                borderRadius: 999,
                background: "linear-gradient(90deg, #f97316, #facc15)",
              }}
            />
          </div>
        </div>
      )}

      {/* Brief chunk milestone toast, activity toast & GTA-style strong current warning */}
      {showToast && (
        <div
          style={{
            position: "absolute",
            top: cookingStartedAt !== null ? 124 : 70,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "8px 16px",
            borderRadius: 999,
            border: autoTurningToast
              ? "1px solid rgba(251, 146, 60, 0.7)"
              : activityToast
                ? "1px solid rgba(134, 239, 172, 0.55)"
                : "1px solid rgba(255, 255, 255, 0.22)",
            background: autoTurningToast
              ? "rgba(124, 45, 18, 0.85)"
              : "rgba(15, 23, 42, 0.74)",
            backdropFilter: "blur(10px)",
            color: "#f8fafc",
            fontSize: 13,
            fontWeight: 600,
            letterSpacing: "0.02em",
            whiteSpace: "nowrap",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.3)",
          }}
        >
          {showToast}
        </div>
      )}

      {/* Legacy discrete touch pads (hidden when analog Virtual Joystick is active) */}
      {!showTouchControls && (
        <>
          <div
            style={{
              position: "absolute",
              left: 20,
              bottom: 22,
              display: "flex",
              gap: 12,
              pointerEvents: "auto",
            }}
          >
            <button
              type="button"
              aria-label={isDriving ? "Steer Left" : "Walk Left"}
              style={padButtonStyle}
              {...touchButtonHandlers("left")}
            >
              ◀
            </button>
            <button
              type="button"
              aria-label={isDriving ? "Steer Right" : "Walk Right"}
              style={padButtonStyle}
              {...touchButtonHandlers("right")}
            >
              ▶
            </button>
          </div>

          <div
            style={{
              position: "absolute",
              left: "50%",
              bottom: 28,
              transform: "translateX(-50%)",
              padding: "5px 12px",
              borderRadius: 999,
              background: "rgba(15, 23, 42, 0.38)",
              color: "rgba(248, 250, 252, 0.78)",
              fontSize: 12,
              letterSpacing: "0.03em",
              whiteSpace: "nowrap",
            }}
          >
            {isDriving
              ? isAnchored
                ? "ANCHORED · [G] Raise Anchor · [F] Leave Helm"
                : nearDockZone
                  ? "DRIVING · [G] Anchor · [F] Leave Helm"
                  : "DRIVING · WASD / Arrows · [F] Leave Helm"
              : isChilling
                ? "CHILLING · [F] Stand Up"
                : lockedByOther
                  ? `ROAMING · ${driverName} is driving`
                  : "ROAMING · WASD to explore boat"}
          </div>

          <div
            style={{
              position: "absolute",
              right: 20,
              bottom: 22,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              pointerEvents: "auto",
            }}
          >
            <button
              type="button"
              aria-label={isDriving ? "Forward" : "Walk Forward"}
              style={padButtonStyle}
              {...touchButtonHandlers("forward")}
            >
              ▲
            </button>
            <button
              type="button"
              aria-label={isDriving ? "Brake" : "Walk Back"}
              title={isDriving ? "Brake" : "Walk Back"}
              style={{
                ...padButtonStyle,
                fontSize: isDriving ? 13 : 20,
                letterSpacing: "0.02em",
              }}
              {...touchButtonHandlers("backward")}
            >
              {isDriving ? "BRK" : "▼"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}