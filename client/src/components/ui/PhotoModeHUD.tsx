import { useBoatStore } from "../../store/useBoatStore";

/**
 * Clean minimal floating controls shown ONLY while Forza-style Photo Mode is active.
 * Captures the live WebGL canvas directly to a PNG download (preserveDrawingBuffer: true).
 */
export default function PhotoModeHUD() {
  const photoMode = useBoatStore((state) => state.photoMode);
  const setField = useBoatStore((state) => state.setField);

  if (!photoMode) return null;

  const handleCapture = () => {
    const canvas = document.querySelector("canvas");
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.download = `tiny-tanic-${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      // Fallback ignored cleanly if browser blocks tainted canvas capture
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        left: "50%",
        bottom: 28,
        transform: "translateX(-50%)",
        zIndex: 70,
        display: "flex",
        alignItems: "center",
        gap: 12,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <button
        type="button"
        onClick={handleCapture}
        style={{
          padding: "11px 22px",
          borderRadius: 999,
          border: "1px solid rgba(251, 191, 36, 0.78)",
          background: "rgba(15, 23, 42, 0.78)",
          backdropFilter: "blur(12px)",
          color: "#fef3c7",
          fontSize: 13,
          fontWeight: 700,
          cursor: "pointer",
          boxShadow: "0 10px 28px rgba(0, 0, 0, 0.4)",
          whiteSpace: "nowrap",
        }}
      >
        Capture PNG
      </button>
      <button
        type="button"
        onClick={() => setField("photoMode", false)}
        style={{
          padding: "11px 20px",
          borderRadius: 999,
          border: "1px solid rgba(255, 255, 255, 0.25)",
          background: "rgba(15, 23, 42, 0.65)",
          backdropFilter: "blur(12px)",
          color: "#f8fafc",
          fontSize: 13,
          fontWeight: 600,
          cursor: "pointer",
          boxShadow: "0 10px 28px rgba(0, 0, 0, 0.35)",
          whiteSpace: "nowrap",
        }}
      >
        Exit Photo Mode
      </button>
    </div>
  );
}
