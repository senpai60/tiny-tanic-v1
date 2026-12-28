import { useEffect, useRef } from "react";
import { useBoatStore } from "../../store/useBoatStore";

/**
 * Lightweight ~400ms smooth dark-glass fade veil when transitioning between
 * HUB_FOREST, BOAT_BUILDER, and RIVER_VOYAGE (driven via DOM ref for zero extra renders).
 */
export default function PhaseFade() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const veilRef = useRef<HTMLDivElement>(null);
  const prevPhaseRef = useRef(gamePhase);

  useEffect(() => {
    if (prevPhaseRef.current === gamePhase) return;
    prevPhaseRef.current = gamePhase;

    const el = veilRef.current;
    if (!el) return;

    el.style.transition = "none";
    el.style.opacity = "0.78";
    // Force reflow so transition always triggers cleanly back to 0
    void el.offsetWidth;
    el.style.transition = "opacity 400ms ease-out";
    el.style.opacity = "0";
  }, [gamePhase]);

  return (
    <div
      ref={veilRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        pointerEvents: "none",
        background:
          "radial-gradient(circle at center, rgba(15, 23, 42, 0.88), rgba(2, 6, 23, 0.98))",
        opacity: 0,
      }}
    />
  );
}
