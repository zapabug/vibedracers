import { Racer, Position, RaceState, ItemBox, Projectile } from './types';
import { 
  TRACK_WIDTH, LAP_COUNT, AI_COUNT, ITEM_BOX_COUNT, 
  CARS, ITEMS, ITEMS as ITEM_DEFS, CarDef, TrackDef, TrackPoint,
  STAT_MIN, STAT_MAX, GameState,
} from './constants';

// Helper: get point on track at progress 0-1
export function getTrackPoint(points: TrackPoint[], progress: number): { x: number; y: number } {
  const idx = progress * points.length;
  const i = Math.floor(idx) % points.length;
  const next = (i + 1) % points.length;
  const t = idx - Math.floor(idx);
  return {
    x: points[i].x + (points[next].x - points[i].x) * t,
    y: points[i].y + (points[next].y - points[i].y) * t,
  };
}

// Helper: get track direction at progress
export function getTrackDirection(points: TrackPoint[], progress: number): number {
  const ahead = getTrackPoint(points, (progress + 0.002) % 1);
  const behind = getTrackPoint(points, (progress - 0.002 + 1) % 1);
  return Math.atan2(ahead.y - behind.y, ahead.x - behind.x);
}

// Helper: get track normal at progress (perpendicular)
export function getTrackNormal(points: TrackPoint[], progress: number): number {
  return getTrackDirection(points, progress) + Math.PI / 2;
}

// Helper: distance between two points
export function dist(x1: number, y1: number, x2: number, y2: number): number {
  return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
}

// Helper: clamp value
export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

// Convert stat (1-10) to game value
export function statToValue(stat: number, min: number, max: number): number {
  return min + (stat / 10) * (max - min);
}

// Create a player racer
export function createPlayerRacer(
  car: CarDef,
  stats: { speed: number; acceleration: number; handling: number; grip: number },
  track: TrackDef
): Racer {
  return {
    id: 'player',
    name: car.name,
    color: car.color,
    accentColor: car.accentColor,
    emoji: car.emoji,
    stats: {
      speed: statToValue(stats.speed, 0.5, 4),
      acceleration: statToValue(stats.acceleration, 0.01, 0.06),
      handling: statToValue(stats.handling, 0.01, 0.04),
      grip: statToValue(stats.grip, 0.92, 0.99),
    },
    position: { x: 0, y: 0, angle: 0, speed: 0 },
    trackProgress: 0,
    lap: 0,
    finished: false,
    item: null,
    shielded: false,
    boosted: false,
    boostTimer: 0,
    shrinkTimer: 0,
    invincibleTimer: 0,
    phaseTimer: 0,
    fireTrailTimer: 0,
    isPlayer: true,
    aiOffset: 0,
  };
}

// Create AI racer
export function createAIRacer(
  car: CarDef,
  track: TrackDef,
  startProgress: number
): Racer {
  const handlingBuff = Math.random() * 2 + 0; // small handling buff for AI
  const aiLevel = track.difficulty; // AI scales with track difficulty
  
  return {
    id: `ai_${car.id}_${startProgress}`,
    name: car.name,
    color: car.color,
    accentColor: car.color,
    emoji: car.emoji,
    stats: {
      speed: statToValue(Math.min(car.speed + aiLevel, STAT_MAX), 2, 6.5),
      acceleration: statToValue(Math.min(car.acceleration + aiLevel * 0.5, STAT_MAX), 0.0004, 0.0022),
      handling: statToValue(Math.min(car.handling + handlingBuff, STAT_MAX), 0.015, 0.03),
      grip: statToValue(car.grip, 0.93, 0.985),
    },
    position: { x: 0, y: 0, angle: 0, speed: 0 },
    trackProgress: startProgress,
    lap: 0,
    finished: false,
    item: null,
    shielded: false,
    boosted: false,
    boostTimer: 0,
    shrinkTimer: 0,
    invincibleTimer: 0,
    phaseTimer: 0,
    fireTrailTimer: 0,
    isPlayer: false,
    aiOffset: (Math.random() - 0.5) * TRACK_WIDTH * 0.4,
  };
}

// Initialize race
export function initRace(track: TrackDef, playerCar: CarDef, playerStats: { speed: number; acceleration: number; handling: number; grip: number }): RaceState {
  const player = createPlayerRacer(playerCar, playerStats, track);
  const startPoint = getTrackPoint(track.points, 0);
  const startAngle = getTrackDirection(track.points, 0);
  
  player.position = {
    x: startPoint.x,
    y: startPoint.y,
    angle: startAngle,
    speed: 0,
  };

  // AI racers
  const aiRacers: Racer[] = [];
  const availableCars = CARS.filter(c => c.id !== playerCar.id);
  // Shuffle and pick
  const shuffled = [...availableCars].sort(() => Math.random() - 0.5);
  
  for (let i = 0; i < AI_COUNT; i++) {
    const car = shuffled[i % shuffled.length];
    const startP = 0.98 - (i * 0.02); // stagger start positions
    const ai = createAIRacer(car, track, startP > 0 ? startP : 0.98 + startP);
    
    const pos = getTrackPoint(track.points, ai.trackProgress);
    const normal = getTrackNormal(track.points, ai.trackProgress);
    ai.position = {
      x: pos.x + Math.cos(normal) * ai.aiOffset,
      y: pos.y + Math.sin(normal) * ai.aiOffset,
      angle: getTrackDirection(track.points, ai.trackProgress),
      speed: 0,
    };
    aiRacers.push(ai);
  }

  // Item boxes
  const items: ItemBox[] = [];
  for (let i = 0; i < ITEM_BOX_COUNT; i++) {
    const pos = (i + 0.5) / ITEM_BOX_COUNT;
    const point = getTrackPoint(track.points, pos);
    items.push({
      trackPosition: pos,
      active: true,
      respawnTimer: 0,
      x: point.x,
      y: point.y,
    });
  }

  return {
    racers: [player, ...aiRacers],
    items,
    projectiles: [],
    track,
    countdown: 3,
    startTime: 0,
    elapsedTime: 0,
    finished: false,
  };
}

// Input state
export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  useItem: boolean;
}

// Update race state
export function updateRace(
  race: RaceState,
  input: InputState,
  dt: number
): RaceState {
  if (race.countdown > 0) {
    race.countdown -= dt;
    if (race.countdown < 0) race.countdown = 0;
    return { ...race };
  }

  if (race.startTime === 0) {
    race.startTime = performance.now();
  }

  race.elapsedTime = performance.now() - race.startTime;

  // Update player
  const player = race.racers.find(r => r.isPlayer);
  if (player && !player.finished) {
    updatePlayerRacer(player, input, dt, race.track);
  }

  // Update AI
  race.racers.forEach(racer => {
    if (!racer.isPlayer && !racer.finished) {
      updateAIRacer(racer, dt, race.track);
    }
  });

  // Update projectiles
  race.projectiles = race.projectiles.filter(p => {
    if (!p.active) return false;
    p.lifetime -= dt;
    if (p.lifetime <= 0) return false;

    if (p.targetId && race.racers.length > 0) {
      // Homing
      const target = race.racers.find(r => r.id === p.targetId);
      if (target && !target.invincibleTimer && target.shrinkTimer === 0) {
        const dx = target.position.x - p.x;
        const dy = target.position.y - p.y;
        const targetAngle = Math.atan2(dy, dx);
        p.angle += (targetAngle - p.angle) * 0.1;
      }
    }

    p.x += Math.cos(p.angle) * p.speed * dt * 0.1;
    p.y += Math.sin(p.angle) * p.speed * dt * 0.1;

    // Check collision with racers
    if (!p.targetId || p.type === 'banana') {
      for (const racer of race.racers) {
        if (racer.id === p.sourceId || racer.finished) continue;
        if (dist(p.x, p.y, racer.position.x, racer.position.y) < 20 * (racer.shrinkTimer > 0 ? 0.5 : 1)) {
          if (racer.invincibleTimer > 0 || racer.shielded) {
            if (racer.shielded) racer.shielded = false;
            return false;
          }
          applyHit(racer, p.type);
          return false;
        }
      }
    }

    return true;
  });

  // Update items respawn
  race.items.forEach(item => {
    if (!item.active) {
      item.respawnTimer -= dt;
      if (item.respawnTimer <= 0) {
        item.active = true;
      }
    }
  });

  // Check item box pickup
  if (player && !player.finished) {
    race.items.forEach(item => {
      if (item.active && !player.item) {
        const dx = player.position.x - item.x;
        const dy = player.position.y - item.y;
        if (Math.sqrt(dx * dx + dy * dy) < 30) {
          const randomItem = ITEMS[Math.floor(Math.random() * ITEMS.length)];
          player.item = randomItem.id;
          item.active = false;
          item.respawnTimer = 5;
        }
      }
    });
  }

  // Check race finish
  const allFinished = race.racers.every(r => r.finished);
  if (allFinished) {
    race.finished = true;
  }

  const newRacers = [...race.racers];
  const newProjectiles = [...race.projectiles];

  return {
    ...race,
    racers: newRacers,
    projectiles: newProjectiles,
  };
}

function applyHit(racer: Racer, itemType: string) {
  switch (itemType) {
    case 'shell':
      racer.speed *= 0.3;
      break;
    case 'banana':
      racer.speed *= 0.5;
      break;
    case 'lightning':
      racer.shrinkTimer = 3;
      racer.speed *= 0.5;
      break;
  }
}

function updatePlayerRacer(
  racer: Racer,
  input: InputState,
  dt: number,
  track: TrackDef
) {
  // Timer effects
  if (racer.boostTimer > 0) racer.boostTimer -= dt;
  if (racer.shrinkTimer > 0) racer.shrinkTimer -= dt;
  if (racer.invincibleTimer > 0) racer.invincibleTimer -= dt;
  if (racer.phaseTimer > 0) racer.phaseTimer -= dt;
  if (racer.fireTrailTimer > 0) racer.fireTrailTimer -= dt;

  const scale = racer.shrinkTimer > 0 ? 0.5 : 1;
  const boostMult = racer.boostTimer > 0 ? 1.5 : 1;

  // Acceleration
  const targetSpeed = racer.stats.speed * scale * boostMult;
  if (input.up) {
    racer.position.speed += racer.stats.acceleration * dt * 0.1;
  } else if (input.down) {
    racer.position.speed -= racer.stats.acceleration * 1.5 * dt * 0.1;
  } else {
    // Decelerate
    racer.position.speed *= (1 - dt * 0.5);
  }

  racer.position.speed = clamp(racer.position.speed, -targetSpeed * 0.3, targetSpeed);

  // Handle turnin
  if (Math.abs(racer.position.speed) > 0.1) {
    const turnAmount = racer.stats.handling * dt * 0.15 * Math.sign(racer.position.speed);
    if (input.left) {
      racer.position.angle -= turnAmount;
    }
    if (input.right) {
      racer.position.angle += turnAmount;
    }
  }

  // Update position
  racer.position.x += Math.cos(racer.position.angle) * racer.position.speed * dt * 0.05;
  racer.position.y += Math.sin(racer.position.angle) * racer.position.speed * dt * 0.05;

  // Track following - pull towards track if drifting
  const nearest = findNearestTrackPoint(racer.position.x, racer.position.y, track.points);
  const trackPoint = getTrackPoint(track.points, nearest.progress);
  const normal = getTrackNormal(track.points, nearest.progress);
  
  // Distance from track center
  const dx = racer.position.x - trackPoint.x;
  const dy = racer.position.y - trackPoint.y;
  const distFromCenter = Math.sqrt(dx * dx + dy * dy);
  
  // If off track, slow down and pull back
  if (distFromCenter > TRACK_WIDTH / 2) {
    racer.position.speed *= 0.97;
    const pullStrength = 0.02 * racer.stats.grip;
    const angleToCenter = Math.atan2(trackPoint.y - racer.position.y, trackPoint.x - racer.position.x);
    racer.position.x += Math.cos(angleToCenter) * pullStrength * dt * 10;
    racer.position.y += Math.sin(angleToCenter) * pullStrength * dt * 10;
  }

  racer.trackProgress = nearest.progress % 1;
  if (racer.trackProgress < 0) racer.trackProgress += 1;

  // Lap detection
  if (nearest.progress > 0.9 && racer._lastProgress < 0.1 && racer.trackProgress < 0.1) {
    racer.lap++;
    if (racer.lap >= LAP_COUNT) {
      racer.finished = true;
      racer.finishTime = performance.now();
    }
  }
  racer._lastProgress = racer.trackProgress;
}

function updateAIRacer(
  racer: Racer,
  dt: number,
  track: TrackDef,
) {
  // Timer effects
  if (racer.boostTimer > 0) racer.boostTimer -= dt;
  if (racer.shrinkTimer > 0) racer.shrinkTimer -= dt;
  if (racer.invincibleTimer > 0) racer.invincibleTimer -= dt;
  if (racer.phaseTimer > 0) racer.phaseTimer -= dt;
  if (racer.fireTrailTimer > 0) racer.fireTrailTimer -= dt;

  const scale = racer.shrinkTimer > 0 ? 0.5 : 1;
  const boostMult = racer.boostTimer > 0 ? 1.5 : 1;

  // Simple AI: follow track direction
  const lookAhead = 0.03;
  const targetPoint = getTrackPoint(track.points, (racer.trackProgress + lookAhead) % 1);
  const currentAngle = Math.atan2(
    targetPoint.y - racer.position.y,
    targetPoint.x - racer.position.x
  );
  
  // Turn towards target
  let angleDiff = currentAngle - racer.position.angle;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
  
  racer.position.angle += clamp(angleDiff * 2, -racer.stats.handling, racer.stats.handling);

  // Speed control
  const targetSpeed = racer.stats.speed * scale * boostMult * 
    (1 - Math.abs(angleDiff) * 0.5); // Slow down for turns
  
  if (racer.position.speed < targetSpeed) {
    racer.position.speed += racer.stats.acceleration * dt * 0.08;
  } else {
    racer.position.speed *= 0.98;
  }

  racer.position.speed = clamp(racer.position.speed, 0, targetSpeed);

  // Calculate position from track progress + offset
  const trackPt = getTrackPoint(track.points, racer.trackProgress);
  const normal = getTrackNormal(track.points, racer.trackProgress);
  
  racer.position.x += Math.cos(racer.position.angle) * racer.position.speed * dt * 0.05;
  racer.position.y += Math.sin(racer.position.angle) * racer.position.speed * dt * 0.05;

  // Pull towards track
  const nearest = findNearestTrackPoint(racer.position.x, racer.position.y, track.points);
  const trackPoint = getTrackPoint(track.points, nearest.progress);
  const dx = racer.position.x - trackPoint.x;
  const dy = racer.position.y - trackPoint.y;
  const distFromCenter = Math.sqrt(dx * dx + dy * dy);
  
  if (distFromCenter > TRACK_WIDTH / 2) {
    racer.position.speed *= 0.97;
    const angleToCenter = Math.atan2(trackPoint.y - racer.position.y, trackPoint.x - racer.position.x);
    racer.position.x += Math.cos(angleToCenter) * 0.3;
    racer.position.y += Math.sin(angleToCenter) * 0.3;
  }

  // Track progress
  racer.trackProgress = nearest.progress % 1;
  if (racer.trackProgress < 0) racer.trackProgress += 1;

  // Lap detection
  if (nearest.progress > 0.9 && (racer._lastProgress || racer.trackProgress) < 0.1 && racer.trackProgress < 0.1) {
    racer.lap++;
    if (racer.lap >= LAP_COUNT) {
      racer.finished = true;
      racer.finishTime = performance.now();
    }
  }
  racer._lastProgress = racer.trackProgress;

  // AI item usage (simple: use item when available)
  if (racer.item && Math.random() < 0.01) {
    // AI could use items - simplified for now
  }
}

function findNearestTrackPoint(x: number, y: number, points: TrackPoint[]): { progress: number; distance: number } {
  let minDist = Infinity;
  let bestIdx = 0;
  
  for (let i = 0; i < points.length; i++) {
    const dx = x - points[i].x;
    const dy = y - points[i].y;
    const d = dx * dx + dy * dy;
    if (d < minDist) {
      minDist = d;
      bestIdx = i;
    }
  }
  
  return { progress: bestIdx / points.length, distance: Math.sqrt(minDist) };
}

// Use item for a racer
export function useItem(racer: Racer, allRacers: Racer[]): { newRacers: Racer[]; newProjectiles: Projectile[] } {
  if (!racer.item) return { newRacers: allRacers, newProjectiles: [] };

  const itemDef = ITEM_DEFS.find(i => i.id === racer.item);
  const newProjectiles: Projectile[] = [];

  switch (racer.item) {
    case 'mushroom':
      racer.boostTimer = 2;
      break;
    case 'shell':
      // Find target (racer ahead)
      const sorted = [...allRacers].sort((a, b) => getRacerScore(b) - getRacerScore(a));
      const idx = sorted.findIndex(r => r.id === racer.id);
      if (idx > 0) {
        const target = sorted[idx - 1];
        newProjectiles.push({
          type: 'shell',
          x: racer.position.x,
          y: racer.position.y,
          targetId: target.id,
          sourceId: racer.id,
          active: true,
          speed: 8,
          angle: 0,
          lifetime: 10,
        });
      }
      break;
    case 'banana':
      newProjectiles.push({
        type: 'banana',
        x: racer.position.x - Math.cos(racer.position.angle) * 20,
        y: racer.position.y - Math.sin(racer.position.angle) * 20,
        sourceId: racer.id,
        active: true,
        speed: 0,
        angle: 0,
        lifetime: 30,
      });
      break;
    case 'lightning':
      allRacers.forEach(r => {
        if (r.id !== racer.id) {
          r.shrinkTimer = 4;
          r.speed *= 0.5;
        }
      });
      break;
    case 'star':
      racer.invincibleTimer = 5;
      racer.boostTimer = 5;
      break;
    case 'shield':
      racer.shielded = true;
      break;
    case 'magnet':
      // Simulated - coins would be handled in main game
      racer.boostTimer = 3;
      break;
    case 'ghost':
      racer.phaseTimer = 4;
      break;
  }

  racer.item = null;
  return { newRacers: allRacers, newProjectiles };
}

export function getRacerScore(racer: Racer): number {
  return racer.lap * 1000 + racer.trackProgress;
}

export function getRacerPositions(racers: Racer[]): Racer[] {
  return [...racers].sort((a, b) => getRacerScore(b) - getRacerScore(a));
}

// Add _lastProgress to Racer type for lap detection
declare module './types' {
  interface Racer {
    _lastProgress?: number;
  }
}
