import { useState } from "react";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

/**
 * Fixed top-left multiplayer room badge + 1-click invite/copy link button.
 * Stays visible across ALL game phases (BOAT_BUILDER, RIVER_VOYAGE, etc.).
 */
export default function RoomBadge() {
  const hasEntered = useMultiplayerStore((state) => state.hasEntered);
  const mpStatus = useMultiplayerStore((state) => state.status);
  const roomId = useMultiplayerStore((state) => state.roomId);
  const players = useMultiplayerStore((state) => state.players);
  const [copied, setCopied] = useState(false);

  if (!hasEntered) return null;

  if (mpStatus === "error" && roomId) {
    return (
      <div
        style={{
          position: "fixed",
          top: 18,
          left: 18,
          zIndex: 45,
          padding: "8px 14px",
          borderRadius: 999,
          border: "1px solid rgba(248, 113, 113, 0.65)",
          background: "rgba(127, 29, 29, 0.85)",
          backdropFilter: "blur(12px)",
          color: "#fee2e2",
          fontSize: 12,
          fontWeight: 600,
          fontFamily: "system-ui, -apple-system, sans-serif",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
        }}
      >
        Connection lost — reconnecting...
      </div>
    );
  }

  if (mpStatus !== "connected" || !roomId) return null;

  const playerCount = Object.keys(players).length;

  const handleCopyInvite = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set("room", roomId);
    const inviteUrl = url.toString();

    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for browsers where clipboard API is restricted
      const input = document.createElement("input");
      input.value = inviteUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        top: 18,
        left: 18,
        zIndex: 40,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "7px 12px",
        borderRadius: 999,
        border: "1px solid rgba(255, 255, 255, 0.22)",
        background: "rgba(15, 23, 42, 0.72)",
        backdropFilter: "blur(12px)",
        color: "#f8fafc",
        fontSize: 12,
        fontFamily: "system-ui, -apple-system, sans-serif",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.28)",
      }}
    >
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: 999,
          background: "#4ade80",
          flexShrink: 0,
        }}
      />
      <span style={{ fontWeight: 700, letterSpacing: "0.06em" }}>{roomId}</span>
      <span style={{ color: "rgba(203, 213, 225, 0.78)", whiteSpace: "nowrap" }}>
        · {playerCount} aboard
      </span>
      <button
        type="button"
        onClick={handleCopyInvite}
        title="Copy invite link"
        style={{
          marginLeft: 2,
          padding: "4px 10px",
          borderRadius: 999,
          border: copied
            ? "1px solid rgba(74, 222, 128, 0.65)"
            : "1px solid rgba(255, 255, 255, 0.22)",
          background: copied
            ? "rgba(34, 197, 94, 0.28)"
            : "rgba(255, 255, 255, 0.12)",
          color: "#f8fafc",
          fontSize: 11,
          fontWeight: 600,
          cursor: "pointer",
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
          whiteSpace: "nowrap",
        }}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {copied ? (
            <path d="M20 6 9 17l-5-5" />
          ) : (
            <>
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </>
          )}
        </svg>
        <span>{copied ? "Copied!" : "Invite"}</span>
      </button>
    </div>
  );
}
