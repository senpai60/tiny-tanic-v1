import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { useForestMapStore } from "../store/useForestMapStore";
import {
  applyTerrainBrush,
  getTerrainHeight,
  isPointNearAnyRoad,
} from "../world/terrainUtils";

/**
 * Free-fly editor camera (WASD + Shift boost + Right-Click drag to look + scroll zoom),
 * live 3D circular brush ring, terrain sculpting, road point gizmos, and prop painting.
 * Mounted ONLY while ?editor=1 and editorActive === true!
 */
export default function EditorSceneTools({
  onBrushDown,
  onBrushMove,
  onBrushUp,
}: {
  onBrushDown: (fn: (e: ThreeEvent<PointerEvent>) => void) => void;
  onBrushMove: (fn: (e: ThreeEvent<PointerEvent>) => void) => void;
  onBrushUp: (fn: () => void) => void;
}) {
  const { get, gl } = useThree();
  const mapData = useForestMapStore((s) => s.mapData);
  const editorTab = useForestMapStore((s) => s.editorTab);
  const activeRoadId = useForestMapStore((s) => s.activeRoadId);
  const selectedPointIdx = useForestMapStore((s) => s.selectedPointIdx);
  const brushRadius = useForestMapStore((s) => s.brushRadius);
  const propRadius = useForestMapStore((s) => s.propRadius);

  const ringRef = useRef<THREE.Mesh>(null);
  const isSculptingRef = useRef(false);
  const flattenYRef = useRef(0);
  const draggingPointRef = useRef<{ idx: number; startY: number; startClientY: number; shift: boolean } | null>(null);

  const keysRef = useRef<Record<string, boolean>>({});
  const yawRef = useRef(0);
  const pitchRef = useRef(-0.55);

  // Initialize free-fly editor camera above the scenic valley
  useEffect(() => {
    const cam = get().camera;
    const sp = useForestMapStore.getState().mapData.landmarks.spawn;
    const y = getTerrainHeight(sp.x, sp.z, useForestMapStore.getState().mapData);
    cam.position.set(sp.x - 32, y + 48, sp.z + 52);
    yawRef.current = -0.5;
    pitchRef.current = -0.52;
    cam.rotation.order = "YXZ";
    cam.rotation.set(pitchRef.current, yawRef.current, 0);
  }, [get]);

  // Right-click drag look + WASD fly + scroll zoom + Ctrl+Z Undo
  useEffect(() => {
    const dom = gl.domElement;
    let rightDragging = false;
    let lx = 0;
    let ly = 0;

    const onContext = (e: MouseEvent) => e.preventDefault();
    const onDown = (e: PointerEvent) => {
      if (e.button === 2) {
        rightDragging = true;
        lx = e.clientX;
        ly = e.clientY;
      }
    };
    const onMove = (e: PointerEvent) => {
      if (draggingPointRef.current) {
        const dp = draggingPointRef.current;
        const st = useForestMapStore.getState();
        const road = st.mapData.roads.find((r) => r.id === st.activeRoadId);
        if (road && dp.shift && road.points[dp.idx]) {
          const dy = (dp.startClientY - e.clientY) * 0.14;
          const pts = road.points.map((p, i) =>
            i === dp.idx
              ? ([p[0], Math.round((dp.startY + dy) * 100) / 100, p[2]] as [number, number, number])
              : p
          );
          st.updateRoad(road.id, { points: pts });
        }
      }
      if (!rightDragging) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      yawRef.current -= dx * 0.005;
      pitchRef.current = Math.max(-1.45, Math.min(0.45, pitchRef.current - dy * 0.005));
    };
    const onUp = () => {
      rightDragging = false;
      draggingPointRef.current = null;
    };
    const onWheel = (e: WheelEvent) => {
      const cam = get().camera;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      cam.position.addScaledVector(forward, -e.deltaY * 0.08);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        useForestMapStore.getState().undo();
        return;
      }
      keysRef.current[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };

    dom.addEventListener("contextmenu", onContext);
    dom.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    dom.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      dom.removeEventListener("contextmenu", onContext);
      dom.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      dom.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [get, gl]);

  // Smooth fly camera step
  useFrame((state, delta) => {
    const cam = state.camera;
    const dt = Math.min(delta, 0.05);
    const k = keysRef.current;
    const speed = (k.ShiftLeft || k.ShiftRight ? 115 : 48) * dt;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    if (k.KeyW || k.ArrowUp) cam.position.addScaledVector(fwd, speed);
    if (k.KeyS || k.ArrowDown) cam.position.addScaledVector(fwd, -speed);
    if (k.KeyD || k.ArrowRight) cam.position.addScaledVector(right, speed);
    if (k.KeyA || k.ArrowLeft) cam.position.addScaledVector(right, -speed);
    if (k.KeyE || k.Space) cam.position.y += speed * 0.7;
    if (k.KeyQ) cam.position.y -= speed * 0.7;
    cam.position.y = Math.max(2, Math.min(260, cam.position.y));
    cam.rotation.order = "YXZ";
    cam.rotation.set(pitchRef.current, yawRef.current, 0);
  });

  // Expose terrain pointer handlers back up to ForestTerrain
  useEffect(() => {
    const applyAt = (pt: THREE.Vector3) => {
      const st = useForestMapStore.getState();
      if (st.editorTab === "terrain") {
        const next = applyTerrainBrush(
          st.mapData,
          pt.x,
          pt.z,
          st.brushRadius,
          st.brushStrength,
          st.brushMode,
          flattenYRef.current
        );
        st.updateHeights(next);
      } else if (st.editorTab === "props") {
        const r = st.propRadius;
        const kind = st.propKind;
        const curList = st.mapData.props[kind];
        if (st.propAction === "erase") {
          const filtered = curList.filter((item) => Math.hypot(item.x - pt.x, item.z - pt.z) > r);
          if (filtered.length !== curList.length) {
            st.setProps({ ...st.mapData.props, [kind]: filtered });
          }
        } else {
          const added = [];
          for (let i = 0; i < st.propDensity; i++) {
            const ang = Math.random() * Math.PI * 2;
            const rad = Math.sqrt(Math.random()) * r;
            const x = Math.round((pt.x + Math.cos(ang) * rad) * 100) / 100;
            const z = Math.round((pt.z + Math.sin(ang) * rad) * 100) / 100;
            if (isPointNearAnyRoad(x, z, st.mapData.roads, kind === "trees" ? 3.5 : 1.8)) continue;
            added.push({
              x,
              z,
              scale: Math.round((0.8 + Math.random() * 0.75) * 100) / 100,
              rotY: Math.round(Math.random() * Math.PI * 2 * 100) / 100,
            });
          }
          if (added.length > 0) {
            st.setProps({ ...st.mapData.props, [kind]: [...curList, ...added] });
          }
        }
      }
    };

    onBrushDown((e: ThreeEvent<PointerEvent>) => {
      if (e.button !== 0) return;
      const st = useForestMapStore.getState();

      if (st.editorTab === "roads") {
        e.stopPropagation();
        const road = st.mapData.roads.find((r) => r.id === st.activeRoadId);
        if (!road) return;
        st.pushUndo();
        const p: [number, number, number] = [
          Math.round(e.point.x * 100) / 100,
          Math.round(e.point.y * 100) / 100,
          Math.round(e.point.z * 100) / 100,
        ];
        st.updateRoad(road.id, { points: [...road.points, p] });
        st.setSelectedPointIdx(road.points.length);
        return;
      }

      if (st.editorTab === "landmarks") {
        e.stopPropagation();
        st.pushUndo();
        const x = Math.round(e.point.x * 100) / 100;
        const z = Math.round(e.point.z * 100) / 100;
        if (st.selectedLandmark === "overlook") {
          st.addOverlook({ x, z, rotY: 0, name: `Overlook ${st.mapData.landmarks.overlooks.length + 1}` });
        } else {
          const prev = st.mapData.landmarks[st.selectedLandmark];
          st.setLandmark(st.selectedLandmark, { x, z, rotY: prev.rotY });
        }
        return;
      }

      e.stopPropagation();
      st.pushUndo();
      isSculptingRef.current = true;
      flattenYRef.current = e.point.y;
      applyAt(e.point);
    });

    onBrushMove((e: ThreeEvent<PointerEvent>) => {
      if (ringRef.current) {
        ringRef.current.position.set(e.point.x, e.point.y + 0.35, e.point.z);
      }

      // Dragging a road control point along XZ (without Shift)
      const dp = draggingPointRef.current;
      if (dp && !dp.shift) {
        e.stopPropagation();
        const st = useForestMapStore.getState();
        const road = st.mapData.roads.find((r) => r.id === st.activeRoadId);
        if (road && road.points[dp.idx]) {
          const pts = road.points.map((p, i) =>
            i === dp.idx
              ? ([
                  Math.round(e.point.x * 100) / 100,
                  p[1],
                  Math.round(e.point.z * 100) / 100,
                ] as [number, number, number])
              : p
          );
          st.updateRoad(road.id, { points: pts });
        }
        return;
      }

      if (isSculptingRef.current) {
        e.stopPropagation();
        applyAt(e.point);
      }
    });

    onBrushUp(() => {
      isSculptingRef.current = false;
      draggingPointRef.current = null;
    });
  }, [onBrushDown, onBrushMove, onBrushUp]);

  const activeRoad = mapData.roads.find((r) => r.id === activeRoadId);
  const ringRadius = editorTab === "props" ? propRadius : brushRadius;
  const showRing = editorTab === "terrain" || editorTab === "props";

  return (
    <group>
      {/* Live 3D circular brush ring */}
      {showRing && (
        <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[Math.max(0.5, ringRadius - 0.6), ringRadius, 36]} />
          <meshBasicMaterial
            color={editorTab === "props" ? "#4ade80" : "#38bdf8"}
            transparent
            opacity={0.78}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Draggable spline road control point handles */}
      {editorTab === "roads" &&
        activeRoad?.points.map((pt, idx) => {
          const isSel = selectedPointIdx === idx;
          return (
            <mesh
              key={idx}
              position={[pt[0], pt[1] + 1.1, pt[2]]}
              onPointerDown={(e) => {
                e.stopPropagation();
                useForestMapStore.getState().pushUndo();
                useForestMapStore.getState().setSelectedPointIdx(idx);
                draggingPointRef.current = {
                  idx,
                  startY: pt[1],
                  startClientY: e.clientY,
                  shift: e.shiftKey,
                };
              }}
            >
              <sphereGeometry args={[isSel ? 1.5 : 1.05, 14, 14]} />
              <meshStandardMaterial
                color={isSel ? "#facc15" : "#38bdf8"}
                emissive={isSel ? "#eab308" : "#0ea5e9"}
                emissiveIntensity={1.6}
                toneMapped={false}
              />
            </mesh>
          );
        })}
    </group>
  );
}
