import Scene from "./components/3d/Scene";
import ChatDrawer from "./components/ui/ChatDrawer";
import DriveHUD from "./components/ui/DriveHUD";
import LobbyOverlay from "./components/ui/LobbyOverlay";

export default function App() {
  return (
    <main style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <Scene />
      <DriveHUD />
      <ChatDrawer />
      <LobbyOverlay />
    </main>
  );
}
