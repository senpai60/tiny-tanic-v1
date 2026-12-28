import { useEffect, useState } from "react";
import { audioManager } from "../../audio/AudioManager";
import { RADIO_TRACKS } from "../../config/radioTracks";
import { emitStatePatch } from "../../network/socketClient";
import { useBoatStore } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

/**
 * Top-HUD Master Mute/Volume pill + synced dark-glass Car & Cabin Radio widget.
 * Highlights warmly for passengers and non-driving crew members!
 */
export default function AudioWidget() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const hubMode = useBoatStore((state) => state.hubMode);
  const playerMode = useBoatStore((state) => state.playerMode);
  const radio = useBoatStore((state) => state.radio);
  const showTouchControls = useBoatStore((state) => state.showTouchControls);
  const setField = useBoatStore((state) => state.setField);

  const [muted, setMuted] = useState(audioManager.isMuted());
  const [volume, setVolume] = useState(audioManager.getVolume());

  useEffect(() => {
    const unbindUnlock = audioManager.bindUnlock();
    const unsub = audioManager.subscribe(() => {
      setMuted(audioManager.isMuted());
      setVolume(audioManager.getVolume());
    });
    return () => {
      unbindUnlock();
      unsub();
    };
  }, []);

  useEffect(() => {
    audioManager.syncRadio(radio.isPlaying, radio.trackIndex);
  }, [radio.isPlaying, radio.trackIndex]);

  if (!hasEntered) return null;

  const inCar = gamePhase === "HUB_FOREST" && hubMode !== "ROAMING";
  const onBoat = gamePhase === "RIVER_VOYAGE";
  const showRadio = inCar || onBoat;
  const isPassengerOrCrew =
    (inCar && hubMode === "CAR_PASSENGER") ||
    (onBoat && playerMode !== "DRIVING");

  const trackIdx =
    ((radio.trackIndex % RADIO_TRACKS.length) + RADIO_TRACKS.length) %
    RADIO_TRACKS.length;
  const track = RADIO_TRACKS[trackIdx];

  const updateRadio = (next: { isPlaying: boolean; trackIndex: number }) => {
    audioManager.unlock();
    setField("radio", next);
    audioManager.syncRadio(next.isPlaying, next.trackIndex);
    emitStatePatch({ radio: next });
  };

  const togglePlay = () =>
    updateRadio({ isPlaying: !radio.isPlaying, trackIndex: trackIdx });
  const prevTrack = () =>
    updateRadio({
      isPlaying: true,
      trackIndex: (trackIdx - 1 + RADIO_TRACKS.length) % RADIO_TRACKS.length,
    });
  const nextTrack = () =>
    updateRadio({
      isPlaying: true,
      trackIndex: (trackIdx + 1) % RADIO_TRACKS.length,
    });

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 35,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top-right compact Master Mute/Unmute + Volume slider pill */}
      <div
        style={{
          position: "absolute",
          top: 18,
          right: 18,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "5px 11px",
          borderRadius: 999,
          border: "1px solid rgba(255, 255, 255, 0.2)",
          background: "rgba(15, 23, 42, 0.72)",
          backdropFilter: "blur(12px)",
          color: "#f8fafc",
          pointerEvents: "auto",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
        }}
      >
        <button
          type="button"
          onClick={() => audioManager.toggleMute()}
          aria-label={muted ? "Unmute audio" : "Mute audio"}
          title={muted ? "Unmute" : "Mute"}
          style={{
            background: "transparent",
            border: "none",
            color: muted ? "#f87171" : "#f8fafc",
            cursor: "pointer",
            padding: 0,
            display: "inline-flex",
            alignItems: "center",
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            {muted ? (
              <>
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </>
            ) : (
              <>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </>
            )}
          </svg>
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={(e) => audioManager.setVolume(Number(e.target.value))}
          aria-label="Master Volume"
          style={{
            width: 68,
            accentColor: "#38bdf8",
            cursor: "pointer",
          }}
        />
        <button
          type="button"
          onClick={() => setField("showTouchControls", !showTouchControls)}
          aria-label={showTouchControls ? "Hide touch joystick" : "Show touch joystick"}
          title={showTouchControls ? "Touch Controls: ON" : "Touch Controls: OFF"}
          style={{
            marginLeft: 2,
            background: showTouchControls
              ? "rgba(56, 189, 248, 0.25)"
              : "transparent",
            border: "none",
            borderRadius: 999,
            padding: "2px 6px",
            color: showTouchControls ? "#7dd3fc" : "rgba(203, 213, 225, 0.72)",
            fontSize: 11,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          JOY
        </button>
      </div>

      {/* Synced Co-op Car & Cabin Radio Widget */}
      {showRadio && (
        <div
          style={{
            position: "absolute",
            left: 20,
            bottom: showTouchControls ? 156 : 92,
            pointerEvents: "auto",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 12px",
            borderRadius: 15,
            border: isPassengerOrCrew
              ? `1.5px solid ${track.accent}`
              : "1px solid rgba(255, 255, 255, 0.18)",
            background: "rgba(15, 23, 42, 0.8)",
            backdropFilter: "blur(14px)",
            color: "#f8fafc",
            boxShadow: isPassengerOrCrew
              ? `0 10px 28px rgba(0,0,0,0.4), 0 0 18px ${track.accent}33`
              : "0 10px 26px rgba(0,0,0,0.34)",
            maxWidth: 268,
          }}
        >
          <button
            type="button"
            onClick={prevTrack}
            aria-label="Previous track"
            style={{
              background: "rgba(255,255,255,0.1)",
              border: "none",
              color: "#f8fafc",
              borderRadius: 999,
              width: 26,
              height: 26,
              cursor: "pointer",
              fontSize: 11,
              flexShrink: 0,
            }}
          >
            ‹
          </button>

          <button
            type="button"
            onClick={togglePlay}
            aria-label={radio.isPlaying ? "Pause radio" : "Play radio"}
            style={{
              background: radio.isPlaying
                ? track.accent
                : "rgba(255,255,255,0.16)",
              border: "none",
              color: radio.isPlaying ? "#0f172a" : "#f8fafc",
              borderRadius: 999,
              width: 30,
              height: 30,
              cursor: "pointer",
              fontWeight: 800,
              fontSize: 12,
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {radio.isPlaying ? "❚❚" : "▶"}
          </button>

          <button
            type="button"
            onClick={nextTrack}
            aria-label="Next track"
            style={{
              background: "rgba(255,255,255,0.1)",
              border: "none",
              color: "#f8fafc",
              borderRadius: 999,
              width: 26,
              height: 26,
              cursor: "pointer",
              fontSize: 11,
              flexShrink: 0,
            }}
          >
            ›
          </button>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              minWidth: 0,
              lineHeight: 1.25,
            }}
          >
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: track.accent,
                whiteSpace: "nowrap",
              }}
            >
              {inCar ? "Car Radio" : "Cabin Radio"}
              {isPassengerOrCrew ? " · DJ" : ""}
            </span>
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                maxWidth: 132,
              }}
            >
              {track.title}
            </span>
            <span
              style={{
                fontSize: 10,
                color: "rgba(203, 213, 225, 0.78)",
                whiteSpace: "nowrap",
              }}
            >
              {track.artist}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
