import { useRef } from "react";
import type { PointerEvent } from "react";
import { findClimbableTiles, findHelmTile } from "../../config/boatBlueprint";
import {
  executeVoyageInteract,
  toggleAnchor,
} from "../../store/boatActions";
import { boatInput, playerState } from "../../store/boatInput";
import { executeHubInteract } from "../../store/hubActions";
import { useBoatStore } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

const BASE_SIZE = 112;
const KNOB_SIZE = 48;
const MAX_RADIUS = 38;

/**
 * Mobile Virtual Thumb Joystick (zero 60fps React re-renders: mutates boatInput.analog
 * and knob DOM transform directly) + Dynamic bottom-right thumb Action Button.
 */
export default function MobileControls() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const selfId = useMultiplayerStore((state) => state.selfId);
  const driverId = useMultiplayerStore((state) => state.driverId);

  const showTouchControls = useBoatStore((state) => state.showTouchControls);
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const hubPrompt = useBoatStore((state) => state.hubPrompt);
  const playerMode = useBoatStore((state) => state.playerMode);
  const nearHelm = useBoatStore((state) => state.nearHelm);
  const nearLadder = useBoatStore((state) => state.nearLadder);
  const nearStove = useBoatStore((state) => state.nearStove);
  const nearBed = useBoatStore((state) => state.nearBed);
  const nearDrop = useBoatStore((state) => state.nearDrop);
  const nearDockZone = useBoatStore((state) => state.nearDockZone);
  const isAnchored = useBoatStore((state) => state.isAnchored);
  const cookingStartedAt = useBoatStore((state) => state.cookingStartedAt);
  const chickenReady = useBoatStore((state) => state.chickenReady);
  const playerFloor = useBoatStore((state) => state.playerFloor);
  const boatBlueprint = useBoatStore((state) => state.boatBlueprint);

  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const activePointerId = useRef<number | null>(null);

  if (!hasEntered || !showTouchControls || gamePhase === "BOAT_BUILDER") {
    return null;
  }

  const updateStick = (clientX: number, clientY: number) => {
    const base = baseRef.current;
    const knob = knobRef.current;
    if (!base || !knob) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      dx = (dx / dist) * MAX_RADIUS;
      dy = (dy / dist) * MAX_RADIUS;
    }
    knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    // Right = +X, Forward (up on screen) = +Y
    boatInput.analog.x = dx / MAX_RADIUS;
    boatInput.analog.y = -dy / MAX_RADIUS;
  };

  const resetStick = () => {
    activePointerId.current = null;
    boatInput.analog.x = 0;
    boatInput.analog.y = 0;
    if (knobRef.current) {
      knobRef.current.style.transform = "translate3d(0px, 0px, 0)";
    }
  };

  const onStickDown = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== null) return;
    e.preventDefault();
    activePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  };

  const onStickMove = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.preventDefault();
    updateStick(e.clientX, e.clientY);
  };

  const onStickUp = (e: PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    resetStick();
  };

  // Compute dynamic thumb action button label, color & handler
  let action: { label: string; color: string; onTap: () => void } | null = null;

  if (gamePhase === "HUB_FOREST" && hubPrompt) {
    const map: Record<typeof hubPrompt, { label: string; color: string }> = {
      ENTER_CAR_DRIVER: { label: "Drive Car", color: "#f59e0b" },
      ENTER_CAR_PASSENGER: { label: "Ride", color: "#38bdf8" },
      EXIT_CAR: { label: "Exit Car", color: "#fb923c" },
      ORDER_COFFEE: { label: "Coffee ☕", color: "#d97706" },
      BUY_GROCERIES: { label: "Groceries", color: "#10b981" },
      DISCOVER_OVERLOOK: { label: "Overlook", color: "#fb7185" },
      OPEN_BUILDER: { label: "Plan Trip", color: "#eab308" },
      BOARD_BOAT: { label: "Board Boat", color: "#22c55e" },
    };
    action = { ...map[hubPrompt], onTap: executeHubInteract };
  } else if (gamePhase === "RIVER_VOYAGE") {
    const lockedByOther = driverId !== null && driverId !== selfId;
    const isDriving = playerMode === "DRIVING";
    const isChilling = playerMode === "CHILLING";
    const canClimbUp = findClimbableTiles(boatBlueprint).some(
      (c) =>
        c.coord.y === playerFloor &&
        playerFloor < 2 &&
        Math.hypot(playerState.x - c.localX, playerState.z - c.localZ) <= 1.25
    );
    const hasBoatHelm = findHelmTile(boatBlueprint) !== null;

    if (nearDrop) {
      action = {
        label: "Collect",
        color: "#facc15",
        onTap: executeVoyageInteract,
      };
    } else if (isChilling) {
      action = {
        label: "Stand Up",
        color: "#f472b6",
        onTap: executeVoyageInteract,
      };
    } else if (isDriving) {
      action = {
        label: "Leave Helm",
        color: "#f59e0b",
        onTap: executeVoyageInteract,
      };
    } else if (nearLadder) {
      action = {
        label: canClimbUp ? "Climb Up" : "Climb Down",
        color: "#38bdf8",
        onTap: executeVoyageInteract,
      };
    } else if (nearStove) {
      action = {
        label: chickenReady
          ? "Eat 🍗"
          : cookingStartedAt !== null
            ? "Cooking"
            : "Cook",
        color: chickenReady ? "#facc15" : "#fb923c",
        onTap: executeVoyageInteract,
      };
    } else if (nearBed) {
      action = {
        label: "Sit / Chill",
        color: "#f472b6",
        onTap: executeVoyageInteract,
      };
    } else if (nearHelm && hasBoatHelm && !lockedByOther) {
      action = {
        label: "Take Helm",
        color: "#4ade80",
        onTap: executeVoyageInteract,
      };
    }
  }

  const showSecondaryAnchor =
    gamePhase === "RIVER_VOYAGE" &&
    playerMode === "DRIVING" &&
    (isAnchored || nearDockZone);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 26,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Bottom-Left Virtual Analog Thumb Joystick */}
      <div
        ref={baseRef}
        onPointerDown={onStickDown}
        onPointerMove={onStickMove}
        onPointerUp={onStickUp}
        onPointerCancel={onStickUp}
        style={{
          position: "absolute",
          left: 20,
          bottom: 24,
          width: BASE_SIZE,
          height: BASE_SIZE,
          borderRadius: 999,
          border: "1.5px solid rgba(255, 255, 255, 0.25)",
          background: "rgba(15, 23, 42, 0.45)",
          backdropFilter: "blur(8px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          pointerEvents: "auto",
          touchAction: "none",
          boxShadow: "0 8px 26px rgba(0, 0, 0, 0.3)",
        }}
      >
        <div
          ref={knobRef}
          style={{
            width: KNOB_SIZE,
            height: KNOB_SIZE,
            borderRadius: 999,
            border: "1.5px solid rgba(255, 255, 255, 0.55)",
            background: "rgba(248, 250, 252, 0.3)",
            boxShadow: "0 4px 14px rgba(0, 0, 0, 0.35)",
            willChange: "transform",
          }}
        />
      </div>

      {/* Bottom-Right Dynamic Thumb Action Button (+ secondary Anchor button when docked) */}
      <div
        style={{
          position: "absolute",
          right: 22,
          bottom: 28,
          display: "flex",
          alignItems: "flex-end",
          gap: 12,
          pointerEvents: "none",
        }}
      >
        {showSecondaryAnchor && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              toggleAnchor();
            }}
            style={{
              pointerEvents: "auto",
              touchAction: "none",
              width: 68,
              height: 68,
              borderRadius: 999,
              border: "1.5px solid rgba(56, 189, 248, 0.85)",
              background: "rgba(12, 74, 110, 0.82)",
              backdropFilter: "blur(10px)",
              color: "#e0f2fe",
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer",
              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.38)",
            }}
          >
            {isAnchored ? "Raise" : "Anchor"}
          </button>
        )}

        {action && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              action.onTap();
            }}
            style={{
              pointerEvents: "auto",
              touchAction: "none",
              width: 88,
              height: 88,
              borderRadius: 999,
              border: `2px solid ${action.color}`,
              background: "rgba(15, 23, 42, 0.78)",
              backdropFilter: "blur(12px)",
              color: "#f8fafc",
              fontSize: 13,
              fontWeight: 700,
              lineHeight: 1.15,
              textAlign: "center",
              padding: 6,
              cursor: "pointer",
              boxShadow: `0 10px 28px rgba(0, 0, 0, 0.42), 0 0 22px ${action.color}44`,
            }}
          >
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}
