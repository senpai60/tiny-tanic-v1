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
import WorldMapModal from "./components/ui/WorldMapModal";
import WorldEditor from "./editor/WorldEditor";
import { useBoatStore } from "./store/useBoatStore";
import { CAN_OPEN_EDITOR, useForestMapStore } from "./store/useForestMapStore";

export default function App() {
  const photoMode = useBoatStore((state) => state.photoMode);
  const editorActive = useForestMapStore((state) => state.editorActive);
  const hideNormalHud = photoMode || editorActive;

  return (
    <main style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <Scene />
      {!hideNormalHud && (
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
      {(CAN_OPEN_EDITOR || editorActive) && <WorldEditor />}
      <WorldMapModal />
      <PhotoModeHUD />
      <PhaseFade />
    </main>
  );
}
