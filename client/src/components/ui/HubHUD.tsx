import type { PointerEvent } from "react";
import { boatInput } from "../../store/boatInput";
import type { InputAxes } from "../../store/boatInput";
import { executeHubInteract } from "../../store/hubActions";
import { useBoatStore } from "../../store/useBoatStore";
import type { HubPrompt } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

const PROMPT_LABELS: Record<Exclude<HubPrompt, null>, string> = {
  ENTER_CAR_DRIVER: "Press [F] to Drive Car",
  ENTER_CAR_PASSENGER: "Press [F] to Ride Passenger",
  EXIT_CAR: "Press [F] to Exit Car",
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

  if (!hasEntered || gamePhase !== "HUB_FOREST") return null;

  const objective = boatReadyAtDock
    ? "Boat delivered! Drive to the River Launch Dock to board."
    : "Follow the road to the Boat Yard to build your boat.";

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
          fontSize: 13,
          fontWeight: 600,
          whiteSpace: "nowrap",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
        }}
      >
        {objective}
      </div>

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
            top: 64,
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
                : "rgba(15, 23, 42, 0.78)",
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

          <div
            style={{
              position: "absolute",
              left: "50%",
              bottom: 28,
              transform: "translateX(-50%)",
              padding: "5px 12px",
              borderRadius: 999,
              background: "rgba(15, 23, 42, 0.38)",
              color: "rgba(248, 250, 252, 0.8)",
              fontSize: 12,
              whiteSpace: "nowrap",
            }}
          >
            {hubMode === "CAR_DRIVER"
              ? "DRIVING CAR · WASD / Arrows · [F] Exit"
              : hubMode === "CAR_PASSENGER"
                ? "PASSENGER · Enjoy the ride · [F] Exit"
                : "FOREST HUB · WASD to walk · Drag / Q-E to look · [F] Interact"}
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
