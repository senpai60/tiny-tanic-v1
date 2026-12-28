import { useMemo } from "react";
import * as THREE from "three";
import type { RoofStyle } from "../../../store/useBoatStore";

export interface CabinRoofProps {
  roofStyle: RoofStyle;
  solarPanel?: boolean;
  color?: string;
}

const EXTRUDE_SETTINGS: THREE.ExtrudeGeometryOptions = {
  depth: 2.8,
  bevelEnabled: false,
  curveSegments: 24,
};

export default function CabinRoof({
  roofStyle,
  solarPanel = false,
  color = "#4a3325",
}: CabinRoofProps) {
  // Arch profile: X from -1.2 to +1.2 (width 2.4), flat bottom at y=0, crest at y=0.28
  const curvedShape = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-1.2, 0);
    shape.lineTo(1.2, 0);
    shape.quadraticCurveTo(0, 0.56, -1.2, 0);
    return shape;
  }, []);

  const panelY = roofStyle === "curved" ? 0.3 : 0.115;

  return (
    // Mounted at cabin top (world y=2.15, z=-0.6) -> covers X=2.4, Z=-2.0 to +0.8
    <group position={[0, 1.7, 0]}>
      {roofStyle === "flat" ? (
        <mesh position={[0, 0.05, 0]}>
          <boxGeometry args={[2.4, 0.1, 2.8]} />
          <meshStandardMaterial color={color} roughness={0.75} />
        </mesh>
      ) : (
        <mesh position={[0, 0, -1.4]}>
          <extrudeGeometry args={[curvedShape, EXTRUDE_SETTINGS]} />
          <meshStandardMaterial color={color} roughness={0.7} />
        </mesh>
      )}

      {solarPanel && (
        <group position={[0, panelY, -0.2]}>
          {/* Aluminum frame */}
          <mesh>
            <boxGeometry args={[1.26, 0.03, 0.96]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
          </mesh>
          {/* Photovoltaic glass */}
          <mesh position={[0, 0.018, 0]}>
            <boxGeometry args={[1.18, 0.01, 0.88]} />
            <meshStandardMaterial color="#1d3557" metalness={0.6} roughness={0.2} />
          </mesh>
        </group>
      )}
    </group>
  );
}
