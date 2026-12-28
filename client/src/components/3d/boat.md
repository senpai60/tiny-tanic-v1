BOAT COORDINATE SPEC (Three.js / R3F, 1 unit = 1 meter):

- Water surface: y = 0
- Boat faces -Z (front is -Z, open rear deck is +Z)
- Pontoons: 2 cylinders at x = -1.05 and x = +1.05, y = 0.05, radius = 0.3, length (Z) = 4.6
- Deck: Box width(X) = 2.6, height(Y) = 0.15, length(Z) = 4.4, centered at [0, 0.375, 0]
  -> IMPORTANT: Top surface of deck is strictly at y = 0.45
- Cabin: Sits on y = 0.45. Width(X) = 2.2 (-1.1 to +1.1), Length(Z) = 2.6 (z = -1.9 front to z = +0.7 back), Height(Y) = 1.7 (top at y = 2.15). Leave rear wall (z = +0.7) OPEN so interior is visible.
- Roof: Sits at y = 2.15, covers X = 2.4, Z = -2.0 to +0.8.
- Interior (inside cabin, on y = 0.45):
  - Left side (x = -0.55): Bed/mattress
  - Right side (x = +0.65): Countertop (top at y = 1.10) holding stove & chicken pot
- Rear open deck (z = +0.7 to +2.2): Trolling motor mounted at [0, 0.45, 2.2]
