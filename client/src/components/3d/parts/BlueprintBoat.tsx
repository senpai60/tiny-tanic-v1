import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Text } from "@react-three/drei";
import * as THREE from "three";
import {
  FLOOR_HEIGHT,
  floorTopY,
  gridToLocalX,
  gridToLocalZ,
  normalizeRoof,
  normalizeWall,
  parseTileKey,
  TILE_SIZE,
  tileKey,
  WALL_THICKNESS,
} from "../../../config/boatBlueprint";
import type {
  BlueprintTile,
  BoatBlueprint,
  BoatWindow,
  WallConfig,
  WallEdge,
} from "../../../config/boatBlueprint";
import { audioManager } from "../../../audio/AudioManager";
import { emitStatePatch } from "../../../network/socketClient";
import { useBoatStore } from "../../../store/useBoatStore";
import { useBuilderToolStore } from "../../../store/builderToolState";
import {
  brightenWoodTint,
  useWoodPBR,
  WOOD_NORMAL_SCALE,
} from "../../../hooks/usePBRTextures";
import TrollingMotor from "./TrollingMotor";

const STEAM_OFFSETS = [
  { x: -0.04, z: 0.02, phase: 0.0 },
  { x: 0.05, z: -0.03, phase: 0.2 },
  { x: 0.0, z: 0.04, phase: 0.4 },
  { x: -0.05, z: -0.02, phase: 0.6 },
  { x: 0.03, z: 0.03, phase: 0.8 },
];

// ---------- 1. Architectural Extruded Arched Barrel-Vault Roof ----------

interface RoofVault {
  id: string;
  centerX: number;
  baseY: number;
  minZ: number;
  width: number;
  depth: number;
  archHeight: number;
}

function computeRoofVaults(blueprint: BoatBlueprint): RoofVault[] {
  const visited = new Set<string>();
  const vaults: RoofVault[] = [];

  for (const [key, tile] of Object.entries(blueprint.tiles)) {
    if (normalizeRoof(tile.roof) !== "curved" || visited.has(key)) continue;
    const start = parseTileKey(key);
    if (!start) continue;

    // Never render a curved arch roof directly under an occupied upper deck floor
    if (blueprint.tiles[tileKey(start.x, start.y + 1, start.z)]?.floor) {
      continue;
    }

    const queue = [start];
    visited.add(key);
    let minGx = start.x;
    let maxGx = start.x;
    let minGz = start.z;
    let maxGz = start.z;

    while (queue.length > 0) {
      const c = queue.pop()!;
      minGx = Math.min(minGx, c.x);
      maxGx = Math.max(maxGx, c.x);
      minGz = Math.min(minGz, c.z);
      maxGz = Math.max(maxGz, c.z);

      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nk = tileKey(c.x + dx, c.y, c.z + dz);
        const hasUpperFloor = Boolean(
          blueprint.tiles[tileKey(c.x + dx, c.y + 1, c.z + dz)]?.floor
        );
        if (
          !visited.has(nk) &&
          normalizeRoof(blueprint.tiles[nk]?.roof) === "curved" &&
          !hasUpperFloor
        ) {
          visited.add(nk);
          queue.push({ x: c.x + dx, y: c.y, z: c.z + dz });
        }
      }
    }

    const minX = gridToLocalX(minGx) - TILE_SIZE / 2 - 0.14;
    const maxX = gridToLocalX(maxGx) + TILE_SIZE / 2 + 0.14;
    const minZ = gridToLocalZ(minGz) - TILE_SIZE / 2 - 0.14;
    const maxZ = gridToLocalZ(maxGz) + TILE_SIZE / 2 + 0.14;
    const width = maxX - minX;
    const depth = maxZ - minZ;

    vaults.push({
      id: `vault-${start.y}-${minGx}-${minGz}`,
      centerX: (minX + maxX) / 2,
      baseY: floorTopY(start.y) + FLOOR_HEIGHT,
      minZ,
      width,
      depth,
      archHeight: Math.min(0.46, 0.24 + width * 0.045),
    });
  }

  return vaults;
}

function BarrelVaultRoof({ vault }: { vault: RoofVault }) {
  const roofWood = useWoodPBR(2, 2);
  const geometry = useMemo(() => {
    const hw = vault.width / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.quadraticCurveTo(0, vault.archHeight * 2, -hw, 0);
    return new THREE.ExtrudeGeometry(shape, {
      depth: vault.depth,
      bevelEnabled: false,
      curveSegments: 22,
    });
  }, [vault.width, vault.depth, vault.archHeight]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <group position={[vault.centerX, vault.baseY, vault.minZ]}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial
          color="#a88874"
          map={roofWood.map}
          normalMap={roofWood.normalMap}
          normalScale={WOOD_NORMAL_SCALE}
          roughnessMap={roofWood.roughnessMap}
          roughness={0.85}
        />
      </mesh>
      <mesh position={[0, -0.04, vault.depth / 2]}>
        <boxGeometry args={[vault.width, 0.08, vault.depth]} />
        <meshStandardMaterial color="#3b2618" roughness={0.85} />
      </mesh>
    </group>
  );
}

// ---------- 2. Continuous Wall Spans with Real Cutout Holes for Standalone Windows ----------

interface WallSpan {
  id: string;
  floor: 0 | 1 | 2;
  axis: "x" | "z";
  lineCoord: number; // world Z if axis="x", world X if axis="z"
  baseY: number;
  minU: number;
  maxU: number;
  height: number;
  windows: BoatWindow[];
}

function computeWallSpans(blueprint: BoatBlueprint): WallSpan[] {
  const buckets = new Map<
    string,
    Array<{ idx: number; pos: number; floor: 0 | 1 | 2; axis: "x" | "z"; fixed: number; cfg: WallConfig }>
  >();

  const half = TILE_SIZE / 2;

  for (const [key, tile] of Object.entries(blueprint.tiles)) {
    const c = parseTileKey(key);
    if (!c) continue;
    const cx = gridToLocalX(c.x);
    const cz = gridToLocalZ(c.z);
    const floor = (c.y === 2 ? 2 : c.y === 1 ? 1 : 0) as 0 | 1 | 2;

    const edges: Array<{ edge: WallEdge; cfg: WallConfig | null; axis: "x" | "z"; fixed: number; idx: number; pos: number }> = [
      { edge: "N", cfg: normalizeWall(tile.wallN), axis: "x", fixed: cz - half, idx: c.x, pos: cx },
      { edge: "S", cfg: normalizeWall(tile.wallS), axis: "x", fixed: cz + half, idx: c.x, pos: cx },
      { edge: "W", cfg: normalizeWall(tile.wallW), axis: "z", fixed: cx - half, idx: c.z, pos: cz },
      { edge: "E", cfg: normalizeWall(tile.wallE), axis: "z", fixed: cx + half, idx: c.z, pos: cz },
    ];

    for (const item of edges) {
      if (!item.cfg) continue;
      // Group contiguous solid wall edges sharing the same floor, axis, line, and height
      const bKey = `${floor}:${item.axis}:${item.fixed.toFixed(2)}:${item.cfg.heightScale.toFixed(2)}:${item.cfg.widthScale.toFixed(2)}`;
      const arr = buckets.get(bKey) ?? [];
      arr.push({ idx: item.idx, pos: item.pos, floor, axis: item.axis, fixed: item.fixed, cfg: item.cfg });
      buckets.set(bKey, arr);
    }
  }

  const allWindows = blueprint.windows ?? [];
  const spans: WallSpan[] = [];

  for (const [bKey, list] of buckets.entries()) {
    list.sort((a, b) => a.idx - b.idx);
    let i = 0;
    while (i < list.length) {
      let j = i;
      // Merge consecutive full-width tiles into one seamless continuous wall
      if (list[i].cfg.widthScale >= 0.99) {
        while (j + 1 < list.length && list[j + 1].idx === list[j].idx + 1) {
          j++;
        }
      }
      const first = list[i];
      const last = list[j];
      const hw = (TILE_SIZE * first.cfg.widthScale) / 2;
      const minU = first.pos - hw;
      const maxU = last.pos + hw;
      const height = FLOOR_HEIGHT * first.cfg.heightScale;

      const attachedWindows = allWindows.filter(
        (w) =>
          w.floor === first.floor &&
          w.axis === first.axis &&
          Math.abs(w.lineCoord - first.fixed) < 0.08 &&
          w.offset + w.width / 2 > minU + 0.02 &&
          w.offset - w.width / 2 < maxU - 0.02
      );

      spans.push({
        id: `span-${bKey}-${first.idx}`,
        floor: first.floor,
        axis: first.axis,
        lineCoord: first.fixed,
        baseY: floorTopY(first.floor),
        minU,
        maxU,
        height,
        windows: attachedWindows,
      });
      i = j + 1;
    }
  }

  return spans;
}

function clampHole(w: BoatWindow, midU: number, halfLen: number, wallH: number) {
  const margin = 0.06;
  const maxW = Math.max(0.2, halfLen * 2 - margin * 2);
  const maxH = Math.max(0.18, wallH - margin * 2);
  const width = Math.min(maxW, Math.max(0.2, w.width));
  const height = Math.min(maxH, Math.max(0.18, w.height));
  const hw = width / 2;
  const hh = height / 2;
  const hx = Math.max(-halfLen + margin + hw, Math.min(halfLen - margin - hw, w.offset - midU));
  const hy = Math.max(margin + hh, Math.min(wallH - margin - hh, w.centerY));
  return { hx, hy, width, height, hw, hh };
}

function WallSpanMesh({
  span,
  woodColor,
}: {
  span: WallSpan;
  woodColor: string;
}) {
  const gamePhase = useBoatStore((state) => state.gamePhase);
  const addWindow = useBoatStore((state) => state.addWindow);
  const updateWindow = useBoatStore((state) => state.updateWindow);
  const removeWindow = useBoatStore((state) => state.removeWindow);

  const activeTool = useBuilderToolStore((state) => state.activeTool);
  const windowShape = useBuilderToolStore((state) => state.windowShape);
  const selectedWindowId = useBuilderToolStore((state) => state.selectedWindowId);
  const isDraggingWindow = useBuilderToolStore((state) => state.isDraggingWindow);
  const setSelectedWindowId = useBuilderToolStore((state) => state.setSelectedWindowId);
  const setDraggingWindow = useBuilderToolStore((state) => state.setDraggingWindow);
  const setTab = useBuilderToolStore((state) => state.setTab);
  const setTool = useBuilderToolStore((state) => state.setTool);

  const length = span.maxU - span.minU;
  const halfLen = length / 2;
  const midU = (span.minU + span.maxU) / 2;

  const isBuilder = gamePhase === "BOAT_BUILDER";

  // Build real extruded wall geometry with rectangular OR circular holes punched straight through!
  const wallGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-halfLen, 0);
    shape.lineTo(halfLen, 0);
    shape.lineTo(halfLen, span.height);
    shape.lineTo(-halfLen, span.height);
    shape.closePath();

    for (const w of span.windows) {
      const { hx, hy, hw, hh } = clampHole(w, midU, halfLen, span.height);
      const hole = new THREE.Path();
      if (w.shape === "circle") {
        hole.absellipse(hx, hy, hw, hh, 0, Math.PI * 2, true, 0);
      } else {
        // CW hole winding inside CCW outer wall shape
        hole.moveTo(hx - hw, hy - hh);
        hole.lineTo(hx - hw, hy + hh);
        hole.lineTo(hx + hw, hy + hh);
        hole.lineTo(hx + hw, hy - hh);
        hole.closePath();
      }
      shape.holes.push(hole);
    }

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: WALL_THICKNESS,
      bevelEnabled: false,
      curveSegments: 24,
    });
    geo.translate(0, 0, -WALL_THICKNESS / 2);
    return geo;
  }, [halfLen, midU, span.height, span.windows]);

  useEffect(() => () => wallGeo.dispose(), [wallGeo]);

  // Axis "x" sits at (midU, baseY, lineCoord) with rotY=0.
  // Axis "z" sits at (lineCoord, baseY, midU) with rotY=-PI/2 so local +X maps strictly to world +Z!
  const groupPos: [number, number, number] =
    span.axis === "x"
      ? [midU, span.baseY, span.lineCoord]
      : [span.lineCoord, span.baseY, midU];
  const rotY = span.axis === "z" ? -Math.PI / 2 : 0;

  const getHitCoords = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const rawOffset = span.axis === "x" ? e.point.x : e.point.z;
    const rawY = e.point.y - span.baseY;
    return { rawOffset, rawY };
  };

  const handleWallClick = (e: ThreeEvent<MouseEvent>) => {
    if (!isBuilder || isDraggingWindow) return;
    if (activeTool !== "window") return;
    e.stopPropagation();

    const { rawOffset, rawY } = getHitCoords(e);
    const id = `win-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const defaultSize =
      windowShape === "circle"
        ? { width: 0.85, height: 0.85 }
        : { width: 1.25, height: 0.92 };

    const newWin: BoatWindow = {
      id,
      floor: span.floor,
      axis: span.axis,
      lineCoord: span.lineCoord,
      offset: Math.max(span.minU + 0.4, Math.min(span.maxU - 0.4, rawOffset)),
      centerY: Math.max(0.45, Math.min(span.height - 0.45, rawY)),
      width: Math.min(defaultSize.width, length - 0.2),
      height: Math.min(defaultSize.height, span.height - 0.2),
      shape: windowShape,
    };

    addWindow(newWin);
    setSelectedWindowId(id);
    audioManager.playPlace();
    emitStatePatch({ boatBlueprint: useBoatStore.getState().boatBlueprint });
  };

  const handleWallPointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!isBuilder || !isDraggingWindow || !selectedWindowId) return;
    const target = span.windows.find((w) => w.id === selectedWindowId);
    if (!target) return;
    e.stopPropagation();

    const { rawOffset, rawY } = getHitCoords(e);
    const hw = target.width / 2;
    const hh = target.height / 2;
    const clampedOffset = Math.max(
      span.minU + 0.08 + hw,
      Math.min(span.maxU - 0.08 - hw, rawOffset)
    );
    const clampedY = Math.max(
      0.08 + hh,
      Math.min(span.height - 0.08 - hh, rawY)
    );
    updateWindow(target.id, { offset: clampedOffset, centerY: clampedY });
  };

  const handleDragEnd = () => {
    if (!isDraggingWindow) return;
    setDraggingWindow(false);
    emitStatePatch({ boatBlueprint: useBoatStore.getState().boatBlueprint });
  };

  const woodPBR = useWoodPBR(1, 1);
  const tintedWood = useMemo(() => brightenWoodTint(woodColor), [woodColor]);

  return (
    <group position={groupPos} rotation={[0, rotY, 0]}>
      {/* Solid extruded wall with live holes punched cleanly through */}
      <mesh
        geometry={wallGeo}
        onClick={handleWallClick}
        onPointerMove={handleWallPointerMove}
        onPointerUp={handleDragEnd}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial
          color={tintedWood}
          map={woodPBR.map}
          normalMap={woodPBR.normalMap}
          normalScale={WOOD_NORMAL_SCALE}
          roughnessMap={woodPBR.roughnessMap}
          roughness={0.85}
        />
      </mesh>

      {/* Window frames, glass panes, selection outline & direct drag handles */}
      {span.windows.map((w) => {
        const { hx, hy, width, height, hw, hh } = clampHole(w, midU, halfLen, span.height);
        const isSelected = isBuilder && selectedWindowId === w.id;
        const frameColor = isSelected ? "#38bdf8" : "#3b2618";

        const onWinPointerDown = (e: ThreeEvent<PointerEvent>) => {
          if (!isBuilder) return;
          e.stopPropagation();
          if (activeTool === "delete") {
            removeWindow(w.id);
            if (selectedWindowId === w.id) setSelectedWindowId(null);
            audioManager.playRemove();
            emitStatePatch({ boatBlueprint: useBoatStore.getState().boatBlueprint });
            return;
          }
          setTab("windows");
          setTool("window");
          setSelectedWindowId(w.id);
          setDraggingWindow(true);
        };

        return (
          <group key={w.id} position={[hx, hy, 0]}>
            {w.shape === "circle" ? (
              <>
                <mesh scale={[hw, hh, 1]}>
                  <torusGeometry args={[1, 0.075, 10, 28]} />
                  <meshStandardMaterial
                    color={frameColor}
                    emissive={isSelected ? "#38bdf8" : "#000000"}
                    emissiveIntensity={isSelected ? 0.8 : 0}
                    roughness={0.5}
                  />
                </mesh>
                <mesh
                  scale={[hw * 0.96, hh * 0.96, 1]}
                  onPointerDown={onWinPointerDown}
                  onPointerUp={handleDragEnd}
                >
                  <circleGeometry args={[1, 24]} />
                  <meshStandardMaterial
                    color="#e0f2fe"
                    roughness={0.08}
                    metalness={0.12}
                    transparent
                    opacity={isSelected ? 0.34 : 0.2}
                    side={THREE.DoubleSide}
                    depthWrite={false}
                  />
                </mesh>
              </>
            ) : (
              <>
                {/* Crisp 4-side rectangular wood frame */}
                <mesh position={[0, -hh, 0]}>
                  <boxGeometry args={[width + 0.06, 0.055, WALL_THICKNESS + 0.04]} />
                  <meshStandardMaterial
                    color={frameColor}
                    emissive={isSelected ? "#38bdf8" : "#000000"}
                    emissiveIntensity={isSelected ? 0.7 : 0}
                    roughness={0.55}
                  />
                </mesh>
                <mesh position={[0, hh, 0]}>
                  <boxGeometry args={[width + 0.06, 0.055, WALL_THICKNESS + 0.03]} />
                  <meshStandardMaterial
                    color={frameColor}
                    emissive={isSelected ? "#38bdf8" : "#000000"}
                    emissiveIntensity={isSelected ? 0.7 : 0}
                    roughness={0.55}
                  />
                </mesh>
                <mesh position={[-hw, 0, 0]}>
                  <boxGeometry args={[0.055, height - 0.04, WALL_THICKNESS + 0.03]} />
                  <meshStandardMaterial
                    color={frameColor}
                    emissive={isSelected ? "#38bdf8" : "#000000"}
                    emissiveIntensity={isSelected ? 0.7 : 0}
                    roughness={0.55}
                  />
                </mesh>
                <mesh position={[hw, 0, 0]}>
                  <boxGeometry args={[0.055, height - 0.04, WALL_THICKNESS + 0.03]} />
                  <meshStandardMaterial
                    color={frameColor}
                    emissive={isSelected ? "#38bdf8" : "#000000"}
                    emissiveIntensity={isSelected ? 0.7 : 0}
                    roughness={0.55}
                  />
                </mesh>
                {/* Clear see-through glass (clickable/draggable in Builder mode!) */}
                <mesh
                  onPointerDown={onWinPointerDown}
                  onPointerUp={handleDragEnd}
                >
                  <boxGeometry args={[width - 0.04, height - 0.04, 0.025]} />
                  <meshStandardMaterial
                    color="#e0f2fe"
                    roughness={0.08}
                    metalness={0.12}
                    transparent
                    opacity={isSelected ? 0.34 : 0.2}
                    depthWrite={false}
                  />
                </mesh>
              </>
            )}
          </group>
        );
      })}
    </group>
  );
}

// ---------- 3. Interior Props & Properly Aligned Stairs ----------

function TileBed({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.09, 0]}>
        <boxGeometry args={[0.88, 0.18, 1.12]} />
        <meshStandardMaterial color="#5c3a21" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.25, 0]}>
        <boxGeometry args={[0.82, 0.14, 1.06]} />
        <meshStandardMaterial color="#f2ece1" roughness={0.92} />
      </mesh>
      <mesh position={[0, 0.34, 0.18]}>
        <boxGeometry args={[0.86, 0.04, 0.72]} />
        <meshStandardMaterial color="#b83227" roughness={0.95} />
      </mesh>
      <mesh position={[0.42, 0.255, 0.18]}>
        <boxGeometry args={[0.02, 0.13, 0.72]} />
        <meshStandardMaterial color="#a62b21" roughness={0.95} />
      </mesh>
      <mesh position={[-0.42, 0.255, 0.18]}>
        <boxGeometry args={[0.02, 0.13, 0.72]} />
        <meshStandardMaterial color="#a62b21" roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.378, -0.1]}>
        <boxGeometry args={[0.86, 0.036, 0.15]} />
        <meshStandardMaterial color="#d14236" roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.37, -0.35]} rotation={[0.08, 0, 0]}>
        <boxGeometry args={[0.6, 0.09, 0.28]} />
        <meshStandardMaterial color="#f8f4ec" roughness={0.95} />
      </mesh>
    </group>
  );
}

function TileStove({
  position,
  isCooking,
  chickenReady,
}: {
  position: [number, number, number];
  isCooking: boolean;
  chickenReady: boolean;
}) {
  const flameRef = useRef<THREE.Mesh>(null);
  const readyOrbRef = useRef<THREE.Mesh>(null);
  const puffRefs = useRef<(THREE.Mesh | null)[]>([]);
  const matRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (flameRef.current) {
      const f = 0.96 + Math.sin(t * 22) * 0.16;
      flameRef.current.scale.set(f, isCooking ? 1.55 : 1, f);
    }
    if (readyOrbRef.current) {
      readyOrbRef.current.position.y = 1.24 + Math.sin(t * 3.8) * 0.06;
      readyOrbRef.current.scale.setScalar(0.95 + Math.sin(t * 4.5) * 0.12);
    }
    if (isCooking || chickenReady) {
      for (let i = 0; i < STEAM_OFFSETS.length; i++) {
        const m = puffRefs.current[i];
        const mat = matRefs.current[i];
        const cfg = STEAM_OFFSETS[i];
        if (!m || !mat) continue;
        const speed = isCooking ? 0.85 : 0.4;
        const p = (t * speed + cfg.phase) % 1;
        m.position.set(
          cfg.x + Math.sin(t * 2.2 + i * 1.3) * (isCooking ? 0.065 : 0.04),
          p * (isCooking ? 0.95 : 0.62),
          cfg.z + Math.cos(t * 1.8 + i * 1.7) * (isCooking ? 0.055 : 0.035)
        );
        m.scale.setScalar(isCooking ? 0.62 + p * 1.25 : 0.45 + p * 0.85);
        mat.opacity = Math.sin(p * Math.PI) * (isCooking ? 0.68 : 0.34);
      }
    }
  });

  return (
    <group position={position}>
      <mesh position={[0, 0.33, 0]}>
        <boxGeometry args={[0.78, 0.66, 0.82]} />
        <meshStandardMaterial color="#6b4423" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.69, 0]}>
        <boxGeometry args={[0.84, 0.06, 0.88]} />
        <meshStandardMaterial color="#c89b6e" roughness={0.68} />
      </mesh>
      <mesh position={[0, 0.755, 0]}>
        <boxGeometry args={[0.42, 0.07, 0.48]} />
        <meshStandardMaterial color="#2d3436" metalness={0.4} roughness={0.45} />
      </mesh>
      <mesh position={[-0.22, 0.755, -0.15]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.024, 0.024, 0.025, 10]} />
        <meshStandardMaterial color="#e11d48" roughness={0.4} />
      </mesh>
      {isCooking && (
        <>
          <mesh ref={flameRef} position={[0, 0.805, 0.04]} rotation={[-Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.088, 0.022, 8, 16]} />
            <meshStandardMaterial
              color="#fdba74"
              emissive="#f97316"
              emissiveIntensity={3.6}
            />
          </mesh>
          <pointLight
            position={[0, 1.0, 0.04]}
            color="#f97316"
            intensity={8}
            distance={6}
            decay={2}
          />
        </>
      )}
      <mesh position={[0, 0.88, 0.04]}>
        <cylinderGeometry args={[0.145, 0.13, 0.16, 18]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.946, 0.04]}>
        <cylinderGeometry args={[0.13, 0.13, 0.02, 16]} />
        <meshStandardMaterial
          color="#c47a2c"
          emissive={chickenReady ? "#f59e0b" : "#000000"}
          emissiveIntensity={chickenReady ? 1.2 : 0}
          roughness={0.22}
        />
      </mesh>
      {chickenReady && (
        <mesh ref={readyOrbRef} position={[0, 1.24, 0.04]}>
          <octahedronGeometry args={[0.11, 0]} />
          <meshStandardMaterial
            color="#fef08a"
            emissive="#f59e0b"
            emissiveIntensity={2.8}
          />
        </mesh>
      )}
      {(isCooking || chickenReady) && (
        <group position={[0, 0.98, 0.04]}>
          {STEAM_OFFSETS.map((_, i) => (
            <mesh
              key={i}
              ref={(el) => {
                puffRefs.current[i] = el;
              }}
            >
              <sphereGeometry args={[0.075, 8, 8]} />
              <meshStandardMaterial
                ref={(el) => {
                  matRefs.current[i] = el;
                }}
                color="#f8fafc"
                roughness={1}
                transparent
                opacity={0}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

function TileLadder({ position }: { position: [number, number, number] }) {
  const railH = FLOOR_HEIGHT + 0.18;
  return (
    <group position={[position[0], position[1], position[2] + 0.42]}>
      <mesh position={[-0.24, railH / 2, 0]}>
        <boxGeometry args={[0.06, railH, 0.06]} />
        <meshStandardMaterial color="#6b4423" roughness={0.85} />
      </mesh>
      <mesh position={[0.24, railH / 2, 0]}>
        <boxGeometry args={[0.06, railH, 0.06]} />
        <meshStandardMaterial color="#6b4423" roughness={0.85} />
      </mesh>
      {Array.from({ length: 7 }).map((_, i) => (
        <mesh key={i} position={[0, 0.24 + i * 0.32, 0]}>
          <boxGeometry args={[0.46, 0.045, 0.05]} />
          <meshStandardMaterial color="#a47148" roughness={0.82} />
        </mesh>
      ))}
    </group>
  );
}

function TileStairs({ position }: { position: [number, number, number] }) {
  const stepCount = 8;
  const runTotal = 1.18;
  const riseTotal = FLOOR_HEIGHT;
  const stepRise = riseTotal / stepCount;
  const stepRun = runTotal / stepCount;
  const stringerTilt = -Math.atan2(runTotal, riseTotal);
  const stringerLen = Math.hypot(runTotal, riseTotal);

  return (
    <group position={position}>
      {Array.from({ length: stepCount }).map((_, i) => {
        const y = (i + 0.5) * stepRise;
        const z = runTotal / 2 - (i + 0.5) * stepRun;
        return (
          <mesh key={i} position={[0, y, z]}>
            <boxGeometry args={[0.76, 0.075, stepRun + 0.04]} />
            <meshStandardMaterial color="#b07d52" roughness={0.8} />
          </mesh>
        );
      })}
      {([-0.4, 0.4] as const).map((sx) => (
        <mesh
          key={sx}
          position={[sx, riseTotal / 2 - 0.04, 0]}
          rotation={[stringerTilt, 0, 0]}
        >
          <boxGeometry args={[0.065, stringerLen + 0.08, 0.14]} />
          <meshStandardMaterial color="#5c3a21" roughness={0.88} />
        </mesh>
      ))}
      <mesh
        position={[0.42, riseTotal / 2 + 0.52, 0]}
        rotation={[stringerTilt, 0, 0]}
      >
        <boxGeometry args={[0.045, stringerLen + 0.08, 0.05]} />
        <meshStandardMaterial color="#3b2618" roughness={0.8} />
      </mesh>
      <mesh position={[0.42, 0.32, runTotal / 2 - 0.04]}>
        <boxGeometry args={[0.04, 0.64, 0.04]} />
        <meshStandardMaterial color="#3b2618" roughness={0.8} />
      </mesh>
      <mesh position={[0.42, riseTotal + 0.28, -runTotal / 2 + 0.04]}>
        <boxGeometry args={[0.04, 0.64, 0.04]} />
        <meshStandardMaterial color="#3b2618" roughness={0.8} />
      </mesh>
    </group>
  );
}

function TileLantern({
  position,
  hasRoof,
  isOn,
}: {
  position: [number, number, number];
  hasRoof: boolean;
  isOn: boolean;
}) {
  const y = hasRoof ? position[1] + FLOOR_HEIGHT : position[1];

  return (
    <group position={[position[0], y, position[2]]}>
      {hasRoof ? (
        <>
          <mesh position={[0, -0.1, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.2, 8]} />
            <meshStandardMaterial color="#1f1f1f" roughness={0.7} />
          </mesh>
          <mesh position={[0, -0.22, 0]}>
            <coneGeometry args={[0.14, 0.09, 14]} />
            <meshStandardMaterial color="#2f3542" metalness={0.5} roughness={0.4} />
          </mesh>
          <mesh position={[0, -0.27, 0]}>
            <sphereGeometry args={[0.068, 12, 12]} />
            <meshStandardMaterial
              color={isOn ? "#ffe0a3" : "#cbd5e1"}
              emissive={isOn ? "#ffb347" : "#000000"}
              emissiveIntensity={isOn ? 1.9 : 0}
            />
          </mesh>
          {isOn && (
            <pointLight
              position={[0, -0.35, 0]}
              color="#ffb347"
              intensity={7}
              distance={7}
              decay={2}
            />
          )}
        </>
      ) : (
        <>
          <mesh position={[0, 0.55, 0]}>
            <cylinderGeometry args={[0.04, 0.05, 1.1, 8]} />
            <meshStandardMaterial color="#3b2618" roughness={0.85} />
          </mesh>
          <mesh position={[0, 1.14, 0]}>
            <sphereGeometry args={[0.11, 12, 12]} />
            <meshStandardMaterial
              color={isOn ? "#ffe0a3" : "#cbd5e1"}
              emissive={isOn ? "#ffb347" : "#000000"}
              emissiveIntensity={isOn ? 2.0 : 0}
            />
          </mesh>
          {isOn && (
            <pointLight
              position={[0, 1.2, 0]}
              color="#ffb347"
              intensity={7}
              distance={8}
              decay={2}
            />
          )}
        </>
      )}
    </group>
  );
}

const FAIRY_BULB_X = [-0.54, -0.32, -0.1, 0.12, 0.34, 0.54] as const;

function TileFairyLights({
  position,
  hasRoof,
}: {
  position: [number, number, number];
  hasRoof: boolean;
}) {
  const matRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const baseY = hasRoof ? position[1] + FLOOR_HEIGHT - 0.12 : position[1] + 1.85;

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (let i = 0; i < FAIRY_BULB_X.length; i++) {
      const m = matRefs.current[i];
      if (!m) continue;
      m.emissiveIntensity = 1.9 + Math.sin(t * 2.8 + i * 1.15) * 0.7;
    }
  });

  return (
    <group position={[position[0], 0, position[2]]}>
      {/* Support poles when placed on an open rooftop/deck without overhead roof */}
      {!hasRoof &&
        ([-0.6, 0.6] as const).map((sx) => (
          <mesh key={sx} position={[sx, position[1] + 0.94, 0]}>
            <cylinderGeometry args={[0.028, 0.032, 1.88, 6]} />
            <meshStandardMaterial color="#3b2618" roughness={0.9} />
          </mesh>
        ))}
      {/* Subtle draped string wire */}
      <mesh position={[0, baseY + 0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.008, 0.008, 1.24, 6]} />
        <meshStandardMaterial color="#1f2937" roughness={0.8} />
      </mesh>
      {/* Warm twinkling string bulbs */}
      {FAIRY_BULB_X.map((bx, i) => {
        const sag = -Math.cos((bx / 0.6) * (Math.PI / 2)) * 0.11;
        return (
          <mesh key={i} position={[bx, baseY + sag, 0]}>
            <sphereGeometry args={[0.048, 8, 8]} />
            <meshStandardMaterial
              ref={(el) => {
                matRefs.current[i] = el;
              }}
              color="#fff3c4"
              emissive={i % 2 === 0 ? "#fbbf24" : "#fdba74"}
              emissiveIntensity={2.2}
            />
          </mesh>
        );
      })}
      <pointLight
        position={[0, baseY - 0.18, 0]}
        color="#fcd34d"
        intensity={5.5}
        distance={7}
        decay={2}
      />
    </group>
  );
}

function TileCampfireChair({
  position,
}: {
  position: [number, number, number];
}) {
  return (
    <group position={position} rotation={[0, Math.PI * 0.12, 0]}>
      {/* Folding wooden X-legs */}
      {([-0.26, 0.26] as const).map((lx) => (
        <group key={lx} position={[lx, 0, 0]}>
          <mesh position={[0, 0.24, 0]} rotation={[0.45, 0, 0]}>
            <boxGeometry args={[0.05, 0.56, 0.05]} />
            <meshStandardMaterial color="#5c3a21" roughness={0.88} />
          </mesh>
          <mesh position={[0, 0.24, 0]} rotation={[-0.45, 0, 0]}>
            <boxGeometry args={[0.05, 0.56, 0.05]} />
            <meshStandardMaterial color="#5c3a21" roughness={0.88} />
          </mesh>
          {/* Wooden armrests */}
          <mesh position={[0, 0.49, 0.02]}>
            <boxGeometry args={[0.065, 0.045, 0.48]} />
            <meshStandardMaterial color="#7c5233" roughness={0.82} />
          </mesh>
        </group>
      ))}
      {/* Backrest posts */}
      {([-0.26, 0.26] as const).map((lx) => (
        <mesh key={`b-${lx}`} position={[lx, 0.58, 0.22]} rotation={[-0.22, 0, 0]}>
          <boxGeometry args={[0.05, 0.62, 0.05]} />
          <meshStandardMaterial color="#5c3a21" roughness={0.88} />
        </mesh>
      ))}
      {/* Cozy red camp canvas seat & backrest */}
      <mesh position={[0, 0.34, 0.0]}>
        <boxGeometry args={[0.5, 0.05, 0.42]} />
        <meshStandardMaterial color="#b83227" roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.62, 0.22]} rotation={[-0.22, 0, 0]}>
        <boxGeometry args={[0.5, 0.44, 0.05]} />
        <meshStandardMaterial color="#c94035" roughness={0.95} />
      </mesh>
      {/* Cream accent stripe across backrest */}
      <mesh position={[0, 0.71, 0.198]} rotation={[-0.22, 0, 0]}>
        <boxGeometry args={[0.5, 0.07, 0.015]} />
        <meshStandardMaterial color="#f5ebe0" roughness={0.95} />
      </mesh>
    </group>
  );
}

function SideNameplate({
  name,
  position,
  rotationY,
}: {
  name: string;
  position: [number, number, number];
  rotationY: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh>
        <boxGeometry args={[1.62, 0.34, 0.03]} />
        <meshStandardMaterial color="#2b1b12" roughness={0.6} />
      </mesh>
      <Text
        position={[0, 0, 0.018]}
        fontSize={0.135}
        letterSpacing={0.04}
        lineHeight={1}
        maxWidth={1.5}
        color="#f5d08a"
        anchorX="center"
        anchorY="middle"
      >
        {name}
      </Text>
    </group>
  );
}

export default function BlueprintBoat({
  blueprint,
}: {
  blueprint: BoatBlueprint;
}) {
  const isCooking = useBoatStore((state) => state.isCooking);
  const cookingStartedAt = useBoatStore((state) => state.cookingStartedAt);
  const chickenReady = useBoatStore((state) => state.chickenReady);
  const isActivelyCooking = isCooking || cookingStartedAt !== null;
  const lightOn = useBoatStore((state) => state.props.lantern);
  const timeOfDay = useBoatStore((state) => state.timeOfDay);
  const isDraggingWindow = useBuilderToolStore((state) => state.isDraggingWindow);
  const setDraggingWindow = useBuilderToolStore((state) => state.setDraggingWindow);
  const woodPBR = useWoodPBR(1, 1);
  const tintedWood = useMemo(() => brightenWoodTint(blueprint.woodColor), [blueprint.woodColor]);
  const floorMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((_, delta) => {
    const mat = floorMatRef.current;
    if (!mat) return;
    const raining = useBoatStore.getState().isRaining;
    const alpha = 1 - Math.exp(-3.2 * Math.min(delta, 0.05));
    const targetRough = raining ? 0.22 : 0.85;
    const targetEnv = raining ? 1.5 : 1.0;
    mat.roughness += (targetRough - mat.roughness) * alpha;
    mat.envMapIntensity += (targetEnv - mat.envMapIntensity) * alpha;
  });

  // Release window drag safely even if pointer is released outside the wall mesh
  useEffect(() => {
    if (!isDraggingWindow) return;
    const stopDrag = () => {
      setDraggingWindow(false);
      emitStatePatch({ boatBlueprint: useBoatStore.getState().boatBlueprint });
    };
    window.addEventListener("pointerup", stopDrag);
    return () => window.removeEventListener("pointerup", stopDrag);
  }, [isDraggingWindow, setDraggingWindow]);

  const entries = useMemo(() => {
    const out: Array<{
      key: string;
      gx: number;
      gy: number;
      gz: number;
      tile: BlueprintTile;
      cx: number;
      cy: number;
      cz: number;
    }> = [];
    for (const [key, tile] of Object.entries(blueprint.tiles)) {
      const c = parseTileKey(key);
      if (!c) continue;
      out.push({
        key,
        gx: c.x,
        gy: c.y,
        gz: c.z,
        tile,
        cx: gridToLocalX(c.x),
        cy: floorTopY(c.y),
        cz: gridToLocalZ(c.z),
      });
    }
    return out;
  }, [blueprint.tiles]);

  const roofVaults = useMemo(() => computeRoofVaults(blueprint), [blueprint]);
  const wallSpans = useMemo(() => computeWallSpans(blueprint), [blueprint]);

  const bounds = useMemo(() => {
    let minX = -1.4;
    let maxX = 1.4;
    let minZ = -2.8;
    let maxZ = 2.8;
    let found = false;
    let hasSideWalls = false;

    for (const e of entries) {
      if (e.gy === 0 && e.tile.floor) {
        if (!found) {
          minX = e.cx;
          maxX = e.cx;
          minZ = e.cz;
          maxZ = e.cz;
          found = true;
        } else {
          minX = Math.min(minX, e.cx);
          maxX = Math.max(maxX, e.cx);
          minZ = Math.min(minZ, e.cz);
          maxZ = Math.max(maxZ, e.cz);
        }
        if (normalizeWall(e.tile.wallW) || normalizeWall(e.tile.wallE)) {
          hasSideWalls = true;
        }
      }
    }
    const half = TILE_SIZE / 2;
    return {
      leftPontoonX: minX - half + 0.68,
      rightPontoonX: maxX + half - 0.68,
      outerLeftX: minX - half - 0.06,
      outerRightX: maxX + half + 0.06,
      nameplateY: hasSideWalls ? 1.45 : 0.45,
      length: Math.max(TILE_SIZE * 2, maxZ - minZ + TILE_SIZE + 0.25),
      centerZ: (minZ + maxZ) / 2,
    };
  }, [entries]);

  const woodColor = blueprint.woodColor;
  const half = TILE_SIZE / 2;

  return (
    <group>
      {/* Dynamic twin pontoons spanning any expanded width & length */}
      {([bounds.leftPontoonX, bounds.rightPontoonX] as const).map((px, i) => (
        <group key={i} position={[px, 0.05, bounds.centerZ]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.34, 0.34, bounds.length, 22]} />
            <meshStandardMaterial color="#2b2d30" metalness={0.35} roughness={0.55} />
          </mesh>
          <mesh
            position={[0, 0, -(bounds.length / 2 + 0.32)]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <coneGeometry args={[0.34, 0.64, 22]} />
            <meshStandardMaterial color="#2b2d30" metalness={0.35} roughness={0.55} />
          </mesh>
        </group>
      ))}

      {/* Floor slabs & props */}
      {entries.map(({ key, cy, cx, cz, tile }) => (
        <group key={key}>
          {tile.floor && (
            <mesh position={[cx, cy - 0.08, cz]} castShadow receiveShadow>
              <boxGeometry args={[TILE_SIZE, 0.16, TILE_SIZE]} />
              <meshStandardMaterial
                ref={floorMatRef}
                color={tintedWood}
                map={woodPBR.map}
                normalMap={woodPBR.normalMap}
                normalScale={WOOD_NORMAL_SCALE}
                roughnessMap={woodPBR.roughnessMap}
                roughness={0.85}
              />
            </mesh>
          )}

          {normalizeRoof(tile.roof) === "flat" && (
            <group position={[cx, cy + FLOOR_HEIGHT, cz]}>
              <mesh position={[0, 0.055, 0]} castShadow receiveShadow>
                <boxGeometry args={[TILE_SIZE + 0.14, 0.11, TILE_SIZE + 0.14]} />
                <meshStandardMaterial
                  color="#a88874"
                  map={woodPBR.map}
                  normalMap={woodPBR.normalMap}
                  normalScale={WOOD_NORMAL_SCALE}
                  roughnessMap={woodPBR.roughnessMap}
                  roughness={0.85}
                />
              </mesh>
              <mesh position={[0, -0.02, 0]}>
                <boxGeometry args={[TILE_SIZE + 0.16, 0.04, TILE_SIZE + 0.16]} />
                <meshStandardMaterial color="#3b2618" roughness={0.85} />
              </mesh>
            </group>
          )}

          {tile.prop === "helm" && (
            <group>
              <TrollingMotor position={[cx, cy, cz + half]} />
              <mesh position={[cx, cy + 0.015, cz]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.36, 0.44, 24]} />
                <meshBasicMaterial
                  color="#4ade80"
                  transparent
                  opacity={0.55}
                  depthWrite={false}
                />
              </mesh>
            </group>
          )}
          {tile.prop === "bed" && <TileBed position={[cx, cy, cz]} />}
          {tile.prop === "stove" && (
            <TileStove
              position={[cx, cy, cz]}
              isCooking={isActivelyCooking}
              chickenReady={chickenReady}
            />
          )}
          {tile.prop === "ladder" && <TileLadder position={[cx, cy, cz]} />}
          {tile.prop === "stairs" && <TileStairs position={[cx, cy, cz]} />}
          {tile.prop === "lantern" && (
            <TileLantern
              position={[cx, cy, cz]}
              hasRoof={Boolean(tile.roof)}
              isOn={lightOn}
            />
          )}
          {tile.prop === "fairy_lights" && (
            <TileFairyLights
              position={[cx, cy, cz]}
              hasRoof={Boolean(tile.roof)}
            />
          )}
          {tile.prop === "campfire_chair" && (
            <TileCampfireChair position={[cx, cy, cz]} />
          )}
        </group>
      ))}

      {/* Continuous extruded solid walls with real rect/circle window cutouts! */}
      {wallSpans.map((span) => (
        <WallSpanMesh key={span.id} span={span} woodColor={woodColor} />
      ))}

      {/* Sleek arched barrel-vault roofs */}
      {roofVaults.map((vault) => (
        <BarrelVaultRoof key={vault.id} vault={vault} />
      ))}

      {/* Subtle warm water reflection glow beneath cabin lights in Sunset / Night mode */}
      {lightOn && timeOfDay !== "day" && (
        <mesh
          position={[0, 0.025, bounds.centerZ]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <circleGeometry args={[Math.max(bounds.length * 0.48, 3.2), 28]} />
          <meshBasicMaterial
            color="#fbbf24"
            transparent
            opacity={timeOfDay === "night" ? 0.12 : 0.07}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Outer side nameplates */}
      <SideNameplate
        name={blueprint.name}
        position={[bounds.outerLeftX, bounds.nameplateY, bounds.centerZ]}
        rotationY={-Math.PI / 2}
      />
      <SideNameplate
        name={blueprint.name}
        position={[bounds.outerRightX, bounds.nameplateY, bounds.centerZ]}
        rotationY={Math.PI / 2}
      />
    </group>
  );
}
