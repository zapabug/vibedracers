// Game constants
export const TRACK_WIDTH = 120;
export const LAP_COUNT = 3;
export const AI_COUNT = 5;
export const ITEM_BOX_COUNT = 8;

// Car stat ranges
export const STAT_MIN = 1;
export const STAT_MAX = 10;
export const UPGRADE_COIN_COST_BASE = 50;
export const UPGRADE_COIN_INCREMENT = 25;

// Game states
export type GameState = 'menu' | 'garage' | 'track-select' | 'countdown' | 'racing' | 'finished' | 'results';

// Car definitions with unique stats
export interface CarDef {
  id: string;
  name: string;
  description: string;
  color: string;
  accentColor: string;
  emoji: string;
  // Base stats (1-10)
  speed: number;      // Top speed
  acceleration: number; // How quickly they reach top speed
  handling: number;   // Turning responsiveness
  grip: number;       // Off-road / drift recovery
  special: string;    // Specialty description
}

export const CARS: CarDef[] = [
  {
    id: 'thunder',
    name: 'Thunder Bolt',
    description: 'A lightning-fast speed demon with raw power but tricky handling.',
    color: '#FFD700',
    accentColor: '#FF6B00',
    emoji: '⚡',
    speed: 9,
    acceleration: 6,
    handling: 4,
    grip: 5,
    special: 'Speed Boost - Massive burst of speed',
  },
  {
    id: 'drift',
    name: 'Drift King',
    description: 'Master of curves - handles every corner with surgical precision.',
    color: '#00E5FF',
    accentColor: '#0066FF',
    emoji: '🌀',
    speed: 6,
    acceleration: 7,
    handling: 10,
    grip: 8,
    special: 'Perfect Drift - Extended boost from drifting',
  },
  {
    id: 'shield',
    name: 'Iron Shell',
    description: 'Built like a tank - absorbs hits and plows through obstacles.',
    color: '#8BC34A',
    accentColor: '#4CAF50',
    emoji: '🛡️',
    speed: 4,
    acceleration: 5,
    handling: 7,
    grip: 10,
    special: 'Shield - Become temporarily invincible',
  },
  {
    id: 'rocket',
    name: 'Rocket Racer',
    description: 'Explosive acceleration - hits top speed in the blink of an eye.',
    color: '#FF4081',
    accentColor: '#F50057',
    emoji: '🚀',
    speed: 7,
    acceleration: 10,
    handling: 5,
    grip: 6,
    special: 'Jump Start - Get a speed boost at race start',
  },
  {
    id: 'ghost',
    name: 'Ghost Rider',
    description: 'Mysterious and slippery - phases through dangers.',
    color: '#AB47BC',
    accentColor: '#7B1FA2',
    emoji: '👻',
    speed: 5,
    acceleration: 7,
    handling: 6,
    grip: 9,
    special: 'Phase - Pass through other racers temporarily',
  },
  {
    id: 'flame',
    name: 'Fire Storm',
    description: 'Leaves a trail of fire - offensive powerhouse.',
    color: '#FF5722',
    accentColor: '#E64A19',
    emoji: '🔥',
    speed: 8,
    acceleration: 7,
    handling: 5,
    grip: 5,
    special: 'Fire Trail - Leaves damaging fire behind',
  },
];

// Power-up item types
export interface ItemDef {
  id: string;
  name: string;
  emoji: string;
  color: string;
  description: string;
  type: 'offense' | 'defense' | 'speed' | 'special';
}

export const ITEMS: ItemDef[] = [
  { id: 'mushroom', name: 'Speed Boost', emoji: '🍄', color: '#4CAF50', description: 'Instant speed burst!', type: 'speed' },
  { id: 'shell', name: 'Red Shell', emoji: '🐚', color: '#F44336', description: 'Homes in on the racer ahead!', type: 'offense' },
  { id: 'banana', name: 'Banana Peel', emoji: '🍌', color: '#FFEB3B', description: 'Slip hazard behind you!', type: 'offense' },
  { id: 'lightning', name: 'Lightning', emoji: '⚡', color: '#FFC107', description: 'Shrinks all opponents!', type: 'offense' },
  { id: 'star', name: 'Star Power', emoji: '⭐', color: '#FFEB3B', description: 'Invincibility + speed boost!', type: 'special' },
  { id: 'shield', name: 'Shield', emoji: '🛡️', color: '#03A9F4', description: 'Blocks one incoming attack!', type: 'defense' },
  { id: 'magnet', name: 'Coin Magnet', emoji: '🧲', color: '#9C27B0', description: 'Attracts nearby coins!', type: 'speed' },
  { id: 'ghost', name: 'Invisibility', emoji: '👻', color: '#B0BEC5', description: 'Phase through obstacles!', type: 'special' },
];

// Track definitions
export interface TrackPoint {
  x: number;
  y: number;
}

export interface TrackDef {
  id: string;
  name: string;
  description: string;
  difficulty: number;
  emoji: string;
  bgColor: string;
  roadColor: string;
  grassColor: string;
  points: TrackPoint[];
  coinReward: number;
}

export const TRACKS: TrackDef[] = [
  {
    id: 'speedway',
    name: 'Sunset Speedway',
    description: 'A classic oval track with gentle curves. Perfect for beginners.',
    difficulty: 1,
    emoji: '🌅',
    bgColor: '#1a1a2e',
    roadColor: '#3d3d5c',
    grassColor: '#2d5a27',
    points: generateOvalTrack(400, 300, 350, 200),
    coinReward: 30,
  },
  {
    id: 'canyon',
    name: 'Canyon Drift',
    description: 'Winding mountain roads with hairpin turns. Test your skills!',
    difficulty: 2,
    emoji: '🏔️',
    bgColor: '#2d1b69',
    roadColor: '#4a4a4a',
    grassColor: '#3d2914',
    points: generateWindingTrack(),
    coinReward: 50,
  },
  {
    id: 'neon',
    name: 'Neon Circuit',
    description: 'Futuristic city circuit with sharp angles and long straights.',
    difficulty: 3,
    emoji: '🌃',
    bgColor: '#0a0a1a',
    roadColor: '#1a1a3a',
    grassColor: '#0d0d2b',
    points: generateNeonTrack(),
    coinReward: 80,
  },
  {
    id: 'volcano',
    name: 'Volcano Valley',
    description: 'Dangerous volcanic terrain with lava hazards and tight corners.',
    difficulty: 3,
    emoji: '🌋',
    bgColor: '#1a0a0a',
    roadColor: '#4a2a2a',
    grassColor: '#2a1010',
    points: generateVolcanoTrack(),
    coinReward: 100,
  },
];

export interface TrackSaveData {
  wins: number;
  bestTime: number;
  races: number;
  coins: number;
}

function generateOvalTrack(cx: number, cy: number, rx: number, ry: number): TrackPoint[] {
  const points: TrackPoint[] = [];
  const steps = 100;
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    // Add some variation
    const rxVar = rx + Math.sin(angle * 3) * 20;
    const ryVar = ry + Math.cos(angle * 2) * 15;
    points.push({
      x: cx + Math.cos(angle) * rxVar,
      y: cy + Math.sin(angle) * ryVar,
    });
  }
  return points;
}

function generateWindingTrack(): TrackPoint[] {
  const points: TrackPoint[] = [];
  const steps = 80;
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const rx = 350 + Math.sin(angle * 4) * 80;
    const ry = 250 + Math.cos(angle * 3) * 60;
    points.push({
      x: 400 + Math.cos(angle) * rx,
      y: 300 + Math.sin(angle) * ry,
    });
  }
  return points;
}

function generateNeonTrack(): TrackPoint[] {
  const points: TrackPoint[] = [];
  const center = { x: 400, y: 300 };
  // Create a more angular track
  const corners = [
    { x: 200, y: 150 },
    { x: 600, y: 100 },
    { x: 700, y: 250 },
    { x: 650, y: 450 },
    { x: 450, y: 500 },
    { x: 150, y: 450 },
    { x: 100, y: 300 },
  ];
  
  for (let i = 0; i < corners.length; i++) {
    const curr = corners[i];
    const next = corners[(i + 1) % corners.length];
    const segSteps = 12;
    for (let j = 0; j < segSteps; j++) {
      const t = j / segSteps;
      points.push({
        x: curr.x + (next.x - curr.x) * t,
        y: curr.y + (next.y - curr.y) * t,
      });
    }
  }
  return points;
}

function generateVolcanoTrack(): TrackPoint[] {
  const points: TrackPoint[] = [];
  const steps = 90;
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const rx = 320 + Math.sin(angle * 5) * 50;
    const ry = 240 + Math.cos(angle * 4) * 40;
    points.push({
      x: 400 + Math.cos(angle) * rx,
      y: 300 + Math.sin(angle) * ry,
    });
  }
  return points;
}
