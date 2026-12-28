export interface RadioTrack {
  id: string;
  title: string;
  artist: string;
  url: string;
  // Procedural warm lo-fi chord fallback (only used if the MP3 fails to load)
  chords: number[][];
  bpm: number;
  accent: string;
}

export const RADIO_TRACKS: RadioTrack[] = [
  {
    id: "aaja-ve-mahiya",
    title: "Aaja Ve Mahiya",
    artist: "Tiny Tanic FM",
    url: "/music/AajaVeMahiya.mp3",
    chords: [
      [53, 57, 60, 64],
      [50, 53, 57, 60],
      [55, 59, 62, 65],
      [48, 52, 55, 59],
    ],
    bpm: 78,
    accent: "#fb923c",
  },
  {
    id: "crazy-4-u",
    title: "Crazy 4 U",
    artist: "Cabin Radio",
    url: "/music/Crazy4U.mp3",
    chords: [
      [50, 54, 57, 61],
      [47, 50, 54, 57],
      [52, 55, 59, 62],
      [45, 49, 52, 55],
    ],
    bpm: 84,
    accent: "#4ade80",
  },
  {
    id: "piche-tere",
    title: "Piche Tere",
    artist: "Night Camp Tapes",
    url: "/music/PicheTere.mp3",
    chords: [
      [57, 60, 64, 67],
      [53, 57, 60, 64],
      [48, 52, 55, 59],
      [52, 55, 59, 62],
    ],
    bpm: 72,
    accent: "#818cf8",
  },
];
