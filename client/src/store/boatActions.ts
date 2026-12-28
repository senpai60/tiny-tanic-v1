import { audioManager } from "../audio/AudioManager";
import { findClimbableTiles, findHelmTile } from "../config/boatBlueprint";
import { emitStatePatch } from "../network/socketClient";
import { playerState, resetBoatInput } from "./boatInput";
import { useBoatStore } from "./useBoatStore";
import { useMultiplayerStore } from "./useMultiplayerStore";

export const COOK_DURATION_MS = 12_000;

let toastTimer = 0;

export function showActivityToast(msg: string, ms = 3200): void {
  const store = useBoatStore.getState();
  store.setField("activityToast", msg);
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    useBoatStore.getState().setField("activityToast", null);
  }, ms);
}

function restoreGameFocus(): void {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  window.focus();
}

/**
 * Shared anchor toggle for RIVER_VOYAGE ([G] key or HUD button).
 * Kept separate from [F] so [F] can ALWAYS take/leave the helm cleanly.
 */
export function toggleAnchor(): void {
  const store = useBoatStore.getState();
  if (store.playerMode !== "DRIVING") return;
  if (!store.isAnchored && !store.nearDockZone) return;

  restoreGameFocus();
  if (store.isAnchored) {
    store.setField("isAnchored", false);
    emitStatePatch({ isAnchored: false });
    showActivityToast("Anchor raised! Ready to sail.");
  } else {
    store.setField("isAnchored", true);
    emitStatePatch({ isAnchored: true });
    showActivityToast(`Anchored at ${store.nearDockZone}`);
  }
}

/**
 * Shared contextual [F] interaction handler for RIVER_VOYAGE.
 * Called by both keyboard [F] and clickable/tappable HUD prompt buttons.
 */
export function executeVoyageInteract(): void {
  const store = useBoatStore.getState();
  const mp = useMultiplayerStore.getState();
  const lockedByOther = mp.driverId !== null && mp.driverId !== mp.selfId;

  restoreGameFocus();

  // 1. Exiting CHILLING pose on bed
  if (store.playerMode === "CHILLING") {
    store.setPlayerMode("ROAMING");
    return;
  }

  // 2. While DRIVING: [F] ALWAYS leaves the helm cleanly back to ROAMING walking controls
  if (store.playerMode === "DRIVING") {
    releaseHelm();
    return;
  }

  // 3. Collect nearby Supply Drop (available anytime in range)
  if (store.nearDrop) {
    const drop = store.nearDrop;
    const nextInv = Array.from(new Set([...store.inventory, drop.itemId]));
    const nextCollected = Array.from(new Set([...store.collectedDropIds, drop.id]));
    store.setField("inventory", nextInv);
    store.setField("collectedDropIds", nextCollected);
    store.setField("nearDrop", null);
    emitStatePatch({ inventory: nextInv, collectedDropIds: nextCollected });
    audioManager.playCollect();
    showActivityToast(`Collected ${drop.label}!`);
    return;
  }

  // 4. Climb Ladder / Stairs
  if (store.nearLadder) {
    const climbables = findClimbableTiles(store.boatBlueprint);
    const cur = playerState.floorLevel;
    const hasUp = climbables.some(
      (c) =>
        c.coord.y === cur &&
        cur < 2 &&
        Math.hypot(playerState.x - c.localX, playerState.z - c.localZ) <= 1.25
    );
    const nextFloor: 0 | 1 | 2 = hasUp
      ? ((cur + 1) as 0 | 1 | 2)
      : ((Math.max(0, cur - 1)) as 0 | 1 | 2);
    playerState.floorLevel = nextFloor;
    store.setField("playerFloor", nextFloor);
    return;
  }

  // 5. Stove — Night Trip Chicken Recipe
  if (store.nearStove) {
    if (store.chickenReady) {
      store.setField("chickenReady", false);
      store.setField("isCooking", false);
      store.setField("cookingStartedAt", null);
      store.setField("emoteBurstAt", Date.now());
      emitStatePatch({
        chickenReady: false,
        isCooking: false,
        cookingStartedAt: null,
      });
      showActivityToast("Delicious Night Trip Chicken! 🍗");
      return;
    }
    if (store.cookingStartedAt !== null) {
      showActivityToast("Cooking in progress... almost ready!");
      return;
    }
    const hasChicken = store.inventory.includes("raw_chicken");
    const hasSpices = store.inventory.includes("spices");
    if (!hasChicken || !hasSpices) {
      showActivityToast(
        "Grab Chicken & Spices from the glowing river supply drops first!"
      );
      return;
    }
    const startedAt = Date.now();
    store.setField("isCooking", true);
    store.setField("cookingStartedAt", startedAt);
    store.setField("chickenReady", false);
    emitStatePatch({
      isCooking: true,
      cookingStartedAt: startedAt,
      chickenReady: false,
    });
    showActivityToast("Cooking Night Trip Chicken... (12s)");
    return;
  }

  // 6. Bed — Chill Mode
  if (store.nearBed) {
    resetBoatInput();
    store.setPlayerMode("CHILLING");
    showActivityToast("Chilling on the bed. Press [F] to stand up.");
    return;
  }

  // 7. Take Helm
  if (
    (playerState.nearHelm || store.nearHelm) &&
    !lockedByOther &&
    findHelmTile(store.boatBlueprint) !== null
  ) {
    resetBoatInput();
    store.setPlayerMode("DRIVING");
    if (mp.status === "connected" && mp.selfId) {
      emitStatePatch({ driverId: mp.selfId });
    }
  }
}

/**
 * Shared action for leaving helm explicitly (top-center button).
 */
export function releaseHelm(): void {
  const store = useBoatStore.getState();
  const mp = useMultiplayerStore.getState();
  restoreGameFocus();
  resetBoatInput();
  store.setPlayerMode("ROAMING");
  if (mp.status === "connected") {
    emitStatePatch({ driverId: null });
  }
}
