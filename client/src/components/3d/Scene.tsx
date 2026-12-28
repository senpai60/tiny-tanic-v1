import { OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import Boat from "./Boat";
import World from "./World";

export default function Scene() {
  return (
    <Canvas camera={{ position: [4.5, 3.2, 5.5], fov: 50 }}>
      <World />
      <Boat />
      <OrbitControls
        target={[0, 1.0, -0.2]}
        maxPolarAngle={Math.PI / 2 - 0.05}
        minDistance={2.5}
        maxDistance={25}
      />
    </Canvas>
  );
}
