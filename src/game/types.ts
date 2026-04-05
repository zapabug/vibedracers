import { CarDef, TrackDef, TrackPoint } from './constants';

export interface CarStats {
  speed: number;
  acceleration: number;
  handling: number;
  grip: number;
}

export interface UpgradedCar extends CarDef {
  stats: CarStats;
}

export interface PlayerCar {
  car: UpgradedCar;
  coins: number;
  wins: Record<string, number>; // trackId -> wins
  races: Record<string, number>; // trackId -> races
  bestTimes: Record<string, number>; // trackId -> best time in ms
}

export interface Position {
  x: number;
  y: number;
  angle: number;
  speed: number;
}

export interface Racer {
  id: string;
  name: string;
  color: string;
  accentColor: string;
  emoji: string;
  stats: CarStats;
  position: Position;
  trackProgress: number; // 0 to 1 along the track
  lap: number; // 0 to LAP_COUNT
  finished: boolean;
  finishTime?: number;
  item?: string | null; // current held item id
  shielded: boolean;
  boosted: boolean;
  boostTimer: number;
  shrinkTimer: number;
  invincibleTimer: number;
  phaseTimer: number;
  fireTrailTimer: number;
  isPlayer: boolean;
  aiOffset: number; // lateral offset from track center
}

export interface ItemBox {
  trackPosition: number; // 0 to 1 along track
  active: boolean;
  respawnTimer: number;
  x: number;
  y: number;
}

export interface Projectile {
  type: string;
  x: number;
  y: number;
  targetId?: string;
  sourceId: string;
  active: boolean;
  speed: number;
  angle: number;
  lifetime: number;
}

export interface RaceState {
  racers: Racer[];
  items: ItemBox[];
  projectiles: Projectile[];
  track: TrackDef;
  countdown: number; // 3, 2, 1, 0
  startTime: number;
  elapsedTime: number;
  finished: boolean;
  _resultsShown?: boolean;
  _lastProgress?: number;
}
