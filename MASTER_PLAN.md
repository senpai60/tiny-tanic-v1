# Tiny Tanic Co-op — Master Game Architecture & Plan

## Core Concept

A 2-player real-time co-op 3D web experience (React Three Fiber + Zustand + Node/Socket.io) built for desktop & mobile browsers. Two friends spawn in a forest hub, drive together to a Boat Yard, collaboratively build a custom (single or double-decker) houseboat using a snap-grid builder, drive to the nearest river launch dock where their exact boat awaits, and embark on a scenic river voyage with supply drops, night camping, and cooking.

## End-to-End Gameplay Flow (State Machine: `gamePhase`)

1. `HUB_FOREST` (Forest Road Trip Map):
   - Players spawn at a Roblox-style forest drop zone with a 2-seater low-poly car (1 Driver + 1 Passenger).
   - Players drive along a scenic forest road to the **Boat Yard / Event Planner**.
   - At the Boat Yard desk (`[F] Plan Trip`), players enter `BOAT_BUILDER`.
   - Once the boat & river route are finalized, players get back into the car and **drive to the nearest River Launch Point**, where their newly built custom boat is physically floating at the dock.
   - Boarding the boat at the dock (`[F] Board & Launch`) transitions the room to `RIVER_VOYAGE`.
2. `BOAT_BUILDER` (Co-op Fortnite-Style Snap-Grid Overlay):
   - Both players can place/remove modular pieces simultaneously in real time.
   - Supports Pre-made Presets OR building from scratch (up to 2 floors / Double-Decker).
   - Includes Route Selection (e.g., _Pine Canyon Route_, _Moonlight Falls Route_).
3. `RIVER_VOYAGE` (Active Sailing & Co-op Roleplay):
   - Spawns the exact dynamic boat generated from `boatBlueprint`.
   - Players roam freely on the boat (Floor 0 & Floor 1 via `[F]` ladder climb) or take activities (`[F] Take Helm`, `[F] Cook Chicken`, `[F] Sit on Bed`, `[F] Anchor at Dock`).
   - JSON-driven river chunks with forward streaming, GTA-style smooth boundary turn-around, and Supply Drop spots along the route to collect ingredients/gear.

## Core Data Schemas (Synced via Socket.io)

- `gamePhase`: `'HUB_FOREST' | 'BOAT_BUILDER' | 'RIVER_VOYAGE'`
- `selectedRoute`: `'pine_canyon' | 'moonlight_falls'`
- `boatBlueprint`:
  - Grid dimensions: `X: 0..2` (width, 3 tiles), `Z: 0..4` (length, 5 tiles), `Y: 0..1` (0 = Main Deck, 1 = Double-Decker Upper Deck). Tile size = `1.4` units.
  - `name`: string (e.g. `"Tiny Tanic"`)
  - `woodColor`: hex string
  - `tiles`: Object keyed by `"x,y,z"` -> `{ floor: boolean, wallN?: 'none'|'solid'|'window', wallS?: ..., wallE?: ..., wallW?: ..., roof?: boolean, prop?: 'none'|'helm'|'bed'|'stove'|'ladder'|'lantern' }`
- `inventory`: Array of collected item IDs (e.g. `['raw_chicken', 'spices', 'firewood']`)

## Technical Guardrails (STRICT)

- **Zero 60fps React Re-renders:** Live movement, car/boat transforms, and remote avatar positions MUST stay in mutable refs (`useRef` / plain JS objects) and update inside `useFrame` using `THREE.MathUtils.lerp`.
- **Network Split:** Slow state (`gamePhase`, `boatBlueprint`, `inventory`, `driverId`, `timeOfDay`, `isCooking`) syncs via Socket.io `state:patch`. Fast transforms throttle at ~20Hz (50ms).
- **Local Space Walking:** Characters on the boat MUST remain children of the `<Boat>` group; walkable bounds are calculated dynamically from `boatBlueprint` deck tiles.
- **Greybox First:** Use clean flat/low-poly stylized materials first. Advanced textures, PBR maps, and soundscapes are deferred until Phase 4.

## Build Phases

- **Phase 1 (Current):** Dynamic `boatBlueprint` renderer + Co-op Fortnite-style Snap-Grid Boat Builder (Single & Double-Decker) + Dynamic walkable bounds & ladder climbing.
- **Phase 2:** `HUB_FOREST` open valley map + Arcade Car Physics (Driver & Passenger seats) + Forest Road to Boat Yard + Drive to Nearest River Launch Point where custom boat awaits.
- **Phase 3:** Selectable River Routes + Supply Drop Spots (collect chicken ingredients/gear) + Night Camp Docking + Interactive Chicken Cooking & Bed Chill.
- **Phase 4:** Visual Polish (wood textures, lighting/night stars, fog), Procedural Ambient Audio + Cabin Radio, Mobile Touch Joystick/HUD polish, and Vercel + Render Deployment.
