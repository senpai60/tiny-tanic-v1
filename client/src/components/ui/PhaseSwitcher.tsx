import { emitStatePatch, requestCarExit } from "../../network/socketClient";
import { resetBoatInput } from "../../store/boatInput";
import { useBoatStore } from "../../store/useBoatStore";
import type { GamePhase } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

const PHASES: Array<{ id: GamePhase; label: string }> = [
  { id: "HUB_FOREST", label: "Forest" },
  { id: "BOAT_BUILDER", label: "Builder" },
  { id: "RIVER_VOYAGE", label: "River" },
];

/**
 * Compact top-right dev phase switcher so all 3 phases can be tested instantly.
 */
export default function PhaseSwitcher() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const setField = useBoatStore((state) => state.setField);
  const setPlayerMode = useBoatStore((state) => state.setPlayerMode);

  if (!hasEntered) return null;

  const switchPhase = (next: GamePhase) => {
    if (next === gamePhase) return;
    resetBoatInput();
    if (gamePhase === "HUB_FOREST") requestCarExit();
    setPlayerMode("ROAMING");
    setField("gamePhase", next);
    emitStatePatch({ gamePhase: next, driverId: null });
  };

  return (
    <div
      style={{
        position: "fixed",
        top: 18,
        right: 18,
        zIndex: 40,
        display: "flex",
        gap: 3,
        padding: 3,
        borderRadius: 999,
        border: "1px solid rgba(255, 255, 255, 0.2)",
        background: "rgba(15, 23, 42, 0.72)",
        backdropFilter: "blur(12px)",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {PHASES.map((p) => {
        const active = gamePhase === p.id;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => switchPhase(p.id)}
            style={{
              padding: "5px 11px",
              borderRadius: 999,
              border: "none",
              background: active ? "rgba(42, 157, 143, 0.85)" : "transparent",
              color: active ? "#fff" : "rgba(203, 213, 225, 0.78)",
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {p.label}
          </button>
        );
      })}
    </div>
  );
}
