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
import PhotoModeHUD from "./components/ui/PhotoModeHUD";
import RoomBadge from "./components/ui/RoomBadge";
import { useBoatStore } from "./store/useBoatStore";

export default function App() {
  const photoMode = useBoatStore((state) => state.photoMode);

  return (
    <main style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <Scene />
      {!photoMode && (
        <>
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
        </>
      )}
      <PhotoModeHUD />
      <PhaseFade />
    </main>
  );
}
