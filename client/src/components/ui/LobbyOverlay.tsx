import { useState } from "react";
import type { FormEvent } from "react";
import { joinRoom } from "../../network/socketClient";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateRoomCode(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function getInitialRoomCode(): string {
  const params = new URLSearchParams(window.location.search);
  return (params.get("room") || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 12);
}

export default function LobbyOverlay() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const status = useMultiplayerStore((state) => state.status);
  const error = useMultiplayerStore((state) => state.error);
  const setEntered = useMultiplayerStore((state) => state.setEntered);

  const [playerName, setPlayerName] = useState("");
  const [roomCode, setRoomCode] = useState(getInitialRoomCode);
  const [localError, setLocalError] = useState<string | null>(null);

  if (hasEntered) return null;

  const isConnecting = status === "connecting";
  const displayError = localError || error;
  const hasUrlCode = getInitialRoomCode().length > 0;

  const handleCreateTrip = async () => {
    setLocalError(null);
    const name = playerName.trim() || "Captain";
    const code = generateRoomCode();
    setRoomCode(code);
    await joinRoom(code, name);
  };

  const handleJoinRoom = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const code = roomCode.trim().toUpperCase();
    if (!code) {
      setLocalError("Enter a room code to join.");
      return;
    }
    const name = playerName.trim() || "Sailor";
    await joinRoom(code, name);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        background: "rgba(9, 14, 26, 0.45)",
        backdropFilter: "blur(6px)",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 380,
          padding: 28,
          borderRadius: 24,
          background: "rgba(15, 23, 42, 0.78)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.45)",
          backdropFilter: "blur(16px)",
          color: "#f8fafc",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 22 }}>
          <h1
            style={{
              fontSize: 26,
              fontWeight: 700,
              letterSpacing: "0.02em",
              marginBottom: 6,
            }}
          >
            Tiny Tanic
          </h1>
          <p style={{ fontSize: 13, color: "rgba(226, 232, 240, 0.78)" }}>
            {hasUrlCode
              ? `Invited to room ${roomCode}. Enter your name to board!`
              : "Co-op houseboat voyage on the river."}
          </p>
        </div>

        <label
          style={{
            display: "block",
            fontSize: 12,
            color: "rgba(226, 232, 240, 0.75)",
            marginBottom: 6,
          }}
        >
          Your Name
        </label>
        <input
          type="text"
          value={playerName}
          onChange={(e) => setPlayerName(e.target.value)}
          placeholder="e.g. Kabir"
          maxLength={20}
          style={{
            width: "100%",
            padding: "11px 14px",
            borderRadius: 12,
            border: "1px solid rgba(255, 255, 255, 0.18)",
            background: "rgba(2, 6, 23, 0.55)",
            color: "#f8fafc",
            fontSize: 14,
            outline: "none",
            marginBottom: 16,
          }}
        />

        <form onSubmit={handleJoinRoom}>
          <label
            style={{
              display: "block",
              fontSize: 12,
              color: "rgba(226, 232, 240, 0.75)",
              marginBottom: 6,
            }}
          >
            Room Code
          </label>
          <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <input
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="ABC123"
              maxLength={12}
              style={{
                flex: 1,
                padding: "11px 14px",
                borderRadius: 12,
                border: "1px solid rgba(255, 255, 255, 0.18)",
                background: "rgba(2, 6, 23, 0.55)",
                color: "#f8fafc",
                fontSize: 14,
                letterSpacing: "0.08em",
                outline: "none",
              }}
            />
            <button
              type="submit"
              disabled={isConnecting}
              style={{
                padding: "0 18px",
                borderRadius: 12,
                border: "1px solid rgba(134, 239, 172, 0.5)",
                background: "rgba(42, 157, 143, 0.85)",
                color: "#f8fafc",
                fontSize: 14,
                fontWeight: 600,
                cursor: isConnecting ? "wait" : "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {isConnecting ? "..." : "Join Room"}
            </button>
          </div>
        </form>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            margin: "12px 0",
            fontSize: 11,
            color: "rgba(148, 163, 184, 0.75)",
          }}
        >
          <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.12)" }} />
          OR
          <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.12)" }} />
        </div>

        <button
          type="button"
          onClick={handleCreateTrip}
          disabled={isConnecting}
          style={{
            width: "100%",
            padding: "12px 16px",
            borderRadius: 12,
            border: "1px solid rgba(251, 191, 36, 0.55)",
            background: "rgba(217, 119, 6, 0.78)",
            color: "#fff",
            fontSize: 14,
            fontWeight: 600,
            cursor: isConnecting ? "wait" : "pointer",
            marginBottom: 10,
          }}
        >
          {isConnecting ? "Connecting..." : "Create Trip"}
        </button>

        <button
          type="button"
          onClick={() => setEntered(true)}
          style={{
            width: "100%",
            padding: "8px 12px",
            borderRadius: 10,
            border: "none",
            background: "transparent",
            color: "rgba(203, 213, 225, 0.75)",
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          Play Solo (Offline)
        </button>

        {isConnecting && (
          <div
            style={{
              marginTop: 12,
              padding: "9px 12px",
              borderRadius: 10,
              background: "rgba(14, 116, 144, 0.25)",
              border: "1px solid rgba(56, 189, 248, 0.45)",
              color: "#bae6fd",
              fontSize: 12,
              textAlign: "center",
            }}
          >
            Connecting to river server...
          </div>
        )}

        {displayError && (
          <div
            style={{
              marginTop: 12,
              padding: "9px 12px",
              borderRadius: 10,
              background: "rgba(185, 28, 28, 0.25)",
              border: "1px solid rgba(248, 113, 113, 0.45)",
              color: "#fecaca",
              fontSize: 12,
              lineHeight: 1.4,
            }}
          >
            {displayError}
          </div>
        )}
      </div>
    </div>
  );
}
