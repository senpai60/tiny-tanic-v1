import { useMemo, useState } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import {
  FLOOR_HEIGHT,
  floorTopY,
  getExpandableGridCells,
  gridToLocalX,
  gridToLocalZ,
  normalizeWall,
  TILE_SIZE,
  tileKey,
} from "../../../config/boatBlueprint";
import type { WallConfig, WallEdge } from "../../../config/boatBlueprint";
import { audioManager } from "../../../audio/AudioManager";
import { emitStatePatch } from "../../../network/socketClient";
import { useBuilderToolStore } from "../../../store/builderToolState";
import { useBoatStore } from "../../../store/useBoatStore";

interface HoverTarget {
  x: number;
  z: number;
  edge: WallEdge;
}

function detectWallEdge(
  localHitX: number,
  localHitZ: number,
  cellCenterX: number,
  cellCenterZ: number
): WallEdge {
  const dx = localHitX - cellCenterX;
  const dz = localHitZ - cellCenterZ;
  if (Math.abs(dx) > Math.abs(dz)) {
    return dx >= 0 ? "E" : "W";
  }
  return dz >= 0 ? "S" : "N";
}

function getEdgeTransform(
  cx: number,
  cy: number,
  cz: number,
  height: number,
  edge: WallEdge
): { pos: [number, number, number]; rotY: number } {
  const half = TILE_SIZE / 2;
  switch (edge) {
    case "N":
      return { pos: [cx, cy + height / 2, cz - half], rotY: 0 };
    case "S":
      return { pos: [cx, cy + height / 2, cz + half], rotY: 0 };
    case "E":
      return { pos: [cx + half, cy + height / 2, cz], rotY: Math.PI / 2 };
    case "W":
      return { pos: [cx - half, cy + height / 2, cz], rotY: Math.PI / 2 };
  }
}

/**
 * Expandable Fortnite-style 3D snap-grid overlay.
 * When the Window tool is active, clicks pass cleanly through to solid walls
 * so players can place standalone rect/circle windows anywhere on any wall.
 */
export default function BuilderGrid() {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const builderFloor = useBoatStore((state) => state.builderFloor);
  const boatBlueprint = useBoatStore((state) => state.boatBlueprint);
  const updateBlueprintTile = useBoatStore((state) => state.updateBlueprintTile);

  const activeTool = useBuilderToolStore((state) => state.activeTool);
  const wallWidthScale = useBuilderToolStore((state) => state.wallWidthScale);
  const wallHeightScale = useBuilderToolStore((state) => state.wallHeightScale);
  const isDraggingWindow = useBuilderToolStore((state) => state.isDraggingWindow);

  const [hover, setHover] = useState<HoverTarget | null>(null);

  const cells = useMemo(
    () => getExpandableGridCells(boatBlueprint, builderFloor),
    [boatBlueprint, builderFloor]
  );

  // Hide floor grid hit-planes during Window placement/dragging so clicks hit walls directly
  if (gamePhase !== "BOAT_BUILDER" || activeTool === "window" || isDraggingWindow) {
    return null;
  }

  const y = floorTopY(builderFloor);
  const ghostColor = activeTool === "delete" ? "#ef4444" : "#22c55e";

  const applyTool = (target: HoverTarget) => {
    const { x, z, edge } = target;
    const edgeKey = `wall${edge}` as "wallN" | "wallS" | "wallE" | "wallW";
    const bp = useBoatStore.getState().boatBlueprint;
    const existing = bp.tiles[tileKey(x, builderFloor, z)];

    switch (activeTool) {
      case "floor":
        updateBlueprintTile(x, builderFloor, z, { floor: true });
        break;
      case "wall_solid": {
        const cfg: WallConfig = {
          type: "solid",
          widthScale: wallWidthScale,
          heightScale: wallHeightScale,
        };
        updateBlueprintTile(x, builderFloor, z, { [edgeKey]: cfg });
        break;
      }
      case "roof_flat":
        updateBlueprintTile(x, builderFloor, z, { roof: "flat" });
        break;
      case "roof_curved":
        updateBlueprintTile(x, builderFloor, z, { roof: "curved" });
        break;
      case "helm": {
        for (const [k, t] of Object.entries(bp.tiles)) {
          if (t.prop === "helm") {
            const parts = k.split(",").map(Number);
            if (parts.length === 3) {
              updateBlueprintTile(parts[0], parts[1], parts[2], { prop: "none" });
            }
          }
        }
        updateBlueprintTile(x, builderFloor, z, { floor: true, prop: "helm" });
        break;
      }
      case "bed":
      case "stove":
      case "stairs":
      case "ladder":
      case "lantern":
      case "fairy_lights":
      case "campfire_chair":
        updateBlueprintTile(x, builderFloor, z, { floor: true, prop: activeTool });
        break;
      case "delete":
        if (!existing) return;
        if (existing.prop && existing.prop !== "none") {
          updateBlueprintTile(x, builderFloor, z, { prop: "none" });
        } else if (normalizeWall(existing[edgeKey]) !== null) {
          updateBlueprintTile(x, builderFloor, z, { [edgeKey]: "none" });
        } else if (existing.roof) {
          updateBlueprintTile(x, builderFloor, z, { roof: false });
        } else {
          updateBlueprintTile(x, builderFloor, z, { floor: false });
        }
        break;
    }

    if (activeTool === "delete") audioManager.playRemove();
    else audioManager.playPlace();

    emitStatePatch({ boatBlueprint: useBoatStore.getState().boatBlueprint });
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>, gx: number, gz: number) => {
    e.stopPropagation();
    const cx = gridToLocalX(gx);
    const cz = gridToLocalZ(gz);
    setHover({ x: gx, z: gz, edge: detectWallEdge(e.point.x, e.point.z, cx, cz) });
  };

  const handleClick = (e: ThreeEvent<MouseEvent>, gx: number, gz: number) => {
    e.stopPropagation();
    const cx = gridToLocalX(gx);
    const cz = gridToLocalZ(gz);
    applyTool({ x: gx, z: gz, edge: detectWallEdge(e.point.x, e.point.z, cx, cz) });
  };

  return (
    <group onPointerOut={() => setHover(null)}>
      {cells.map(({ gx, gz, cx, cz }) => {
        const isHovered = hover?.x === gx && hover?.z === gz;
        const hasFloorHere = Boolean(boatBlueprint.tiles[tileKey(gx, builderFloor, gz)]?.floor);
        return (
          <group key={`${gx}-${gz}`}>
            <mesh
              position={[cx, y + 0.025, cz]}
              rotation={[-Math.PI / 2, 0, 0]}
              onPointerMove={(e) => handlePointerMove(e, gx, gz)}
              onClick={(e) => handleClick(e, gx, gz)}
            >
              <planeGeometry args={[TILE_SIZE - 0.04, TILE_SIZE - 0.04]} />
              <meshBasicMaterial
                color={isHovered ? ghostColor : hasFloorHere ? "#cbd5e1" : "#38bdf8"}
                transparent
                opacity={isHovered ? 0.24 : hasFloorHere ? 0.07 : 0.11}
                depthWrite={false}
              />
            </mesh>
            <mesh
              position={[cx, y + 0.028, cz]}
              rotation={[-Math.PI / 2, 0, Math.PI / 4]}
            >
              <ringGeometry args={[TILE_SIZE * 0.64, TILE_SIZE * 0.67, 4]} />
              <meshBasicMaterial
                color={isHovered ? ghostColor : hasFloorHere ? "#94a3b8" : "#38bdf8"}
                transparent
                opacity={isHovered ? 0.72 : hasFloorHere ? 0.2 : 0.32}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}

      {hover && (() => {
        const cx = gridToLocalX(hover.x);
        const cz = gridToLocalZ(hover.z);

        if (activeTool === "wall_solid") {
          const w = TILE_SIZE * wallWidthScale;
          const h = FLOOR_HEIGHT * wallHeightScale;
          const { pos, rotY } = getEdgeTransform(cx, y, cz, h, hover.edge);
          return (
            <mesh position={pos} rotation={[0, rotY, 0]}>
              <boxGeometry args={[w, h, 0.12]} />
              <meshBasicMaterial
                color={ghostColor}
                transparent
                opacity={0.44}
                depthWrite={false}
              />
            </mesh>
          );
        }

        if (activeTool === "roof_flat") {
          return (
            <mesh position={[cx, y + FLOOR_HEIGHT + 0.06, cz]}>
              <boxGeometry args={[TILE_SIZE + 0.14, 0.12, TILE_SIZE + 0.14]} />
              <meshBasicMaterial
                color={ghostColor}
                transparent
                opacity={0.44}
                depthWrite={false}
              />
            </mesh>
          );
        }

        if (activeTool === "roof_curved") {
          return (
            <mesh position={[cx, y + FLOOR_HEIGHT + 0.16, cz]}>
              <boxGeometry args={[TILE_SIZE + 0.14, 0.32, TILE_SIZE + 0.14]} />
              <meshBasicMaterial
                color={ghostColor}
                transparent
                opacity={0.4}
                depthWrite={false}
              />
            </mesh>
          );
        }

        if (activeTool === "floor" || activeTool === "delete") {
          return (
            <mesh position={[cx, y - 0.06, cz]}>
              <boxGeometry args={[TILE_SIZE, 0.18, TILE_SIZE]} />
              <meshBasicMaterial
                color={ghostColor}
                transparent
                opacity={0.42}
                depthWrite={false}
              />
            </mesh>
          );
        }

        const propHeight =
          activeTool === "ladder" || activeTool === "stairs"
            ? FLOOR_HEIGHT
            : activeTool === "lantern"
              ? 1.1
              : activeTool === "fairy_lights"
                ? 2.0
                : activeTool === "campfire_chair"
                  ? 0.86
                  : 0.72;
        return (
          <mesh position={[cx, y + propHeight / 2, cz]}>
            <boxGeometry args={[0.78, propHeight, 0.78]} />
            <meshBasicMaterial
              color={ghostColor}
              transparent
              opacity={0.42}
              depthWrite={false}
            />
          </mesh>
        );
      })()}
    </group>
  );
}
