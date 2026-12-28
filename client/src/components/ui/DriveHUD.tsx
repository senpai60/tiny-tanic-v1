import { useEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import { findClimbableTiles, findHelmTile } from "../../config/boatBlueprint";
import { CHUNKS_CONFIG } from "../../config/chunksConfig";
import { emitStatePatch } from "../../network/socketClient";
import { boatInput, boatPhysics, playerState, resetBoatInput } from "../../store/boatInput";
import type { InputAxes } from "../../store/boatInput";
import { useBoatStore } from "../../store/useBoatStore";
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

export default function DriveHUD() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const playerMode = useBoatStore((state) => state.playerMode);
  const nearHelm = useBoatStore((state) => state.nearHelm);
  const nearLadder = useBoatStore((state) => state.nearLadder);
  const playerFloor = useBoatStore((state) => state.playerFloor);
  const boatBlueprint = useBoatStore((state) => state.boatBlueprint);
  const setField = useBoatStore((state) => state.setField);
  const setPlayerMode = useBoatStore((state) => state.setPlayerMode);
  const currentChunkIndex = useBoatStore((state) => state.currentChunkIndex);
  const autoTurningToast = useBoatStore((state) => state.autoTurningToast);
  const currentChunk = CHUNKS_CONFIG[currentChunkIndex] ?? CHUNKS_CONFIG[0];

  const mpStatus = useMultiplayerStore((state) => state.status);
  const selfId = useMultiplayerStore((state) => state.selfId);
  const driverId = useMultiplayerStore((state) => state.driverId);
  const players = useMultiplayerStore((state) => state.players);
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);

  const [hiddenMilestone, setHiddenMilestone] = useState<string | null>(null);
  const isDriving = playerMode === "DRIVING";
  const milestoneBanner =
    hasEntered && hiddenMilestone !== currentChunk.milestone
      ? currentChunk.milestone
      : null;

  // Auto-hide scenic milestone toast after 2.8s without synchronous setState in effect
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

  if (!hasEntered || gamePhase === "BOAT_BUILDER") return null;

  const toggleBuilder = () => {
    resetBoatInput();
    setPlayerMode("ROAMING");
    setField("gamePhase", "BOAT_BUILDER");
    if (mpStatus === "connected") {
      emitStatePatch({ gamePhase: "BOAT_BUILDER", driverId: null });
    }
  };

  const handleClimbLadder = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    const climbables = findClimbableTiles(boatBlueprint);
    const hasUp = climbables.some(
      (c) =>
        c.coord.y === playerFloor &&
        playerFloor < 2 &&
        Math.hypot(playerState.x - c.localX, playerState.z - c.localZ) <= 1.25
    );
    const nextFloor: 0 | 1 | 2 = hasUp
      ? ((playerFloor + 1) as 0 | 1 | 2)
      : ((Math.max(0, playerFloor - 1)) as 0 | 1 | 2);
    playerState.floorLevel = nextFloor;
    setField("playerFloor", nextFloor);
  };

  const canClimbUp = findClimbableTiles(boatBlueprint).some(
    (c) =>
      c.coord.y === playerFloor &&
      playerFloor < 2 &&
      Math.hypot(playerState.x - c.localX, playerState.z - c.localZ) <= 1.25
  );

  const hasBoatHelm = findHelmTile(boatBlueprint) !== null;

  const toggleHelm = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    if (lockedByOther) return;
    resetBoatInput();

    if (isDriving) {
      setPlayerMode("ROAMING");
      if (mpStatus === "connected") {
        emitStatePatch({ driverId: null });
      }
    } else {
      setPlayerMode("DRIVING");
      if (mpStatus === "connected" && selfId) {
        emitStatePatch({ driverId: selfId });
      }
    }
  };

  const showHelmPrompt = isDriving || (nearHelm && hasBoatHelm);
  const showLadderPrompt = !isDriving && nearLadder;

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
      {/* Top-right quick Builder toggle button (Phase 1 test switcher) */}
      <button
        type="button"
        onClick={toggleBuilder}
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          pointerEvents: "auto",
          padding: "8px 14px",
          borderRadius: 999,
          border: "1px solid rgba(255, 255, 255, 0.24)",
          background: "rgba(15, 23, 42, 0.65)",
          backdropFilter: "blur(10px)",
          color: "#f8fafc",
          fontSize: 12,
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        Builder
      </button>

      {/* Top-center mode badge & contextual [F] Helm / Ladder prompts */}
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
        }}
      >
        {showLadderPrompt && (
          <button
            type="button"
            onClick={handleClimbLadder}
            style={{
              padding: "10px 18px",
              borderRadius: 999,
              border: "1px solid rgba(125, 211, 252, 0.65)",
              background: "rgba(15, 23, 42, 0.72)",
              backdropFilter: "blur(10px)",
              color: "#e0f2fe",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
            }}
          >
            {canClimbUp
              ? "Press [F] to Go Up"
              : "Press [F] to Go Down"}
          </button>
        )}

        {showHelmPrompt &&
          (lockedByOther ? (
            <div
              style={{
                padding: "10px 18px",
                borderRadius: 999,
                border: "1px solid rgba(248, 113, 113, 0.55)",
                background: "rgba(15, 23, 42, 0.74)",
                backdropFilter: "blur(10px)",
                color: "#fecaca",
                fontSize: 14,
                fontWeight: 600,
                boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
              }}
            >
              {driverName} is driving
            </div>
          ) : (
            <button
              type="button"
              onClick={toggleHelm}
              style={{
                padding: "10px 18px",
                borderRadius: 999,
                border: isDriving
                  ? "1px solid rgba(251, 191, 36, 0.65)"
                  : "1px solid rgba(134, 239, 172, 0.55)",
                background: isDriving
                  ? "rgba(180, 83, 9, 0.72)"
                  : "rgba(15, 23, 42, 0.68)",
                backdropFilter: "blur(10px)",
                color: "#f8fafc",
                fontSize: 14,
                fontWeight: 600,
                letterSpacing: "0.02em",
                cursor: "pointer",
                boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
              }}
            >
              {isDriving
                ? "Press [F] to Leave Helm"
                : "Press [F] to Take Helm"}
            </button>
          ))}

        {(isDriving || lockedByOther) && (
          <div
            style={{
              padding: "9px 14px",
              borderRadius: 999,
              border: "1px solid rgba(255, 255, 255, 0.2)",
              background: "rgba(15, 23, 42, 0.55)",
              backdropFilter: "blur(10px)",
              color: "#e2e8f0",
              fontSize: 13,
              fontVariantNumeric: "tabular-nums",
              minWidth: 74,
              textAlign: "center",
            }}
          >
            <span ref={speedRef}>0.0 kn</span>
          </div>
        )}
      </div>

      {/* Brief chunk milestone toast & GTA-style strong current warning */}
      {(autoTurningToast || milestoneBanner) && (
        <div
          style={{
            position: "absolute",
            top: 72,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "8px 16px",
            borderRadius: 999,
            border: autoTurningToast
              ? "1px solid rgba(251, 146, 60, 0.7)"
              : "1px solid rgba(255, 255, 255, 0.22)",
            background: autoTurningToast
              ? "rgba(124, 45, 18, 0.82)"
              : "rgba(15, 23, 42, 0.65)",
            backdropFilter: "blur(10px)",
            color: "#f8fafc",
            fontSize: 13,
            fontWeight: 600,
            letterSpacing: "0.02em",
            whiteSpace: "nowrap",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.3)",
          }}
        >
          {autoTurningToast || milestoneBanner}
        </div>
      )}

      {/* Bottom mobile touch controls */}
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

      {/* Subtle mode + keyboard hint */}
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
          ? "DRIVING · WASD / Arrows · [F] Leave"
          : lockedByOther
            ? `ROAMING · ${driverName} is driving`
            : "ROAMING · WASD to walk to motor"}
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
    </div>
  );
}
