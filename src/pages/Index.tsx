import { useState, useEffect, useRef, useCallback } from 'react';
import { useSeoMeta } from '@unhead/react';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import {
  CARS, TRACKS, ITEMS, LAP_COUNT, STAT_MIN, STAT_MAX,
  UPGRADE_COIN_COST_BASE, UPGRADE_COIN_INCREMENT,
  CarDef, CarStats,
  GameState,
} from '@/game/constants';
import {
  initRace, updateRace, useItem as useItemFn, getRacerPositions,
  getRacerScore, InputState,
} from '@/game/engine';
import { Racer, RaceState } from '@/game/types';

// ─────────────────────────── SAVE DATA ────────────────────────────

interface SaveData {
  coins: number;
  carUpgrades: Record<string, CarStats>;
  wins: Record<string, number>;
  bestTimes: Record<string, number>;
  races: Record<string, number>;
}

const defaultSave: SaveData = {
  coins: 200,
  carUpgrades: {},
  wins: {},
  bestTimes: {},
  races: {},
};

const CAR_STATS: (keyof CarStats)[] = ['speed', 'acceleration', 'handling', 'grip'];

const getCarStats = (car: CarDef, upgrades: CarStats | undefined): CarStats => ({
  speed: car.speed + (upgrades?.speed ?? 0),
  acceleration: car.acceleration + (upgrades?.acceleration ?? 0),
  handling: car.handling + (upgrades?.handling ?? 0),
  grip: car.grip + (upgrades?.grip ?? 0),
});

function formatTime(ms: number): string {
  if (ms <= 0) return '--:--.--';
  const totalSec = ms / 1000;
  const min = Math.floor(totalSec / 60);
  const sec = Math.floor(totalSec % 60);
  const frac = Math.floor((ms % 1000) / 10);
  return `${min}:${sec.toString().padStart(2, '0')}.${frac.toString().padStart(2, '0')}`;
}

// ───────────────── PSEUDO-3D ROAD ENGINE ─────────────────────────

const SEG_LENGTH = 200;
const ROAD_WIDTH = 2000;
const DRAW_DISTANCE = 150;
const LANES = 3;

interface Segment {
  index: number;
  p1: { world: { x: number; y: number; z: number }; screen: { x: number; y: number; w: number } };
  p2: { world: { x: number; y: number; z: number }; screen: { x: number; y: number; w: number } };
  curve: number;
  color_idx: number;
}

interface RoadColors {
  sky_top: string;
  sky_bot: string;
  ground: string;
  road: string;
  rumble1: string;
  rumble2: string;
  lane: string;
}

function buildTrack(colors: RoadColors): Segment[] {
  const segments: Segment[] = [];
  const LENGTH = 1600;

  for (let n = 0; n < LENGTH; n++) {
    const curve = Math.sin(n * 0.02) * 5 + Math.sin(n * 0.005) * 15;
    const hill = Math.floor(Math.sin(n * 0.003) * 40);

    segments.push({
      index: n,
      p1: { world: { x: 0, y: hill, z: n * SEG_LENGTH }, screen: { x: 0, y: 0, w: 0 } },
      p2: { world: { x: 0, y: Math.floor(Math.sin((n + 1) * 0.003) * 40), z: (n + 1) * SEG_LENGTH }, screen: { x: 0, y: 0, w: 0 } },
      curve,
      color_idx: Math.floor(n / 3) % 2,
    });
  }

  return segments;
}

function project(world: { x: number; y: number; z: number }, camX: number, camY: number, camZ: number, width: number, height: number, depth: number) {
  const camDepth = 1 / Math.tan((80 / 2) * Math.PI / 180);
  const transZ = world.z - camZ;
  if (transZ <= 0) return { x: 0, y: 0, w: 0, scale: 0 };
  const scale = camDepth / transZ;
  return {
    x: Math.round(width / 2 + scale * (world.x - camX) * width / 2),
    y: Math.round(height / 2 - scale * (world.y - camY) * height / 2),
    w: Math.round(scale * ROAD_WIDTH * width / 2),
    scale,
  };
}

function drawPoly(ctx: CanvasRenderingContext2D, c: string, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function drawSegment(ctx: CanvasRenderingContext2D, w: number, colors: RoadColors, s: Segment) {
  const p1 = s.p1.screen;
  const p2 = s.p2.screen;

  if (p2.y >= p1.y) return;

  // Grass
  ctx.fillStyle = colors.ground;
  ctx.fillRect(0, p2.y, w, p1.y - p2.y);

  const rumbleW1 = p1.w * 1.1;
  const rumbleW2 = p2.w * 1.1;
  const rumbleCol = s.color_idx ? colors.rumble1 : colors.rumble2;

  // Rumble left
  drawPoly(ctx, rumbleCol, p1.x - rumbleW1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - rumbleW2, p2.y);
  // Rumble right
  drawPoly(ctx, rumbleCol, p1.x + p1.w, p1.y, p1.x + rumbleW1, p1.y, p2.x + rumbleW2, p2.y, p2.x + p2.w, p2.y);

  // Road
  drawPoly(ctx, colors.road, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y);

  // Lane markings
  if (s.color_idx && p2.w > 3) {
    const lw1 = Math.max(1, p1.w * 0.01);
    const lw2 = Math.max(1, p2.w * 0.01);
    for (let l = 1; l < LANES; l++) {
      const lx1 = p1.x - p1.w + (p1.w * 2 / LANES) * l;
      const lx2 = p2.x - p2.w + (p2.w * 2 / LANES) * l;
      drawPoly(ctx, colors.lane, lx1 - lw1, p1.y, lx1 + lw1, p1.y, lx2 + lw2, p2.y, lx2 - lw2, p2.y);
    }
  }
}

function drawCar(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, color: string, accent: string, boost: boolean, inv: boolean, shrink: boolean, phase: boolean) {
  const w = 100 * scale;
  const h = 60 * scale;
  if (w < 10 || h < 6) return;

  const sc = shrink ? 0.7 : 1;
  const drawW = w * sc;
  const drawH = h * sc;
  const shake = boost ? Math.sin(Date.now() * 0.04) * 2 * scale : 0;

  ctx.save();
  ctx.translate(shake, 0);

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 3 * sc, drawW * 0.5, drawH * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Body
  ctx.fillStyle = inv ? `hsl(${Date.now() % 360}, 80%, 60%)` : color;
  ctx.beginPath();
  ctx.roundRect(x - drawW * 0.45, y - drawH, drawW * 0.9, drawH * 0.85, Math.max(2, drawW * 0.15));
  ctx.fill();

  // Windshield
  ctx.fillStyle = '#87CEEB99';
  ctx.beginPath();
  ctx.roundRect(x - drawW * 0.25, y - drawH * 0.75, drawW * 0.5, drawH * 0.25, Math.max(1, drawW * 0.1));
  ctx.fill();

  // Stripe
  ctx.fillStyle = accent || '#ffffff44';
  ctx.fillRect(x - drawW * 0.15, y - drawH * 0.7, drawW * 0.3, Math.max(2, drawH * 0.2));

  // Wheels
  ctx.fillStyle = '#222';
  const ww = Math.max(2, drawW * 0.12);
  const wh = Math.max(1, drawH * 0.15);
  ctx.fillRect(x - drawW * 0.48, y - drawH * 0.12, ww, wh);
  ctx.fillRect(x + drawW * 0.36, y - drawH * 0.12, ww, wh);

  // Boost exhaust
  if (boost) {
    for (let i = 0; i < 6; i++) {
      const fx = x + (Math.random() - 0.5) * drawW * 0.4;
      const fy = y + Math.random() * drawH * 0.15;
      ctx.fillStyle = `rgba(255, ${100 + Math.random() * 100}, 0, ${0.4 + Math.random() * 0.6})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 2 + Math.random() * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Phase effect
  if (phase) {
    ctx.globalAlpha = 0.5 + Math.sin(Date.now() * 0.01) * 0.3;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5 * scale;
    ctx.beginPath();
    ctx.roundRect(x - drawW * 0.48, y - drawH * 1.05, drawW * 0.96, drawH * 1.15, Math.max(2, drawW * 0.15));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

function drawAISprite(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, accent: string) {
  if (w < 5) return;
  const sw = Math.max(8, w * 0.08);
  const sh = Math.max(5, h * 0.025);

  ctx.save();

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(x, y + sh * 0.15, sw * 0.5, sh * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();

  // Body
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x - sw * 0.45, y - sh, sw * 0.9, sh * 0.85, Math.max(1, sw * 0.12));
  ctx.fill();

  // Stripe
  ctx.fillStyle = accent || '#ffffff44';
  ctx.fillRect(x - sw * 0.12, y - sh * 0.7, sw * 0.24, Math.max(1, sh * 0.18));

  // Windshield
  ctx.fillStyle = '#87CEEB88';
  ctx.beginPath();
  ctx.roundRect(x - sw * 0.2, y - sh * 0.65, sw * 0.4, sh * 0.2, Math.max(1, sw * 0.08));
  ctx.fill();

  // Wheels
  ctx.fillStyle = '#222';
  const ww = Math.max(1, sw * 0.1);
  const wh = Math.max(1, sh * 0.12);
  ctx.fillRect(x - sw * 0.48, y - sh * 0.1, ww, wh);
  ctx.fillRect(x + sw * 0.38, y - sh * 0.1, ww, wh);

  ctx.restore();
}

// ─────────────────────── COLORS PER TRACK ────────────────────────

const TRACK_COLORS: Record<string, RoadColors> = {
  speedway: {
    sky_top: '#1a1a2e',
    sky_bot: '#3d2d1e',
    ground: '#2d5a27',
    road: '#3d3d5c',
    rumble1: '#cc0000',
    rumble2: '#ffffff',
    lane: '#ffffff33',
  },
  canyon: {
    sky_top: '#2d1b69',
    sky_bot: '#6a3d1d',
    ground: '#3d2914',
    road: '#4a4a4a',
    rumble1: '#ff6600',
    rumble2: '#ffffff',
    lane: '#ffffff22',
  },
  neon: {
    sky_top: '#0a0a1a',
    sky_bot: '#1a0a3a',
    ground: '#0d0d2b',
    road: '#1a1a3a',
    rumble1: '#ff00ff',
    rumble2: '#00ffff',
    lane: '#00ffff33',
  },
  volcano: {
    sky_top: '#1a0a0a',
    sky_bot: '#4a1a0a',
    ground: '#2a1010',
    road: '#4a2a2a',
    rumble1: '#ff4400',
    rumble2: '#ffaa00',
    lane: '#ffffff22',
  },
};

// ──────────────────────── MAIN PAGE ────────────────────────

const Index = () => {
  useSeoMeta({
    title: 'Nitro Racers 🏁 - Retro Racing Game',
    description: 'Pick your car, upgrade stats, grab power-ups and race against AI!',
  });

  const [saveData, setSaveData] = useLocalStorage<SaveData>('nitro-racers-save', defaultSave);
  const [gameState, setGameState] = useState<GameState>('menu');
  const [selectedCarIdx, setSelectedCarIdx] = useState(0);
  const [selectedTrackIdx, setSelectedTrackIdx] = useState(0);
  const [raceState, setRaceState] = useState<RaceState | null>(null);
  const [racePositions, setRacePositions] = useState<Racer[]>([]);
  const [countdownNum, setCountdownNum] = useState(3);
  const [results, setResults] = useState<{ racer: Racer; position: number }[]>([]);
  const [tiltAngle, setTiltAngle] = useState(0);
  const [tiltOk, setTiltOk] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const keysRef = useRef<InputState>({ up: false, down: false, left: false, right: false, useItem: false });
  const itemUsedRef = useRef(false);
  const raceRef = useRef<RaceState | null>(null);
  const rafRef = useRef(0);
  const lastTimeRef = useRef(0);
  const steerRef = useRef(0);
  const segmentsRef = useRef<Segment[]>([]);

  const selectedCar = CARS[selectedCarIdx];
  const selectedTrack = TRACKS[selectedTrackIdx];
  const carStats = getCarStats(selectedCar, saveData.carUpgrades[selectedCar.id]);
  const totalCoins = saveData.coins;

  // ── KEYBOARD ──
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = keysRef.current;
      switch (e.key) {
        case 'ArrowUp': case 'w': k.up = true; break;
        case 'ArrowDown': case 's': k.down = true; break;
        case 'ArrowLeft': case 'a': k.left = true; break;
        case 'ArrowRight': case 'd': k.right = true; break;
        case ' ':
          if (!itemUsedRef.current) { k.useItem = true; itemUsedRef.current = true; }
          break;
      }
    };
    const up = (e: KeyboardEvent) => {
      const k = keysRef.current;
      switch (e.key) {
        case 'ArrowUp': case 'w': k.up = false; break;
        case 'ArrowDown': case 's': k.down = false; break;
        case 'ArrowLeft': case 'a': k.left = false; break;
        case 'ArrowRight': case 'd': k.right = false; break;
        case ' ': k.useItem = false; break;
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // ── TILT (DeviceOrientation) ──
  useEffect(() => {
    if (!('ontouchstart' in window)) return;

    const req = async () => {
      const DOE = (window as unknown as Record<string, unknown>).DeviceOrientationEvent;
      if (DOE && typeof (DOE as Record<string, unknown>).requestPermission === 'function') {
        try {
          const p = await (DOE as Record<string, (...a: unknown[]) => Promise<string>>).requestPermission!();
          if (p === 'granted') setTiltOk(true);
        } catch { /* denied */ }
      } else {
        setTiltOk(true);
      }
    };
    req();
  }, []);

  useEffect(() => {
    if (!tiltOk) return;
    const h = (e: DeviceOrientationEvent) => {
      setTiltAngle(e.gamma ?? 0);
    };
    window.addEventListener('deviceorientation', h);
    return () => window.removeEventListener('deviceorientation', h);
  }, [tiltOk]);

  // ── TOUCH HELPER ──
  const setBtn = useCallback((key: keyof InputState, val: boolean) => {
    keysRef.current[key] = val;
    if (key === 'useItem' && val && !itemUsedRef.current) itemUsedRef.current = true;
  }, []);

  // ── GAME LOOP ──
  const gameLoop = useCallback((ts: number) => {
    if (!lastTimeRef.current) lastTimeRef.current = ts;
    const dt = Math.min((ts - lastTimeRef.current) / 16.67, 3);
    lastTimeRef.current = ts;

    const race = raceRef.current;
    const canvas = canvasRef.current;
    if (!race || !canvas) {
      rafRef.current = requestAnimationFrame(gameLoop);
      return;
    }

    // Apply tilt to steering
    if (tiltOk && ('ontouchstart' in window)) {
      const gamma = tiltAngle;
      if (Math.abs(gamma) > 5) {
        if (gamma > 5) { keysRef.current.right = true; keysRef.current.left = false; }
        else { keysRef.current.left = true; keysRef.current.right = false; }
      } else {
        keysRef.current.left = false;
        keysRef.current.right = false;
      }
    }

    // Handle item use
    if (keysRef.current.useItem && !itemUsedRef.current) {
      const pl = race.racers.find(r => r.isPlayer);
      if (pl && pl.item && !pl.finished) {
        const res = useItemFn(pl, race.racers);
        res.newProjectiles.forEach(p => race.projectiles.push(p));
      }
      itemUsedRef.current = true;
    }
    if (!keysRef.current.useItem) itemUsedRef.current = false;

    // Update steer
    if (keysRef.current.left) steerRef.current -= 2.5 * dt;
    if (keysRef.current.right) steerRef.current += 2.5 * dt;
    steerRef.current *= 0.90;

    // Update race
    const updated = updateRace(race, keysRef.current, dt);
    raceRef.current = updated;
    setRaceState(updated);
    setRacePositions(getRacerPositions(updated.racers));
    setCountdownNum(Math.ceil(updated.countdown));

    // Check finish
    const player = updated.racers.find(r => r.isPlayer);
    if (player?.finished && !(updated as Record<string, unknown>)._resShown) {
      (updated as Record<string, unknown>)._resShown = true;
      const sorted = getRacerPositions(updated.racers);
      setResults(sorted.map((r, i) => ({ racer: r, position: i + 1 })));
      setSaveData(prev => {
        const tid = updated.track.id;
        const newW = { ...prev.wins };
        const newB = { ...prev.bestTimes };
        const newR = { ...prev.races };
        if (player.finishTime) {
          const rt = player.finishTime - updated.startTime;
          if (!newB[tid] || rt < newB[tid]) newB[tid] = rt;
        }
        if (sorted[0]?.id === 'player') newW[tid] = (newW[tid] ?? 0) + 1;
        newR[tid] = (newR[tid] ?? 0) + 1;
        const coinR = sorted[0]?.id === 'player' ? updated.track.coinReward * 2 : updated.track.coinReward;
        return { ...prev, wins: newW, bestTimes: newB, races: newR, coins: prev.coins + coinR };
      });
      setTimeout(() => setGameState('results'), 1500);
    }

    // ── RENDER FIRST-PERSON ──
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;

    const colors = TRACK_COLORS[race.track.id] ?? TRACK_COLORS.speedway;

    // Sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.55);
    sky.addColorStop(0, colors.sky_top);
    sky.addColorStop(0.5, colors.sky_bot);
    sky.addColorStop(1, colors.ground);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H * 0.55);

    // Ground
    ctx.fillStyle = colors.ground;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);

    // Build segments if empty
    if (segmentsRef.current.length === 0) {
      segmentsRef.current = buildTrack(colors);
      // Update colors in case they are stale
      segmentsRef.current = buildTrack(colors);
    }

    const segments = segmentsRef.current;
    if (segments.length === 0) {
      rafRef.current = requestAnimationFrame(gameLoop);
      return;
    }

    const playerR = updated.racers.find(r => r.isPlayer);
    if (!playerR) {
      rafRef.current = requestAnimationFrame(gameLoop);
      return;
    }

    const baseIdx = Math.floor(playerR.trackProgress * segments.length) % segments.length;

    // ── UPDATE segment positions ──
    let x = 0;
    let dx = 0;
    const camDepth = 1 / Math.tan((80 / 2) * Math.PI / 180);
    const camH = 1000;
    const camZ = 0;

    for (let n = 0; n < DRAW_DISTANCE; n++) {
      const segIdx = (baseIdx + n) % segments.length;
      const seg = segments[segIdx];

      seg.p1.world.z = n * SEG_LENGTH;
      seg.p2.world.z = (n + 1) * SEG_LENGTH;
      seg.p1.world.x = x;
      seg.p2.world.x = x + dx;

      x += dx;
      dx += seg.curve;

      seg.p1.screen = project(seg.p1.world, steerRef.current * 50, camH, camZ, W, H, camDepth);
      seg.p2.screen = project(seg.p2.world, steerRef.current * 50, camH, camZ, W, H, camDepth);
    }

    // ── DRAW segments (back to front) ──
    let maxY = H;
    for (let n = DRAW_DISTANCE - 1; n > 0; n--) {
      const seg = segments[(baseIdx + n) % segments.length];
      if (seg.p2.screen.y >= maxY) continue;

      seg.color_idx = Math.floor(((baseIdx + n) / 3) % 2);
      drawSegment(ctx, W, colors, seg);

      maxY = seg.p2.screen.y;

      // Draw item boxes
      if (seg.p2.screen.w > 8 && n % 20 === 0) {
        const itemSeg = ((baseIdx + n) % segments.length) / segments.length;
        const item = updated.items.find(it => {
          const dist = Math.abs(it.trackPosition - itemSeg);
          return it.active && dist < 0.01;
        });
        if (item) {
          const bx = (seg.p1.screen.x + seg.p2.screen.x) / 2;
          const by = seg.p2.screen.y - 15;
          const bs = seg.p2.screen.w / ROAD_WIDTH;
          ctx.font = `${Math.max(8, 18 * bs)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText('?', bx, by + Math.sin(Date.now() * 0.005) * 5);
        }
      }
    }

    // ── DRAW AI cars ──
    const aiAhead: { racer: Racer; screenIdx: number }[] = [];
    const trackLen = segments.length * SEG_LENGTH;

    for (const racer of updated.racers) {
      if (racer.isPlayer) continue;

      const absRacerZ = racer.trackProgress * trackLen;
      const absPlayerZ = (baseIdx) * SEG_LENGTH;
      let relZ = absRacerZ - absPlayerZ;
      if (relZ > trackLen * 0.5) relZ -= trackLen;
      if (relZ < -trackLen * 0.5) relZ += trackLen;

      const segIdx = Math.floor(relZ / SEG_LENGTH);
      if (segIdx < 2 || segIdx >= DRAW_DISTANCE) continue;

      // Check if ahead or behind
      const isAhead = relZ > 0;
      if (!isAhead && segIdx > 100) continue; // skip way behind

      aiAhead.push({ racer, screenIdx: segIdx });
    }

    // Sort: far first
    aiAhead.sort((a, b) => b.screenIdx - a.screenIdx);

    for (const { racer, screenIdx } of aiAhead) {
      if (screenIdx <= 0 || screenIdx >= DRAW_DISTANCE) continue;
      const seg = segments[(baseIdx + screenIdx) % segments.length];
      if (seg.p2.screen.y < 0 || seg.p2.screen.y > H) continue;

      const drawY = seg.p2.screen.y;

      if (drawY < 0 || drawY > H) continue;

      drawAISprite(
        ctx,
        W / 2,
        drawY,
        W,
        H,
        racer.color,
        racer.accentColor,
      );
    }

    // ── DRAW player car ──
    const isBoost = playerR.boostTimer > 0;
    const isInv = playerR.invincibleTimer > 0;
    const isShr = playerR.shrinkTimer > 0;
    const isPha = playerR.phaseTimer > 0;

    // Tilt the car visually
    ctx.save();
    ctx.translate(W / 2, H - 10);
    ctx.rotate(steerRef.current * 0.015);
    drawCar(
      ctx,
      0,
      0,
      typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1,
      selectedCar.color,
      selectedCar.accentColor,
      isBoost, isInv, isShr, isPha,
    );
    ctx.restore();

    // Speed lines
    if (playerR.position.speed > 2) {
      const alpha = Math.min((playerR.position.speed - 2) / 4, 0.4);
      ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const lx = Math.random() > 0.5 ? Math.random() * W * 0.15 : W - Math.random() * W * 0.15;
        const ly = H * 0.5 + Math.random() * H * 0.3;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx, ly + 15 + playerR.position.speed * 4);
        ctx.stroke();
      }
    }

    rafRef.current = requestAnimationFrame(gameLoop);
  }, [setSaveData, selectedCar, tiltOk, tiltAngle]);

  useEffect(() => {
    if (gameState === 'countdown' || gameState === 'racing') {
      lastTimeRef.current = 0;
      rafRef.current = requestAnimationFrame(gameLoop);
      return () => cancelAnimationFrame(rafRef.current);
    }
  }, [gameState, gameLoop]);

  // Resize canvas
  useEffect(() => {
    const resize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [gameState]);

  // ── START RACE ──
  const startRace = useCallback(() => {
    const car = CARS[selectedCarIdx];
    const track = TRACKS[selectedTrackIdx];
    const stats = getCarStats(car, saveData.carUpgrades[car.id]);
    const race = initRace(track, car, stats);

    segmentsRef.current = [];
    steerRef.current = 0;
    keysRef.current = { up: false, down: false, left: false, right: false, useItem: false };
    itemUsedRef.current = false;
    raceRef.current = race;
    setRaceState(race);
    setCountdownNum(3);
    setGameState('countdown');
  }, [selectedCarIdx, selectedTrackIdx, saveData.carUpgrades]);

  // ── UPGRADE ──
  const upgradeStat = useCallback((stat: keyof CarStats) => {
    const car = CARS[selectedCarIdx];
    const cur = saveData.carUpgrades[car.id] ?? { speed: 0, acceleration: 0, handling: 0, grip: 0 };
    if (cur[stat]! >= 3) return;
    const cost = UPGRADE_COIN_COST_BASE + cur[stat]! * UPGRADE_COIN_INCREMENT;
    if (saveData.coins < cost) return;
    setSaveData(prev => {
      const nu = { ...prev.carUpgrades };
      const cu = { ...(nu[car.id] ?? { speed: 0, acceleration: 0, handling: 0, grip: 0 }) };
      cu[stat]! += 1;
      nu[car.id] = cu;
      return { ...prev, carUpgrades: nu, coins: prev.coins - cost };
    });
  }, [selectedCarIdx, saveData, setSaveData]);


  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  SCREEN: MENU
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (gameState === 'menu') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-purple-950 to-slate-950 flex flex-col items-center justify-center relative overflow-hidden">
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute w-96 h-96 bg-purple-500/20 rounded-full blur-3xl -top-20 -left-20 animate-pulse" />
          <div className="absolute w-80 h-80 bg-cyan-500/15 rounded-full blur-3xl -bottom-16 -right-16 animate-pulse" style={{ animationDelay: '1s' }} />
          <div className="absolute w-64 h-64 bg-pink-500/10 rounded-full blur-3xl top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse" style={{ animationDelay: '2s' }} />
        </div>

        <div className="relative z-10 text-center space-y-8 px-4">
          <div className="space-y-2">
            <div className="text-7xl sm:text-8xl font-black bg-gradient-to-r from-yellow-400 via-orange-500 to-red-500 bg-clip-text text-transparent drop-shadow-2xl">
              NITRO RACERS
            </div>
            <div className="text-3xl sm:text-4xl font-light text-purple-300 tracking-widest uppercase">
              Velocity Unleashed
            </div>
          </div>

          <div className="flex justify-center gap-3 text-5xl animate-bounce">
            <span>🏎️</span><span>💨</span><span>🏁</span>
          </div>

          <div className="text-yellow-400 font-semibold text-xl flex items-center justify-center gap-2 bg-yellow-400/10 px-6 py-2 rounded-full border border-yellow-400/30 max-w-fit mx-auto">
            🪙 {totalCoins} Coins
          </div>

          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center max-w-md mx-auto">
            <button onClick={startRace} className="w-full sm:w-auto px-8 py-4 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold text-lg rounded-xl shadow-lg shadow-green-500/30 hover:shadow-green-500/50 hover:scale-105 active:scale-95 transition-all flex items-center gap-2">
              🏁 Quick Race
            </button>
            <button onClick={() => setGameState('garage')} className="w-full sm:w-auto px-8 py-4 bg-gradient-to-r from-purple-500 to-indigo-600 text-white font-bold text-lg rounded-xl shadow-lg shadow-purple-500/30 hover:shadow-purple-500/50 hover:scale-105 active:scale-95 transition-all flex items-center gap-2">
              🔧 Garage
            </button>
            <button onClick={() => setGameState('track-select')} className="w-full sm:w-auto px-8 py-4 bg-gradient-to-r from-blue-500 to-cyan-600 text-white font-bold text-lg rounded-xl shadow-lg shadow-blue-500/30 hover:shadow-blue-500/50 hover:scale-105 active:scale-95 transition-all flex items-center gap-2">
              🗺️ Tracks
            </button>
          </div>

          <div className="text-gray-400 text-sm space-y-1 mt-4">
            <p className="font-semibold text-gray-300">Controls</p>
            <p>📱 Tilt to steer · Tap GAS / BRAKE pedals</p>
            <p>⌨️ Arrow keys / WASD · SPACE for items</p>
          </div>

          {('ontouchstart' in window) && !tiltOk && (
            <button onClick={async () => {
              const DOE = (window as unknown as Record<string, unknown>).DeviceOrientationEvent;
              if (DOE && typeof (DOE as Record<string, unknown>).requestPermission === 'function') {
                try {
                  const p = await (DOE as Record<string, (...a: unknown[]) => Promise<string>>).requestPermission!();
                  if (p === 'granted') setTiltOk(true);
                } catch { /* noop */ }
              }
            }} className="mt-2 px-6 py-2 bg-cyan-600 text-white rounded-lg text-sm font-semibold hover:bg-cyan-700 transition-colors">
              📐 Enable Tilt Controls
            </button>
          )}

          <div className="text-gray-500 text-xs mt-4">
            Vibed with <a href="https://shakespeare.diy" className="text-purple-400 hover:text-purple-300 underline">Shakespeare</a>
          </div>
        </div>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  SCREEN: GARAGE
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (gameState === 'garage') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-zinc-900 to-slate-950 text-white p-4 sm:p-8">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <button onClick={() => setGameState('menu')} className="px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors flex items-center gap-2">← Back</button>
            <h1 className="text-2xl sm:text-3xl font-bold">🔧 Garage</h1>
            <div className="flex items-center gap-2 bg-yellow-400/10 px-4 py-2 rounded-full border border-yellow-400/30">
              🪙 <span className="font-semibold text-yellow-400">{totalCoins}</span>
            </div>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-3">
            {CARS.map((car, i) => {
              const sel = i === selectedCarIdx;
              const up = saveData.carUpgrades[car.id];
              const anyUp = up && Object.values(up).some(v => v > 0);
              return (
                <button key={car.id} onClick={() => setSelectedCarIdx(i)} className={`flex-shrink-0 px-5 py-3 rounded-xl border-2 transition-all ${sel ? 'border-white bg-white/20 scale-105' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
                  <div className="text-2xl">{car.emoji}</div>
                  <div className="text-sm font-semibold mt-1">{car.name}</div>
                  {anyUp && <div className="text-xs text-green-400">↑</div>}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white/5 border border-white/10 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-4">
                <div className="text-6xl">{selectedCar.emoji}</div>
                <div>
                  <h2 className="text-2xl font-bold">{selectedCar.name}</h2>
                  <p className="text-gray-400 text-sm">{selectedCar.description}</p>
                  <div className="mt-2 text-sm px-3 py-1 rounded-full bg-white/10 inline-block">⚡ {selectedCar.special}</div>
                </div>
              </div>

              <div className="space-y-3 mt-6">
                <h3 className="font-semibold text-lg">Stats</h3>
                {CAR_STATS.map(stat => {
                  const base = selectedCar[stat]!;
                  const upVal = saveData.carUpgrades[selectedCar.id]?.[stat] ?? 0;
                  const total = base + upVal;
                  const cost = UPGRADE_COIN_COST_BASE + upVal * UPGRADE_COIN_INCREMENT;
                  const canUp = upVal < 3 && totalCoins >= cost;

                  return (
                    <div key={stat} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-sm capitalize font-medium">{stat}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-gray-400">{base}</span>
                          {upVal > 0 && <span className="text-sm text-green-400">+{upVal}</span>}
                          <span className="font-bold text-white">{total}</span>
                          <span className="text-xs text-gray-500">/{STAT_MAX}</span>
                        </div>
                      </div>
                      <div className="h-3 bg-white/10 rounded-full overflow-hidden">
                        <div className="h-full rounded-full transition-all" style={{ width: `${(total / STAT_MAX) * 100}%`, background: `linear-gradient(90deg, ${selectedCar.color}, ${selectedCar.accentColor})` }} />
                      </div>
                      {total < STAT_MAX && (
                        <div className="flex justify-between items-center">
                          <button onClick={() => upgradeStat(stat)} disabled={!canUp} className={`text-xs px-3 py-1 rounded-full transition-all ${canUp ? 'bg-green-500/20 text-green-400 hover:bg-green-500/30 border border-green-500/30' : 'bg-white/5 text-gray-600 border border-white/5 cursor-not-allowed'}`}>
                            {upVal >= 3 ? 'MAX' : `Upgrade (+1) — 🪙 ${cost}`}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-2xl p-6 space-y-4">
              <h3 className="font-semibold text-lg">📊 Race Statistics</h3>
              {TRACKS.map(track => {
                const w = saveData.wins[track.id] ?? 0;
                const r = saveData.races[track.id] ?? 0;
                const bt = saveData.bestTimes[track.id];
                return (
                  <div key={track.id} className="bg-white/5 rounded-xl p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-semibold">{track.emoji} {track.name}</span>
                      <span className="text-xs text-gray-400">{track.difficulty === 1 ? 'Easy' : track.difficulty === 2 ? 'Medium' : 'Hard'}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-sm">
                      <div><span className="text-gray-400">Races:</span> <span className="font-semibold">{r}</span></div>
                      <div><span className="text-gray-400">Wins:</span> <span className="font-semibold text-green-400">{w}</span></div>
                      <div><span className="text-gray-400">Best:</span> <span className="font-semibold text-yellow-400">{bt ? formatTime(bt) : '--'}</span></div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  SCREEN: TRACK SELECT
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (gameState === 'track-select') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-850 to-slate-950 text-white p-4 sm:p-8">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <button onClick={() => setGameState('menu')} className="px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors flex items-center gap-2">← Back</button>
            <h1 className="text-2xl sm:text-3xl font-bold">🗺️ Select Track</h1>
            <div className="w-20" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {TRACKS.map((track, i) => {
              const sel = i === selectedTrackIdx;
              const w = saveData.wins[track.id] ?? 0;
              const r = saveData.races[track.id] ?? 0;
              const bt = saveData.bestTimes[track.id];
              return (
                <button key={track.id} onClick={() => setSelectedTrackIdx(i)} className={`text-left rounded-2xl border-2 p-6 transition-all ${sel ? 'border-white bg-white/15 scale-[1.02] shadow-xl' : 'border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/20'}`}>
                  <div className="flex items-center gap-4 mb-3">
                    <span className="text-5xl">{track.emoji}</span>
                    <div>
                      <h3 className="text-xl font-bold">{track.name}</h3>
                      <p className="text-gray-400 text-sm">{track.description}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-sm flex-wrap">
                    <span className={`px-2 py-1 rounded-full text-xs font-semibold ${track.difficulty === 1 ? 'bg-green-500/20 text-green-400' : track.difficulty === 2 ? 'bg-yellow-500/20 text-yellow-400' : 'bg-red-500/20 text-red-400'}`}>
                      {'⭐'.repeat(track.difficulty)} {track.difficulty === 1 ? 'Easy' : track.difficulty === 2 ? 'Medium' : 'Hard'}
                    </span>
                    <span className="text-gray-400">🪙 +{track.coinReward}</span>
                    {r > 0 && <span className="text-gray-400">{w}W/{r}R {bt && `| Best: ${formatTime(bt)}`}</span>}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex justify-center pt-4">
            <button onClick={startRace} className="px-10 py-4 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold text-lg rounded-xl shadow-lg shadow-green-500/30 hover:shadow-green-500/50 hover:scale-105 active:scale-95 transition-all">
              🏁 Start Race on {selectedTrack.name}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  SCREEN: RACE (First-person)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (gameState === 'countdown' || gameState === 'racing') {
    const player = raceState?.racers.find(r => r.isPlayer);
    const positions = racePositions;
    const pIdx = positions.findIndex(r => r.isPlayer);
    const pPos = pIdx >= 0 ? pIdx + 1 : 1;
    const pItem = player?.item ? ITEMS.find(i => i.id === player.item) : null;
    const lap = Math.min(player?.lap ?? 0, LAP_COUNT);
    const speedPct = player ? Math.min((player.position.speed / player.stats.speed) * 100, 100) : 0;
    const isMobile = 'ontouchstart' in window;

    return (
      <div className="fixed inset-0 bg-black overflow-hidden select-none" style={{ touchAction: 'none' }}>
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" width={800} height={600} />

        {/* HUD overlay */}
        <div className="absolute inset-0 pointer-events-none">

          {/* Top bar */}
          <div className="flex justify-between items-start p-3" style={{ pointerEvents: 'auto' }}>
            <div className="bg-black/60 backdrop-blur-sm rounded-xl px-3 py-2 border border-white/10">
              <div className="text-2xl font-black">
                <span className={pPos === 1 ? 'text-yellow-400' : 'text-white'}>P{pPos}</span>
              </div>
              <div className="text-xs text-gray-400">/ {positions.length}</div>
            </div>
            <div className="bg-black/60 backdrop-blur-sm rounded-xl px-3 py-2 border border-white/10 text-center">
              <div className="text-xl font-bold text-white">{lap}/{LAP_COUNT}</div>
              <div className="text-xs text-gray-400">LAP</div>
            </div>
            <div className="bg-black/60 backdrop-blur-sm rounded-xl px-3 py-2 border border-white/10 text-right">
              <div className="text-lg font-bold text-white font-mono">{raceState ? formatTime(raceState.elapsedTime) : '0:00.00'}</div>
              <div className="text-xs text-gray-400">TIME</div>
            </div>
          </div>

          {/* Speed bar */}
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
            <div className="bg-black/60 backdrop-blur-sm rounded-lg px-3 py-1 border border-white/10 flex items-center gap-2">
              <span className="text-xs text-gray-400">SPEED</span>
              <div className="w-20 h-2 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all duration-150" style={{ width: `${speedPct}%`, background: speedPct > 80 ? 'linear-gradient(90deg, #4CAF50, #FF5722)' : '#4CAF50' }} />
              </div>
            </div>
          </div>

          {/* Item slot */}
          {pItem && !player?.finished && (
            <div className="absolute bottom-24 left-1/2 -translate-x-1/2 pointer-events-auto">
              <button onClick={() => setBtn('useItem', true)} className="bg-black/70 backdrop-blur-sm rounded-2xl px-5 py-3 border-2 border-yellow-400/50 flex flex-col items-center gap-1 hover:border-yellow-400 transition-colors active:scale-95">
                <span className="text-2xl">{pItem.emoji}</span>
                <span className="text-xs text-white font-semibold">{pItem.name}</span>
                {!isMobile && <span className="text-xs text-gray-400">[SPACE]</span>}
              </button>
            </div>
          )}

          {/* Mobile touch controls */}
          {isMobile && (
            <div className="absolute bottom-0 left-0 right-0 pointer-events-auto" style={{ touchAction: 'none' }}>
              <div className="flex justify-between items-end px-4 pb-4">
                {/* Pedals */}
                <div className="flex gap-2">
                  <button onTouchStart={(e) => { e.preventDefault(); setBtn('down', true); }} onTouchEnd={() => setBtn('down', false)} onTouchCancel={() => setBtn('down', false)} className="w-16 h-16 bg-red-600/80 rounded-xl flex items-center justify-center active:bg-red-600 border-2 border-red-400/50 backdrop-blur-sm">
                    <span className="text-white text-xs font-bold">BRAKE</span>
                  </button>
                  <button onTouchStart={(e) => { e.preventDefault(); setBtn('up', true); }} onTouchEnd={() => setBtn('up', false)} onTouchCancel={() => setBtn('up', false)} className="w-16 h-20 bg-green-600/80 rounded-xl flex items-center justify-center active:bg-green-600 border-2 border-green-400/50 backdrop-blur-sm">
                    <span className="text-white text-xs font-bold">GAS</span>
                  </button>
                </div>

                {/* Item button */}
                {pItem && (
                  <button onTouchStart={(e) => { e.preventDefault(); setBtn('useItem', true); }} onTouchEnd={() => setBtn('useItem', false)} className="w-16 h-16 bg-yellow-500/60 border-2 border-yellow-400 rounded-full flex items-center justify-center active:bg-yellow-500/80 backdrop-blur-sm">
                    <span className="text-2xl">{pItem.emoji}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Tilt indicator */}
          {tiltOk && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/40 backdrop-blur-sm rounded-lg px-3 py-1 border border-white/10 pointer-events-none">
              <span className="text-xs text-gray-400">📐 Tilt: {Math.round(tiltAngle)}°</span>
            </div>
          )}

          {/* Countdown */}
          {countdownNum > 0 && gameState === 'countdown' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="text-9xl font-black text-white animate-ping" style={{ animationDuration: '1s', animationIterationCount: 1 }}>
                {countdownNum}!
              </div>
            </div>
          )}
          {countdownNum === 0 && gameState === 'countdown' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="text-7xl font-black text-green-400 animate-bounce">GO!</div>
            </div>
          )}

          {/* Positions */}
          <div className="absolute top-16 right-2 bg-black/60 backdrop-blur-sm rounded-xl p-2 border border-white/10">
            <div className="text-xs font-semibold text-gray-400 mb-1">POS</div>
            {positions.map((r, i) => (
              <div key={r.id} className={`flex items-center gap-2 py-px ${r.isPlayer ? 'text-yellow-400 font-bold' : 'text-gray-400'}`}>
                <span className="w-5 text-right text-xs font-mono">{i + 1}</span>
                <span className="text-xs">{r.emoji}</span>
                <span className="truncate max-w-16 text-xs">{r.name}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  SCREEN: RESULTS
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (gameState === 'results' && results.length > 0) {
    const pResult = results.find(r => r.racer.isPlayer)!;
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-purple-950 to-slate-950 text-white flex flex-col items-center justify-center p-4 sm:p-8">
        <div className="max-w-lg w-full space-y-6">
          <div className="text-center space-y-2">
            <div className="text-7xl">{pResult.position === 1 ? '🏆' : pResult.position === 2 ? '🥈' : pResult.position === 3 ? '🥉' : '🏁'}</div>
            <h1 className="text-4xl sm:text-5xl font-black bg-gradient-to-r from-yellow-400 via-orange-500 to-red-500 bg-clip-text text-transparent">
              {pResult.position === 1 ? 'YOU WIN!' : `P${pResult.position} FINISH`}
            </h1>
            <p className="text-gray-400">{selectedTrack.emoji} {selectedTrack.name} — {selectedCar.emoji} {selectedCar.name}</p>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden">
            {results.map((result, i) => (
              <div key={result.racer.id} className={`flex items-center gap-3 px-4 py-3 ${result.racer.isPlayer ? 'bg-yellow-400/10 border-t border-b border-yellow-400/30' : i > 0 ? 'border-t border-white/5' : ''}`}>
                <span className="w-8 text-center font-bold text-lg">P{result.position}</span>
                <span className="text-2xl">{result.racer.emoji}</span>
                <span className={`flex-1 font-semibold ${result.racer.isPlayer ? 'text-yellow-400' : ''}`}>{result.racer.name}{result.racer.isPlayer && ' (You)'}</span>
                <span className="text-sm text-gray-400 font-mono">{result.racer.finishTime ? formatTime(result.racer.finishTime! - (raceState?.startTime ?? 0)) : '--:--'}</span>
              </div>
            ))}
          </div>

          <div className="text-center">
            <div className="inline-flex items-center gap-2 bg-yellow-400/10 px-6 py-3 rounded-full border border-yellow-400/30">
              <span className="text-2xl">🪙</span>
              <span className="font-bold text-yellow-400 text-lg">+{pResult.position === 1 ? selectedTrack.coinReward * 2 : selectedTrack.coinReward}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-4">
            <button onClick={startRace} className="px-8 py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold rounded-xl shadow-lg shadow-green-500/30 hover:shadow-green-500/50 hover:scale-105 active:scale-95 transition-all">🔄 Race Again</button>
            <button onClick={() => { setGameState('menu'); raceRef.current = null; setRaceState(null); segmentsRef.current = []; }} className="px-8 py-3 bg-gradient-to-r from-purple-500 to-indigo-600 text-white font-bold rounded-xl shadow-lg shadow-purple-500/30 hover:shadow-purple-500/50 hover:scale-105 active:scale-95 transition-all">🏠 Menu</button>
            <button onClick={() => { setGameState('track-select'); raceRef.current = null; setRaceState(null); segmentsRef.current = []; }} className="px-8 py-3 bg-gradient-to-r from-blue-500 to-cyan-600 text-white font-bold rounded-xl shadow-lg shadow-blue-500/30 hover:shadow-blue-500/50 hover:scale-105 active:scale-95 transition-all">🗺️ New Track</button>
          </div>
        </div>
      </div>
    );
  }

  // Fallback
  return (
    <div className="min-h-screen bg-gray-900 flex items-center justify-center text-white">
      <button onClick={() => setGameState('menu')} className="px-6 py-3 bg-purple-600 rounded-xl font-semibold hover:bg-purple-700 transition-colors">Back to Menu</button>
    </div>
  );
};

export default Index;
