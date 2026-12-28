import Scene from "./components/3d/Scene";
import DriveHUD from "./components/ui/DriveHUD";

export default function App() {
  return (
    <main style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <Scene />
      <DriveHUD />
    </main>
  );
}
