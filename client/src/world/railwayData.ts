/**
 * Closed scenic railway loop traced directly from the user's pink route on the Pinehaven atlas:
 *   South of Town -> West curve behind Spawn -> North through Emerald Pine Forest ->
 *   Wisteria River Trestle -> Sakura Coast -> Spirited Away Sea Trestle past Umihama Slope ->
 *   Eastern Headland -> Back West to Pinehaven Town.
 */
export const RAILWAY_WAYPOINTS: ReadonlyArray<[number, number]> = [
  [-10, 420],
  [-240, 415],
  [-455, 385],
  [-655, 295],
  [-700, 125],
  [-580, 15],
  [-360, -25],
  [-120, -20],
  [45, -45],
  [175, -165], // Crosses Wisteria River on timber trestle bridge
  [335, -310],
  [410, -405],
  [460, -295],
  [505, -155], // Harbor cove outer sea trestle!
  [495, 45],   // Iconic Spirited Away ocean track gliding past Umihama Slope railing!
  [560, 215],
  [475, 355],
  [270, 418],
];
