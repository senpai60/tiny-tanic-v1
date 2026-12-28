import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { sendChatMessage } from "../../network/socketClient";
import { useBoatStore } from "../../store/useBoatStore";
import { useMultiplayerStore } from "../../store/useMultiplayerStore";

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ChatDrawer() {
  const status = useMultiplayerStore((state) => state.status);
  const messages = useMultiplayerStore((state) => state.messages);
  const unreadCount = useMultiplayerStore((state) => state.unreadCount);
  const isChatOpen = useMultiplayerStore((state) => state.isChatOpen);
  const setChatOpen = useMultiplayerStore((state) => state.setChatOpen);
  const selfId = useMultiplayerStore((state) => state.selfId);
  const showTouchControls = useBoatStore((state) => state.showTouchControls);

  const [draft, setDraft] = useState("");
  const listEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isChatOpen) {
      listEndRef.current?.scrollIntoView({ behavior: "smooth" });
      inputRef.current?.focus();
    }
  }, [isChatOpen, messages.length]);

  // Only render chat inside an active multiplayer room
  if (status !== "connected") return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    sendChatMessage(text);
    setDraft("");
  };

  const toggleOpen = () => {
    if (isChatOpen) {
      inputRef.current?.blur();
    }
    setChatOpen(!isChatOpen);
  };

  return (
    <div
      style={{
        position: "fixed",
        right: 20,
        bottom: showTouchControls ? 174 : 162,
        zIndex: 30,
        pointerEvents: "none",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: 10,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {isChatOpen && (
        <div
          style={{
            pointerEvents: "auto",
            width: "min(300px, calc(100vw - 40px))",
            height: 290,
            borderRadius: 18,
            background: "rgba(15, 23, 42, 0.82)",
            border: "1px solid rgba(255, 255, 255, 0.18)",
            backdropFilter: "blur(14px)",
            boxShadow: "0 16px 40px rgba(0, 0, 0, 0.4)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            color: "#f8fafc",
          }}
        >
          <div
            style={{
              padding: "10px 14px",
              borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <span>Crew Chat</span>
            <button
              type="button"
              onClick={toggleOpen}
              style={{
                border: "none",
                background: "transparent",
                color: "rgba(226, 232, 240, 0.75)",
                fontSize: 16,
                cursor: "pointer",
                lineHeight: 1,
              }}
              aria-label="Close Chat"
            >
              ×
            </button>
          </div>

          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            {messages.length === 0 ? (
              <div
                style={{
                  fontSize: 12,
                  color: "rgba(148, 163, 184, 0.8)",
                  textAlign: "center",
                  marginTop: 24,
                }}
              >
                Say ahoy to your crew!
              </div>
            ) : (
              messages.map((msg) => {
                const isSelf = msg.senderId === selfId;
                return (
                  <div
                    key={msg.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: isSelf ? "flex-end" : "flex-start",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 10,
                        color: "rgba(203, 213, 225, 0.72)",
                        marginBottom: 2,
                        display: "flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 999,
                          background: msg.senderColor || "#2a9d8f",
                        }}
                      />
                      <span>{msg.senderName}</span>
                      <span>· {formatTime(msg.timestamp)}</span>
                    </div>
                    <div
                      style={{
                        maxWidth: "88%",
                        padding: "7px 10px",
                        borderRadius: 12,
                        background: isSelf
                          ? "rgba(42, 157, 143, 0.8)"
                          : "rgba(30, 41, 59, 0.88)",
                        fontSize: 13,
                        lineHeight: 1.35,
                        wordBreak: "break-word",
                      }}
                    >
                      {msg.text}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            style={{
              padding: 8,
              borderTop: "1px solid rgba(255, 255, 255, 0.1)",
              display: "flex",
              gap: 6,
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Message..."
              maxLength={160}
              style={{
                flex: 1,
                padding: "8px 10px",
                borderRadius: 10,
                border: "1px solid rgba(255, 255, 255, 0.16)",
                background: "rgba(2, 6, 23, 0.6)",
                color: "#f8fafc",
                fontSize: 13,
                outline: "none",
              }}
            />
            <button
              type="submit"
              style={{
                padding: "0 12px",
                borderRadius: 10,
                border: "none",
                background: "#2a9d8f",
                color: "#fff",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Send
            </button>
          </form>
        </div>
      )}

      {/* Floating chat toggle button with unread badge */}
      <button
        type="button"
        onClick={toggleOpen}
        aria-label="Toggle Chat"
        style={{
          pointerEvents: "auto",
          position: "relative",
          padding: "10px 16px",
          borderRadius: 999,
          border: "1px solid rgba(255, 255, 255, 0.25)",
          background: "rgba(15, 23, 42, 0.68)",
          backdropFilter: "blur(10px)",
          color: "#f8fafc",
          fontSize: 13,
          fontWeight: 600,
          cursor: "pointer",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.3)",
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        <span>Chat</span>
        {unreadCount > 0 && (
          <span
            style={{
              minWidth: 18,
              height: 18,
              padding: "0 5px",
              borderRadius: 999,
              background: "#e76f51",
              color: "#fff",
              fontSize: 11,
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>
    </div>
  );
}
