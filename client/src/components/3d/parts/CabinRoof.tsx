import { useMemo } from "react";
import * as THREE from "three";
import { BOAT_DIMS } from "../../../config/boatDimensions";
import type { RoofStyle } from "../../../store/useBoatStore";

export interface CabinRoofProps {
  roofStyle: RoofStyle;
  solarPanel?: boolean;
  color?: string;
}

const ROOF_WIDTH = BOAT_DIMS.cabin.width + 0.3; // 3.5m
const ROOF_HALF_W = ROOF_WIDTH / 2; // 1.75m
const ROOF_DEPTH = BOAT_DIMS.cabin.length + 0.3; // 4.1m

const EXTRUDE_SETTINGS: THREE.ExtrudeGeometryOptions = {
  depth: ROOF_DEPTH,
  bevelEnabled: false,
  curveSegments: 24,
};

export default function CabinRoof({
  roofStyle,
  solarPanel = false,
  color = "#4a3325",
}: CabinRoofProps) {
  // Arch profile: X from -1.75 to +1.75 (width 3.5m), flat bottom at y=0, crest at y=0.36m
  const curvedShape = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-ROOF_HALF_W, 0);
    shape.lineTo(ROOF_HALF_W, 0);
    shape.quadraticCurveTo(0, 0.72, -ROOF_HALF_W, 0);
    return shape;
  }, []);

  const panelY = roofStyle === "curved" ? 0.38 : 0.135;

  return (
    <group position={[0, BOAT_DIMS.cabin.height, 0]}>
      {roofStyle === "flat" ? (
        <mesh position={[0, 0.06, 0]}>
          <boxGeometry args={[ROOF_WIDTH, 0.12, ROOF_DEPTH]} />
          <meshStandardMaterial color={color} roughness={0.75} />
        </mesh>
      ) : (
        <mesh position={[0, 0, -ROOF_DEPTH / 2]}>
          <extrudeGeometry args={[curvedShape, EXTRUDE_SETTINGS]} />
          <meshStandardMaterial color={color} roughness={0.7} />
        </mesh>
      )}

      {solarPanel && (
        <group position={[0, panelY, -0.2]}>
          <mesh>
            <boxGeometry args={[1.65, 0.035, 1.25]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <boxGeometry args={[1.55, 0.01, 1.15]} />
            <meshStandardMaterial color="#1d3557" metalness={0.6} roughness={0.2} />
          </mesh>
        </group>
      )}
    </group>
  );
}
