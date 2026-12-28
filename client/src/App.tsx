import { Canvas } from "@react-three/fiber";
import { OrbitControls, Sky, Float, Stars } from "@react-three/drei";
import { useControls } from "leva";

function TinyBoat() {
  // Bilkul Unity Inspector jaisa live tweak panel
  const { woodColor, hasCabin, lightOn } = useControls("Boat Builder", {
    woodColor: "#b5651d",
    hasCabin: true,
    lightOn: true,
  });

  return (
    <Float speed={2} rotationIntensity={0.15} floatIntensity={0.3}>
      <group>
        {/* Left & Right Pontoons */}
        <mesh position={[-1.1, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.3, 0.3, 4.5, 16]} />
          <meshStandardMaterial color="#222222" />
        </mesh>
        <mesh position={[1.1, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.3, 0.3, 4.5, 16]} />
          <meshStandardMaterial color="#222222" />
        </mesh>

        {/* Wooden Deck */}
        <mesh position={[0, 0.35, 0]}>
          <boxGeometry args={[2.6, 0.2, 4.4]} />
          <meshStandardMaterial color={woodColor} />
        </mesh>

        {/* Cabin Box */}
        {hasCabin && (
          <group position={[0, 1.35, -0.4]}>
            <mesh>
              <boxGeometry args={[2.2, 1.8, 2.8]} />
              <meshStandardMaterial color={woodColor} />
            </mesh>
            {lightOn && (
              <pointLight
                position={[0, 0.2, 0.5]}
                intensity={8}
                color="#ffb347"
                distance={6}
              />
            )}
          </group>
        )}
      </group>
    </Float>
  );
}

export default function App() {
  const { isNight } = useControls("World", { isNight: false });

  return (
    <div style={{ width: "100vw", height: "100vh" }}>
      <Canvas camera={{ position: [5, 4, 6], fov: 50 }}>
        <color attach="background" args={[isNight ? "#070b14" : "#87ceeb"]} />
        <ambientLight intensity={isNight ? 0.2 : 0.7} />
        <directionalLight
          position={[10, 10, 5]}
          intensity={isNight ? 0.3 : 1.5}
        />

        {isNight ? (
          <Stars radius={80} count={3000} factor={4} />
        ) : (
          <Sky sunPosition={[10, 5, 10]} />
        )}

        <TinyBoat />

        {/* Simple Water Plane */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.1, 0]}>
          <planeGeometry args={[100, 100]} />
          <meshStandardMaterial
            color={isNight ? "#0a192f" : "#1e6091"}
            roughness={0.2}
            metalness={0.5}
          />
        </mesh>

        <OrbitControls maxPolarAngle={Math.PI / 2 - 0.05} />
      </Canvas>
    </div>
  );
}
