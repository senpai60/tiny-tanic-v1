import Scene from "./components/3d/Scene";
import BuilderToolbar from "./components/ui/BuilderToolbar";
import ChatDrawer from "./components/ui/ChatDrawer";
import DriveHUD from "./components/ui/DriveHUD";
import LobbyOverlay from "./components/ui/LobbyOverlay";
import RoomBadge from "./components/ui/RoomBadge";

export default function App() {
  return (
    <main style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <Scene />
      <RoomBadge />
      <DriveHUD />
      <BuilderToolbar />
      <ChatDrawer />
      <LobbyOverlay />
    </main>
  );
}
