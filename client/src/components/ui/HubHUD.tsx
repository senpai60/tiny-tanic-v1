import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { boatInput } from "../../store/boatInput";
import type { InputAxes } from "../../store/boatInput";
import { executeHubInteract } from "../../store/hubActions";
import { carPhysics } from "../../store/hubState";
import { useBoatStore } from "../../store/useBoatStore";
import type { HubPrompt } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

const PROMPT_LABELS: Record<Exclude<HubPrompt, null>, string> = {
  ENTER_CAR_DRIVER: "Press [F] to Drive Car",
  ENTER_CAR_PASSENGER: "Press [F] to Ride Passenger",
  EXIT_CAR: "Press [F] to Exit Car",
  ORDER_COFFEE: "Press [F] to Order 2 Coffees ☕",
  BUY_GROCERIES: "Press [F] to Buy Trip Groceries 🛒",
  DISCOVER_OVERLOOK: "Press [F] to Admire Sunset Overlook 🌅",
  OPEN_BUILDER: "Press [F] to Plan Trip & Build Boat",
  BOARD_BOAT: "Press [F] to Board & Launch Voyage",
};

function touchHandlers(axis: keyof InputAxes) {
  return {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      boatInput.touch[axis] = true;
    },
    onPointerUp: () => {
      boatInput.touch[axis] = false;
    },
    onPointerLeave: () => {
      boatInput.touch[axis] = false;
    },
    onPointerCancel: () => {
      boatInput.touch[axis] = false;
    },
  };
}

const padStyle = {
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

export default function HubHUD() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const hubPrompt = useBoatStore((state) => state.hubPrompt);
  const boatReadyAtDock = useBoatStore((state) => state.boatReadyAtDock);
  const hubMode = useBoatStore((state) => state.hubMode);
  const showTouchControls = useBoatStore((state) => state.showTouchControls);
  const tripPrep = useBoatStore((state) => state.tripPrep);
  const hubToast = useBoatStore((state) => state.hubToast);
  const setField = useBoatStore((state) => state.setField);
  const [checklistOpen, setChecklistOpen] = useState(true);
  const speedNumRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!hasEntered || gamePhase !== "HUB_FOREST" || hubMode === "ROAMING") return;
    let rafId = 0;
    const tick = () => {
      if (speedNumRef.current) {
        const kmh = Math.round(Math.abs(carPhysics.speed) * 3.8);
        speedNumRef.current.textContent = String(kmh);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasEntered, gamePhase, hubMode]);

  if (!hasEntered || gamePhase !== "HUB_FOREST") return null;

  const items = [
    { done: tripPrep.coffeePickedUp, label: "Coffee at Roast & Pine", target: "coffee" },
    { done: tripPrep.groceriesBought, label: "Groceries at Valley Mart", target: "grocery" },
    { done: tripPrep.overlookVisited, label: "Sunset Overlook (Bonus)", target: "overlook" },
    { done: tripPrep.boatPlanned, label: "Plan Trip & Build Boat", target: "boatYard" },
    { done: boatReadyAtDock, label: "Drive to River Launch Dock", target: "riverDock" },
  ];

  const doneCount = items.filter((i) => i.done).length;
  const objective = boatReadyAtDock
    ? "Boat ready! Head to River Launch Dock — or cruise Pinehaven."
    : "Explore Pinehaven Valley — grab coffee, groceries & build your boat!";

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
      {/* Top-center objective pill */}
      <div
        style={{
          position: "absolute",
          top: 18,
          left: "50%",
          transform: "translateX(-50%)",
          padding: "8px 16px",
          borderRadius: 999,
          border: boatReadyAtDock
            ? "1px solid rgba(74, 222, 128, 0.6)"
            : "1px solid rgba(251, 191, 36, 0.5)",
          background: "rgba(15, 23, 42, 0.72)",
          backdropFilter: "blur(12px)",
          color: "#f8fafc",
          fontSize: 12.5,
          fontWeight: 600,
          whiteSpace: "nowrap",
          maxWidth: "90vw",
          overflow: "hidden",
          textOverflow: "ellipsis",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
        }}
      >
        {objective}
      </div>

      {/* Collapsible Date Itinerary Checklist (top-left under GPS pill) */}
      <div
        style={{
          position: "absolute",
          top: 232,
          left: 18,
          pointerEvents: "auto",
          borderRadius: 14,
          border: "1px solid rgba(255,255,255,0.16)",
          background: "rgba(9, 17, 30, 0.76)",
          backdropFilter: "blur(12px)",
          color: "#f8fafc",
          width: 214,
          boxShadow: "0 10px 26px rgba(0,0,0,0.38)",
          overflow: "hidden",
        }}
      >
        <button
          type="button"
          onClick={() => setChecklistOpen((v) => !v)}
          style={{
            width: "100%",
            padding: "7px 11px",
            border: "none",
            background: "transparent",
            color: "#fcd34d",
            fontSize: 11,
            fontWeight: 800,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            cursor: "pointer",
          }}
        >
          <span>Date Prep ({doneCount}/{items.length})</span>
          <span>{checklistOpen ? "▾" : "▸"}</span>
        </button>
        {checklistOpen && (
          <div style={{ padding: "0 9px 8px", display: "flex", flexDirection: "column", gap: 4 }}>
            {items.map((it) => (
              <button
                key={it.target}
                type="button"
                onClick={() => setField("gpsTargetId", it.target)}
                style={{
                  textAlign: "left",
                  border: "none",
                  borderRadius: 8,
                  padding: "3px 5px",
                  background: "transparent",
                  color: it.done ? "#86efac" : "#e2e8f0",
                  fontSize: 11,
                  textDecoration: it.done ? "line-through" : "none",
                  cursor: "pointer",
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                }}
              >
                <span>{it.done ? "✓" : "○"}</span>
                <span>{it.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Synced Errand / Discovery Toast */}
      {hubToast && (
        <div
          style={{
            position: "absolute",
            top: 112,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "9px 18px",
            borderRadius: 999,
            border: "1px solid rgba(251, 191, 36, 0.72)",
            background: "rgba(15, 23, 42, 0.9)",
            backdropFilter: "blur(12px)",
            color: "#fef3c7",
            fontSize: 13,
            fontWeight: 700,
            whiteSpace: "nowrap",
            boxShadow: "0 12px 30px rgba(0,0,0,0.45)",
          }}
        >
          {hubToast}
        </div>
      )}

      {/* Contextual [F] interaction prompt (clickable for mobile!) */}
      {hubPrompt && (
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            executeHubInteract();
          }}
          style={{
            position: "absolute",
            top: 62,
            left: "50%",
            transform: "translateX(-50%)",
            pointerEvents: "auto",
            padding: "10px 20px",
            borderRadius: 999,
            border:
              hubPrompt === "BOARD_BOAT"
                ? "1px solid rgba(74, 222, 128, 0.75)"
                : "1px solid rgba(251, 191, 36, 0.7)",
            background:
              hubPrompt === "BOARD_BOAT"
                ? "rgba(21, 128, 61, 0.85)"
                : "rgba(15, 23, 42, 0.82)",
            backdropFilter: "blur(12px)",
            color: "#f8fafc",
            fontSize: 14,
            fontWeight: 700,
            cursor: "pointer",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.34)",
          }}
        >
          {PROMPT_LABELS[hubPrompt]}
        </button>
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
            <button type="button" style={padStyle} {...touchHandlers("left")}>
              ◀
            </button>
            <button type="button" style={padStyle} {...touchHandlers("right")}>
              ▶
            </button>
          </div>

          {/* Minimal Forza-style KM/H speedometer pill while driving */}
          {hubMode !== "ROAMING" && (
            <div
              style={{
                position: "absolute",
                right: 92,
                bottom: 24,
                padding: "7px 14px",
                borderRadius: 14,
                border: "1px solid rgba(255, 255, 255, 0.18)",
                background: "rgba(9, 17, 30, 0.72)",
                backdropFilter: "blur(12px)",
                display: "flex",
                alignItems: "baseline",
                gap: 5,
                boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
              }}
            >
              <span
                ref={speedNumRef}
                style={{
                  fontSize: 26,
                  fontWeight: 800,
                  fontVariantNumeric: "tabular-nums",
                  color: "#f8fafc",
                  lineHeight: 1,
                }}
              >
                0
              </span>
              <span style={{ fontSize: 10, fontWeight: 700, color: "#ffd166" }}>
                KM/H
              </span>
            </div>
          )}

          <div
            style={{
              position: "absolute",
              left: "50%",
              bottom: 28,
              transform: "translateX(-50%)",
              padding: "5px 12px",
              borderRadius: 999,
              background: "rgba(15, 23, 42, 0.42)",
              color: "rgba(248, 250, 252, 0.86)",
              fontSize: 12,
              whiteSpace: "nowrap",
            }}
          >
            {hubMode === "CAR_DRIVER"
              ? "WASD Drive · [C] Camera · [M] Map · [F] Exit"
              : hubMode === "CAR_PASSENGER"
                ? "PASSENGER · [C] Camera · [M] Map · [F] Exit"
                : "PINEHAVEN · WASD Walk · [M] GPS Map · [F] Interact"}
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
            <button type="button" style={padStyle} {...touchHandlers("forward")}>
              ▲
            </button>
            <button type="button" style={padStyle} {...touchHandlers("backward")}>
              ▼
            </button>
          </div>
        </>
      )}
    </div>
  );
}
