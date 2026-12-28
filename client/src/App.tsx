import Scene from "./components/3d/Scene";
import AudioWidget from "./components/ui/AudioWidget";
import BuilderToolbar from "./components/ui/BuilderToolbar";
import ChatDrawer from "./components/ui/ChatDrawer";
import DriveHUD from "./components/ui/DriveHUD";
import ForzaMiniMap from "./components/ui/ForzaMiniMap";
import HubHUD from "./components/ui/HubHUD";
import LobbyOverlay from "./components/ui/LobbyOverlay";
import MobileControls from "./components/ui/MobileControls";
import PhaseFade from "./components/ui/PhaseFade";
import PhaseSwitcher from "./components/ui/PhaseSwitcher";
import RoomBadge from "./components/ui/RoomBadge";

export default function App() {
  return (
    <main style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <Scene />
      <RoomBadge />
      <PhaseSwitcher />
      <HubHUD />
      <ForzaMiniMap />
      <DriveHUD />
      <BuilderToolbar />
      <AudioWidget />
      <MobileControls />
      <ChatDrawer />
      <LobbyOverlay />
      <PhaseFade />
    </main>
  );
}
