import { Float } from "@react-three/drei";
import { useBoatStore } from "../../store/useBoatStore";
import Cabin from "./parts/Cabin";
import Deck from "./parts/Deck";
import Pontoon from "./parts/Pontoon";
import TrollingMotor from "./parts/TrollingMotor";

export default function Boat() {
  const boatName = useBoatStore((state) => state.boatName);
  const woodColor = useBoatStore((state) => state.woodColor);
  const parts = useBoatStore((state) => state.parts);
  const lanternOn = useBoatStore((state) => state.props.lantern);

  return (
    <Float
      speed={2}
      rotationIntensity={0.12}
      floatIntensity={0.25}
      floatingRange={[-0.04, 0.04]}
    >
      <group>
        {/* Left & Right Pontoons */}
        <Pontoon x={-1.05} />
        <Pontoon x={1.05} />

        {/* Wooden Deck (top surface strictly at y=0.45) */}
        <Deck woodColor={woodColor} />

        {/* Electric Trolling Motor mounted on rear open deck edge [0, 0.45, 2.2] */}
        <TrollingMotor />

        {/* Cabin with Roof, Interior Light & Side Nameplates */}
        {parts.cabin && (
          <Cabin
            boatName={boatName}
            woodColor={woodColor}
            roofStyle={parts.roofStyle}
            windowStyle={parts.windowStyle}
            solarPanel={parts.solarPanel}
            lightOn={lanternOn}
          />
        )}
      </group>
    </Float>
  );
}
