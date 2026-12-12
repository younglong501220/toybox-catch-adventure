/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Volume2, VolumeX, Pause, Play, RotateCcw, Trophy, Sparkles, Heart, HelpCircle, ArrowLeft, ArrowRight } from 'lucide-react';
import { sounds } from './utils/audio';

interface Cloud {
  x: number;
  y: number;
  scale: number;
  speed: number;
}

interface Item {
  x: number;
  y: number;
  radius: number;
  type: 'coin' | 'duck' | 'rocket' | 'bomb' | 'heart';
  points: number;
  isHazard: boolean;
  speed: number;
  rotation: number;
  rotSpeed: number;
}

interface FloatingText {
  id: number;
  text: string;
  x: number;
  y: number;
  color: string;
  opacity: number;
  life: number;
  scale: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  radius: number;
  life: number;
  maxLife: number;
}

interface GameStats {
  coinsCaught: number;
  ducksRescued: number;
  rocketsCaught: number;
  maxCombo: number;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  
  // Game states
  const [gameState, setGameState] = useState<'START' | 'PLAYING' | 'PAUSED' | 'GAMEOVER'>('START');
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [combo, setCombo] = useState(0);
  const [highScore, setHighScore] = useState<number>(() => {
    const saved = (localStorage.getItem('toybasket_best_score') ?? localStorage.getItem('toystory_best_score'));
    return saved ? parseInt(saved, 10) : 0;
  });
  const [isMuted, setIsMuted] = useState(false);
  const [showHowTo, setShowHowTo] = useState(false);
  const [stats, setStats] = useState<GameStats>({
    coinsCaught: 0,
    ducksRescued: 0,
    rocketsCaught: 0,
    maxCombo: 0,
  });

  // Mutable refs for high-frequency game loop
  const gameLoopRef = useRef<number | null>(null);
  const scoreRef = useRef(0);
  const livesRef = useRef(3);
  const comboRef = useRef(0);
  const maxComboRef = useRef(0);
  const isPlayingRef = useRef(false);
  const isPausedRef = useRef(false);
  const statsRef = useRef<GameStats>({
    coinsCaught: 0,
    ducksRescued: 0,
    rocketsCaught: 0,
    maxCombo: 0,
  });

  // Player state
  const hatRef = useRef({
    x: 240,
    y: 685,
    width: 110,
    height: 52,
    speed: 9,
    targetX: 240,
    tilt: 0, // dynamic tilt angle in radians
  });

  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const itemsRef = useRef<Item[]>([]);
  const floatingTextsRef = useRef<FloatingText[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const spawnTimerRef = useRef(0);
  const baseDropSpeedRef = useRef(3.5);
  const shakeTimerRef = useRef(0);
  const cloudsRef = useRef<Cloud[]>([
    { x: 45, y: 70, scale: 1.15, speed: 0.15 },
    { x: 290, y: 120, scale: 0.9, speed: 0.2 },
    { x: 110, y: 250, scale: 1.25, speed: 0.12 },
    { x: 350, y: 340, scale: 1.0, speed: 0.18 },
    { x: 50, y: 470, scale: 1.1, speed: 0.14 },
    { x: 310, y: 560, scale: 0.95, speed: 0.22 },
  ]);

  // Audio mute toggle
  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    sounds.setEnabled(!nextMuted);
  };

  // Particles generator
  const addParticles = (x: number, y: number, color: string, count = 8, speedScale = 1) => {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (Math.random() * 3.5 + 1.5) * speedScale;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color,
        radius: Math.random() * 3.5 + 2,
        life: 25 + Math.random() * 15,
        maxLife: 40,
      });
    }
  };

  // Floating text generator
  const addFloatingText = (text: string, x: number, y: number, color: string, scale = 1) => {
    floatingTextsRef.current.push({
      id: Date.now() + Math.random(),
      text,
      x,
      y,
      color,
      opacity: 1,
      life: 45,
      scale,
    });
  };

  // Spawn falling item
  const spawnItem = () => {
    const rand = Math.random() * 100;
    let type: 'coin' | 'duck' | 'rocket' | 'bomb' | 'heart' = 'coin';
    let radius = 18;
    let points = 10;
    let isHazard = false;

    // Rare heart chance if injured
    if (livesRef.current < 3 && Math.random() < 0.05) {
      type = 'heart';
      radius = 16;
      points = 0;
    } else if (rand < 58) {
      // 58% Coins
      type = 'coin';
      radius = 18;
      points = 10;
    } else if (rand < 72) {
      // 14% Alien
      type = 'duck';
      radius = 23;
      points = 50;
    } else if (rand < 84) {
      // 12% toy rocket
      type = 'rocket';
      radius = 23;
      points = 50;
    } else {
      // 16% rascal bomb
      type = 'bomb';
      radius = 20;
      points = 0;
      isHazard = true;
    }

    itemsRef.current.push({
      x: Math.random() * (480 - 90) + 45,
      y: -35,
      radius,
      type,
      points,
      isHazard,
      speed: baseDropSpeedRef.current + Math.random() * 1.6,
      rotation: Math.random() * Math.PI,
      rotSpeed: (Math.random() - 0.5) * 0.06,
    });
  };

  // Drawing helpers
  // Paper star garland decoration (replaces wallpaper clouds)
  const drawCloud = (ctx: CanvasRenderingContext2D, x: number, y: number, scale = 1) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-10, -30);
    ctx.lineTo(24, -12);
    ctx.stroke();
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const ang = -Math.PI / 2 + (k * Math.PI) / 5;
      const r = k % 2 === 0 ? 14 : 6;
      const px = 24 + Math.cos(ang) * r;
      const py = Math.sin(ang) * r;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  // Player: a woven toy basket (original)
  const drawBasket = (ctx: CanvasRenderingContext2D, x: number, y: number, tilt: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.beginPath();
    ctx.ellipse(0, 26, 50, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Basket body (trapezoid)
    ctx.fillStyle = '#d4a15a';
    ctx.strokeStyle = '#7a4a1e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-50, -6);
    ctx.lineTo(50, -6);
    ctx.lineTo(40, 24);
    ctx.lineTo(-40, 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Weave pattern
    ctx.strokeStyle = 'rgba(122, 74, 30, 0.6)';
    ctx.lineWidth = 2;
    for (let wy = 2; wy < 24; wy += 7) {
      ctx.beginPath();
      ctx.moveTo(-48 + wy * 0.35, wy);
      ctx.lineTo(48 - wy * 0.35, wy);
      ctx.stroke();
    }
    for (let wx = -40; wx <= 40; wx += 10) {
      ctx.beginPath();
      ctx.moveTo(wx * 1.2, -6);
      ctx.lineTo(wx, 24);
      ctx.stroke();
    }

    // Rim + ribbon bow
    ctx.fillStyle = '#a86b2c';
    ctx.beginPath();
    ctx.roundRect(-54, -12, 108, 8, 4);
    ctx.fill();
    ctx.fillStyle = '#e74c8c';
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(-12, -16);
    ctx.lineTo(-12, 0);
    ctx.closePath();
    ctx.moveTo(0, -8);
    ctx.lineTo(12, -16);
    ctx.lineTo(12, 0);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -8, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  const drawCoin = (ctx: CanvasRenderingContext2D, item: Item) => {
    ctx.save();
    ctx.translate(item.x, item.y);
    const squish = Math.cos(item.rotation * 3.5);

    ctx.scale(squish, 1);
    ctx.beginPath();
    ctx.arc(0, 0, item.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#f39c12';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#b7791f';
    ctx.stroke();

    // Inner gold rim
    ctx.beginPath();
    ctx.arc(0, 0, item.radius * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = '#f1c40f';
    ctx.fill();

    // Star icon inside
    ctx.fillStyle = '#b7791f';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', 0, 1);

    ctx.restore();
  };

  // Rescue item: a lost rubber duckie (original)
  const drawDuck = (ctx: CanvasRenderingContext2D, item: Item) => {
    ctx.save();
    ctx.translate(item.x, item.y);
    ctx.rotate(Math.sin(item.rotation * 2) * 0.15);
    // Body
    ctx.fillStyle = '#ffd43b';
    ctx.strokeStyle = '#c99700';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(2, 6, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Head
    ctx.beginPath();
    ctx.arc(-8, -8, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Beak
    ctx.fillStyle = '#ff8c42';
    ctx.beginPath();
    ctx.ellipse(-19, -6, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // Eye
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(-10, -11, 2, 0, Math.PI * 2);
    ctx.fill();
    // Wing
    ctx.strokeStyle = '#c99700';
    ctx.beginPath();
    ctx.arc(6, 4, 7, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.restore();
  };

  // Power-up: a tin toy rocket (original)
  const drawRocket = (ctx: CanvasRenderingContext2D, item: Item) => {
    ctx.save();
    ctx.translate(item.x, item.y);
    ctx.rotate(Math.sin(item.rotation) * 0.2);
    // Flame
    ctx.fillStyle = '#ff9f43';
    ctx.beginPath();
    ctx.moveTo(-6, 18);
    ctx.lineTo(0, 30 + Math.random() * 4);
    ctx.lineTo(6, 18);
    ctx.closePath();
    ctx.fill();
    // Fins
    ctx.fillStyle = '#e74c3c';
    ctx.beginPath();
    ctx.moveTo(-8, 8);
    ctx.lineTo(-16, 20);
    ctx.lineTo(-8, 18);
    ctx.closePath();
    ctx.moveTo(8, 8);
    ctx.lineTo(16, 20);
    ctx.lineTo(8, 18);
    ctx.closePath();
    ctx.fill();
    // Body
    ctx.fillStyle = '#dfe6e9';
    ctx.strokeStyle = '#636e72';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.quadraticCurveTo(12, -10, 9, 18);
    ctx.lineTo(-9, 18);
    ctx.quadraticCurveTo(-12, -10, 0, -24);
    ctx.fill();
    ctx.stroke();
    // Porthole
    ctx.fillStyle = '#74b9ff';
    ctx.beginPath();
    ctx.arc(0, -4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Stripe
    ctx.fillStyle = '#e74c3c';
    ctx.fillRect(-9, 8, 18, 4);
    ctx.restore();
  };

  const drawBomb = (ctx: CanvasRenderingContext2D, item: Item) => {
    ctx.save();
    ctx.translate(item.x, item.y);
    ctx.rotate(item.rotation * 0.5);

    // Curved rope fuse
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.quadraticCurveTo(8, -22, 14, -19);
    ctx.strokeStyle = '#d35400';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Animated burning sparks at fuse tip
    const sparkRadius = 4 + Math.random() * 2;
    ctx.beginPath();
    ctx.arc(15, -20, sparkRadius, 0, Math.PI * 2);
    ctx.fillStyle = Math.random() > 0.5 ? '#f39c12' : '#e74c3c';
    ctx.fill();

    // Bomb heavy iron sphere
    ctx.beginPath();
    ctx.arc(0, 2, item.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#2c3e50';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#17202a';
    ctx.stroke();

    // Glossy light highlight
    ctx.beginPath();
    ctx.arc(-6, -4, 5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.fill();

    // Grumpy face decal
    ctx.fillStyle = '#ff7675';
    ctx.fillRect(-7, 0, 4, 3);
    ctx.fillRect(3, 0, 4, 3);
    ctx.strokeStyle = '#ff7675';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 11, 4, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    ctx.restore();
  };

  const drawHeartItem = (ctx: CanvasRenderingContext2D, item: Item) => {
    ctx.save();
    ctx.translate(item.x, item.y);
    const pulse = 1 + Math.sin(item.rotation * 5) * 0.15;
    ctx.scale(pulse, pulse);

    // Heart shape
    ctx.fillStyle = '#e74c3c';
    ctx.beginPath();
    ctx.moveTo(0, 5);
    ctx.bezierCurveTo(-12, -8, -16, -18, 0, -22);
    ctx.bezierCurveTo(16, -18, 12, -8, 0, 5);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Star sparkle in heart
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-3, -12, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  // Main game physics update
  const updateGame = () => {
    // Left / Right keyboard movement
    if (keysRef.current.left) {
      hatRef.current.x -= hatRef.current.speed;
      hatRef.current.targetX = hatRef.current.x;
      hatRef.current.tilt = Math.max(-0.25, hatRef.current.tilt - 0.05);
    } else if (keysRef.current.right) {
      hatRef.current.x += hatRef.current.speed;
      hatRef.current.targetX = hatRef.current.x;
      hatRef.current.tilt = Math.min(0.25, hatRef.current.tilt + 0.05);
    } else {
      // Natural return to level
      hatRef.current.tilt *= 0.8;
    }

    // Smooth lerp to mouse / touch targetX
    const deltaX = hatRef.current.targetX - hatRef.current.x;
    hatRef.current.x += deltaX * 0.28;
    if (Math.abs(deltaX) > 2) {
      hatRef.current.tilt = Math.max(-0.25, Math.min(0.25, deltaX * 0.015));
    }

    // Boundary check
    const halfW = hatRef.current.width / 2;
    if (hatRef.current.x < halfW) hatRef.current.x = halfW;
    if (hatRef.current.x > 480 - halfW) hatRef.current.x = 480 - halfW;

    // Drifting background clouds
    cloudsRef.current.forEach(cloud => {
      cloud.x += cloud.speed;
      if (cloud.x > 480 + 60) {
        cloud.x = -80;
      }
    });

    // Spawn falling items
    spawnTimerRef.current++;
    // Interval scales down with score (starts around 55 frames, floors at 24 frames)
    const currentInterval = Math.max(24, Math.floor(55 - (scoreRef.current / 80) * 3));
    if (spawnTimerRef.current >= currentInterval) {
      spawnItem();
      spawnTimerRef.current = 0;
    }

    // Update items & collision detection
    for (let i = itemsRef.current.length - 1; i >= 0; i--) {
      const item = itemsRef.current[i];
      item.y += item.speed;
      item.rotation += item.rotSpeed;

      // Hat bounding area
      const hitX = Math.abs(item.x - hatRef.current.x) < (hatRef.current.width / 2 + item.radius * 0.5);
      const hitY = item.y + item.radius >= hatRef.current.y - 18 && item.y - item.radius <= hatRef.current.y + 16;

      if (hitX && hitY) {
        if (item.isHazard) {
          // Hit a rascal bomb
          sounds.playBomb();
          shakeTimerRef.current = 18;
          livesRef.current -= 1;
          setLives(livesRef.current);
          comboRef.current = 0;
          setCombo(0);

          addParticles(item.x, item.y, '#e74c3c', 16, 1.4);
          addParticles(item.x, item.y, '#f39c12', 12, 1.2);
          addFloatingText('OUCH! -1❤️', hatRef.current.x, hatRef.current.y - 35, '#c0392b', 1.2);

          if (livesRef.current <= 0) {
            handleGameOver();
            return;
          }
        } else if (item.type === 'heart') {
          // Rare Heart Recovery
          sounds.playHeal();
          livesRef.current = Math.min(3, livesRef.current + 1);
          setLives(livesRef.current);
          addParticles(item.x, item.y, '#e74c3c', 14);
          addFloatingText('+1 ❤️ RESTORED!', item.x, item.y - 20, '#e74c3c', 1.2);
        } else {
          // Collected Treasure
          comboRef.current += 1;
          setCombo(comboRef.current);
          if (comboRef.current > maxComboRef.current) {
            maxComboRef.current = comboRef.current;
            statsRef.current.maxCombo = comboRef.current;
          }

          // Combo Multiplier: 1-2: 1x, 3-5: 2x, 6-9: 3x, 10+: 5x
          let multiplier = 1;
          if (comboRef.current >= 10) multiplier = 5;
          else if (comboRef.current >= 6) multiplier = 3;
          else if (comboRef.current >= 3) multiplier = 2;

          const earnedPoints = item.points * multiplier;
          scoreRef.current += earnedPoints;
          setScore(scoreRef.current);

          // Track stats & play corresponding sound
          if (item.type === 'coin') {
            sounds.playCoin();
            statsRef.current.coinsCaught += 1;
            addParticles(item.x, item.y, '#f1c40f', 9);
          } else if (item.type === 'duck') {
            sounds.playAlien();
            statsRef.current.ducksRescued += 1;
            addParticles(item.x, item.y, '#2ecc71', 14);
          } else if (item.type === 'rocket') {
            sounds.playRocket();
            statsRef.current.rocketsCaught += 1;
            addParticles(item.x, item.y, '#9b59b6', 14);
          }

          // Special combo milestone celebration
          if (comboRef.current === 5 || comboRef.current === 10 || (comboRef.current > 10 && comboRef.current % 5 === 0)) {
            sounds.playCombo();
            addFloatingText(`YEE-HAW! x${multiplier}`, hatRef.current.x, hatRef.current.y - 55, '#f39c12', 1.3);
          }

          const label = multiplier > 1 ? `+${earnedPoints} (x${multiplier})` : `+${earnedPoints}`;
          const labelColor = item.type === 'coin' ? '#d35400' : item.type === 'duck' ? '#27ae60' : '#8e44ad';
          addFloatingText(label, item.x, item.y - 15, labelColor, multiplier > 1 ? 1.15 : 1);

          // Gradual drop speed scaling
          baseDropSpeedRef.current = 3.5 + Math.min(scoreRef.current / 300, 4.5);
        }

        itemsRef.current.splice(i, 1);
        continue;
      }

      // Fallen past screen bottom
      if (item.y > 750 + 40) {
        if (!item.isHazard && item.type !== 'heart') {
          // Missed a treasure item breaks combo
          if (comboRef.current > 0) {
            comboRef.current = 0;
            setCombo(0);
          }
        }
        itemsRef.current.splice(i, 1);
      }
    }

    // Update floating texts
    for (let i = floatingTextsRef.current.length - 1; i >= 0; i--) {
      const ft = floatingTextsRef.current[i];
      ft.y -= 1.6;
      ft.opacity -= 1 / ft.life;
      if (ft.opacity <= 0) {
        floatingTextsRef.current.splice(i, 1);
      }
    }

    // Update particles
    for (let i = particlesRef.current.length - 1; i >= 0; i--) {
      const p = particlesRef.current[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08; // gravity
      p.life -= 1;
      if (p.life <= 0) {
        particlesRef.current.splice(i, 1);
      }
    }
  };

  // Main Canvas Render
  const renderGame = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();

    // Screen Shake effect on bomb hit
    if (shakeTimerRef.current > 0) {
      const dx = (Math.random() - 0.5) * 14;
      const dy = (Math.random() - 0.5) * 14;
      ctx.translate(dx, dy);
      shakeTimerRef.current--;
    }

    // 1. Cozy attic playroom wall (warm twilight)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, 750);
    skyGrad.addColorStop(0, '#2d3561');
    skyGrad.addColorStop(0.6, '#c05c7e');
    skyGrad.addColorStop(1, '#f3826f');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, 480, 750);

    // 2. Paper star garland
    cloudsRef.current.forEach(c => drawCloud(ctx, c.x, c.y, c.scale));

    // 3. Wooden floor & baseboard at bottom
    ctx.fillStyle = '#b9770e';
    ctx.fillRect(0, 715, 480, 35);
    // Baseboard trim line
    ctx.fillStyle = '#7e5109';
    ctx.fillRect(0, 712, 480, 4);

    // Subtle Wood planks lines
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
    ctx.lineWidth = 1.5;
    for (let x = 60; x < 480; x += 90) {
      ctx.beginPath();
      ctx.moveTo(x, 716);
      ctx.lineTo(x, 750);
      ctx.stroke();
    }

    // 4. Render Falling Items
    itemsRef.current.forEach(item => {
      if (item.type === 'coin') drawCoin(ctx, item);
      else if (item.type === 'duck') drawDuck(ctx, item);
      else if (item.type === 'rocket') drawRocket(ctx, item);
      else if (item.type === 'bomb') drawBomb(ctx, item);
      else if (item.type === 'heart') drawHeartItem(ctx, item);
    });

    // 5. Render the toy basket (player)
    drawBasket(ctx, hatRef.current.x, hatRef.current.y, hatRef.current.tilt);

    // 6. Render Particles
    particlesRef.current.forEach(p => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // 7. Render Floating Feedback Texts
    floatingTextsRef.current.forEach(ft => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ft.opacity);
      ctx.fillStyle = ft.color;
      ctx.font = `900 ${Math.floor(21 * ft.scale)}px "Fredoka", "Noto Sans TC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 8;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    });

    ctx.restore();
  };

  // Main Loop
  const loop = useCallback(() => {
    if (!isPlayingRef.current) return;
    if (!isPausedRef.current) {
      updateGame();
      renderGame();
    }
    gameLoopRef.current = requestAnimationFrame(loop);
  }, []);

  // Start / Restart game
  const startGame = () => {
    scoreRef.current = 0;
    livesRef.current = 3;
    comboRef.current = 0;
    maxComboRef.current = 0;
    baseDropSpeedRef.current = 3.5;
    spawnTimerRef.current = 0;
    itemsRef.current = [];
    floatingTextsRef.current = [];
    particlesRef.current = [];
    statsRef.current = {
      coinsCaught: 0,
      ducksRescued: 0,
      rocketsCaught: 0,
      maxCombo: 0,
    };

    setScore(0);
    setLives(3);
    setCombo(0);
    setStats({ ...statsRef.current });

    hatRef.current.x = 240;
    hatRef.current.targetX = 240;
    hatRef.current.tilt = 0;

    isPlayingRef.current = true;
    isPausedRef.current = false;
    setGameState('PLAYING');

    if (gameLoopRef.current) cancelAnimationFrame(gameLoopRef.current);
    gameLoopRef.current = requestAnimationFrame(loop);
  };

  // Pause / Resume
  const togglePause = () => {
    if (gameState === 'PLAYING') {
      isPausedRef.current = true;
      setGameState('PAUSED');
    } else if (gameState === 'PAUSED') {
      isPausedRef.current = false;
      setGameState('PLAYING');
    }
  };

  // Game Over
  const handleGameOver = () => {
    isPlayingRef.current = false;
    sounds.playGameOver();
    setGameState('GAMEOVER');

    if (scoreRef.current > highScore) {
      setHighScore(scoreRef.current);
      localStorage.setItem('toybasket_best_score', scoreRef.current.toString());
    }

    setStats({ ...statsRef.current });
  };

  // Mouse & Touch coordinate helper
  const updateTargetX = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = 480 / rect.width;
    const canvasX = (clientX - rect.left) * scaleX;
    const halfW = hatRef.current.width / 2;
    hatRef.current.targetX = Math.max(halfW, Math.min(480 - halfW, canvasX));
  };

  // Keyboard controls listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = true;
      }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = true;
      }
      if (e.key === ' ' || e.key === 'Escape') {
        if (isPlayingRef.current) {
          togglePause();
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = false;
      }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [gameState]);

  // Initial canvas render on mount
  useEffect(() => {
    renderGame();
    return () => {
      if (gameLoopRef.current) cancelAnimationFrame(gameLoopRef.current);
    };
  }, []);

  return (
    <div className="relative w-screen h-screen flex flex-col items-center justify-center bg-slate-950 p-2 sm:p-4 overflow-hidden">
      {/* Background playroom ambience */}
      <div 
        className="absolute inset-0 opacity-20 pointer-events-none"
        style={{
          backgroundImage: `radial-gradient(#48dbfb 1.5px, transparent 1.5px), radial-gradient(#48dbfb 1.5px, #0b132b 1.5px)`,
          backgroundSize: '40px 40px',
          backgroundPosition: '0 0, 20px 20px',
        }}
      />

      {/* Main Arcade Frame Container */}
      <div className="relative w-full max-w-[480px] h-[96vh] max-h-[820px] flex flex-col rounded-3xl overflow-hidden shadow-2xl border-4 border-amber-600 bg-sky-400 select-none">
        
        {/* Top Header HUD Bar */}
        <header className="relative z-20 flex items-center justify-between px-3 py-2 bg-amber-500/95 border-b-4 border-amber-700 shadow-md backdrop-blur-sm">
          {/* Score & Combo */}
          <div className="flex items-center gap-2">
            <div className="bg-white/90 border-2 border-amber-700 px-3 py-1 rounded-xl shadow-inner">
              <span className="text-xs text-amber-900 font-bold block leading-none">分數</span>
              <span className="text-xl font-black text-amber-900 tracking-tight tabular-nums">{score}</span>
            </div>

            {combo >= 2 && (
              <div className="flex items-center gap-1 bg-red-500 text-white text-xs font-black px-2 py-1 rounded-xl shadow animate-bounce">
                <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                <span>COMBO x{combo >= 10 ? 5 : combo >= 6 ? 3 : combo >= 3 ? 2 : 1}</span>
              </div>
            )}
          </div>

          {/* Lives and Quick Actions */}
          <div className="flex items-center gap-2">
            {/* Lives Heart Icons */}
            <div className="flex items-center gap-1 bg-white/90 border-2 border-amber-700 px-2.5 py-1.5 rounded-xl shadow-inner">
              {[0, 1, 2].map(idx => (
                <Heart
                  key={idx}
                  className={`w-5 h-5 transition-transform duration-200 ${
                    idx < lives
                      ? 'fill-red-500 text-red-600 scale-100'
                      : 'fill-slate-300 text-slate-400 scale-90'
                  }`}
                />
              ))}
            </div>

            {/* Mute Button */}
            <button
              onClick={toggleMute}
              className="p-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white border-2 border-amber-800 shadow transition-colors"
              title={isMuted ? '開啟音效' : '靜音'}
              aria-label={isMuted ? '開啟音效' : '靜音'}
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-red-200" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {/* Pause / Info Button */}
            {gameState === 'PLAYING' && (
              <button
                onClick={togglePause}
                className="p-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white border-2 border-amber-800 shadow transition-colors"
                title="暫停遊戲 (Space)"
                aria-label="暫停遊戲"
              >
                <Pause className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Central Canvas Zone */}
        <div className="relative flex-1 w-full h-full overflow-hidden bg-sky-400">
          <canvas
            ref={canvasRef}
            width={480}
            height={750}
            className="w-full h-full object-contain cursor-grab active:cursor-grabbing block"
            onMouseMove={e => {
              if (gameState === 'PLAYING') updateTargetX(e.clientX);
            }}
            onTouchStart={e => {
              if (gameState === 'PLAYING' && e.touches[0]) updateTargetX(e.touches[0].clientX);
            }}
            onTouchMove={e => {
              if (gameState === 'PLAYING' && e.touches[0]) updateTargetX(e.touches[0].clientX);
            }}
          />

          {/* Start Menu Overlay */}
          {gameState === 'START' && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
              <div className="w-full max-w-sm bg-amber-50 border-4 border-amber-600 rounded-3xl p-6 text-center shadow-2xl animate-in fade-in zoom-in duration-200">
                {/* Badge icon & title */}
                <div className="inline-flex p-3 rounded-full bg-amber-100 border-2 border-amber-500 mb-2">
                  <span className="text-4xl">🤠</span>
                </div>
                <h1 className="text-2xl font-black text-amber-950 mb-1 tracking-tight">
                  玩具籃
                </h1>
                <h2 className="text-lg font-bold text-amber-800 mb-3">
                  接寶大作戰
                </h2>
                <p className="text-xs text-amber-900/80 mb-4 font-medium leading-relaxed">
                  移動玩具籃接住掉落的寶藏，連續接住可累積連擊加倍！注意躲避淘氣炸彈！
                </p>

                {/* Legend Guide */}
                <div className="grid grid-cols-2 gap-2 mb-5 text-left text-xs font-bold text-slate-800">
                  <div className="flex items-center gap-2 bg-amber-100/80 border border-amber-300 p-2 rounded-xl">
                    <span className="text-base">🪙</span>
                    <div>
                      <div>金幣</div>
                      <div className="text-[10px] text-amber-700 font-semibold">+10 分</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 bg-emerald-100/80 border border-emerald-300 p-2 rounded-xl">
                    <span className="text-base">🦆</span>
                    <div>
                      <div>小黃鴨</div>
                      <div className="text-[10px] text-emerald-700 font-semibold">+50 分</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 bg-purple-100/80 border border-purple-300 p-2 rounded-xl">
                    <span className="text-base">🚀</span>
                    <div>
                      <div>玩具火箭</div>
                      <div className="text-[10px] text-purple-700 font-semibold">+50 分</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 bg-red-100/80 border border-red-300 p-2 rounded-xl">
                    <span className="text-base">💣</span>
                    <div>
                      <div>淘氣炸彈</div>
                      <div className="text-[10px] text-red-700 font-semibold">-1 ❤️ 生命</div>
                    </div>
                  </div>
                </div>

                {/* Best Score Indicator */}
                {highScore > 0 && (
                  <div className="flex items-center justify-center gap-1.5 mb-4 text-xs font-bold text-amber-800">
                    <Trophy className="w-4 h-4 text-amber-600" />
                    <span>歷史最高分：{highScore}</span>
                  </div>
                )}

                {/* Controls Tip */}
                <div className="text-[11px] text-amber-900/70 mb-4 bg-amber-200/50 py-1.5 px-3 rounded-lg">
                  🎮 電腦鍵盤 <kbd className="px-1 py-0.5 bg-white rounded border border-amber-300">←</kbd> <kbd className="px-1 py-0.5 bg-white rounded border border-amber-300">→</kbd> / 滑鼠滑動 / 手機手指拖曳
                </div>

                <button
                  onClick={startGame}
                  className="w-full py-3.5 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-black text-lg tracking-wide shadow-lg shadow-emerald-700/40 border-b-4 border-emerald-800 transition-all"
                >
                  開始冒險 (START)
                </button>
              </div>
            </div>
          )}

          {/* Pause Menu Overlay */}
          {gameState === 'PAUSED' && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
              <div className="w-full max-w-xs bg-amber-50 border-4 border-amber-600 rounded-3xl p-6 text-center shadow-2xl">
                <h2 className="text-2xl font-black text-amber-950 mb-2">遊戲暫停</h2>
                <p className="text-xs text-amber-900/80 mb-5 font-medium">休息一下，玩具籃隨時準備繼續接寶！</p>
                
                <div className="flex flex-col gap-2.5">
                  <button
                    onClick={togglePause}
                    className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 shadow border-b-2 border-emerald-800"
                  >
                    <Play className="w-4 h-4" /> 繼續遊戲
                  </button>
                  <button
                    onClick={startGame}
                    className="w-full py-2.5 px-4 rounded-xl bg-amber-200 hover:bg-amber-300 text-amber-950 font-bold flex items-center justify-center gap-2 shadow border border-amber-400"
                  >
                    <RotateCcw className="w-4 h-4" /> 重新開始
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Game Over Overlay */}
          {gameState === 'GAMEOVER' && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
              <div className="w-full max-w-sm bg-amber-50 border-4 border-red-600 rounded-3xl p-6 text-center shadow-2xl animate-in zoom-in-95 duration-200">
                <span className="text-4xl block mb-1">🤠💥</span>
                <h2 className="text-2xl font-black text-red-600 mb-1 tracking-tight">GAME OVER</h2>
                <p className="text-xs text-amber-900/80 mb-4 font-bold">帽子被打翻了！本次冒險結算：</p>

                {/* Score Big Display */}
                <div className="bg-amber-100/90 border-2 border-amber-400 rounded-2xl p-3 mb-4">
                  <div className="text-xs text-amber-800 font-bold">最終得分</div>
                  <div className="text-3xl font-black text-amber-950 tabular-nums">{score}</div>

                  {score >= highScore && score > 0 && (
                    <div className="text-xs text-emerald-700 font-black mt-1 flex items-center justify-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" /> 恭喜創下歷史新高紀錄！
                    </div>
                  )}
                </div>

                {/* Detailed Stats */}
                <div className="grid grid-cols-2 gap-2 text-xs mb-5 font-bold">
                  <div className="bg-white/80 p-2 rounded-xl border border-amber-200 flex justify-between items-center">
                    <span className="text-amber-900">🪙 金幣接取</span>
                    <span className="text-amber-700 tabular-nums">{stats.coinsCaught}</span>
                  </div>
                  <div className="bg-white/80 p-2 rounded-xl border border-amber-200 flex justify-between items-center">
                    <span className="text-emerald-900">🦆 小黃鴨救援</span>
                    <span className="text-emerald-700 tabular-nums">{stats.ducksRescued}</span>
                  </div>
                  <div className="bg-white/80 p-2 rounded-xl border border-amber-200 flex justify-between items-center">
                    <span className="text-purple-900">🚀 玩具火箭</span>
                    <span className="text-purple-700 tabular-nums">{stats.rocketsCaught}</span>
                  </div>
                  <div className="bg-white/80 p-2 rounded-xl border border-amber-200 flex justify-between items-center">
                    <span className="text-red-900">🔥 最高連擊</span>
                    <span className="text-red-600 tabular-nums">{stats.maxCombo} 次</span>
                  </div>
                </div>

                <button
                  onClick={startGame}
                  className="w-full py-3.5 px-6 rounded-2xl bg-amber-600 hover:bg-amber-500 active:scale-95 text-white font-black text-lg tracking-wide shadow-lg shadow-amber-700/40 border-b-4 border-amber-800 transition-all flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-5 h-5" /> 再玩一次 (RETRY)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Mobile On-Screen Direction Buttons for comfortable thumb tapping */}
        <footer className="relative z-20 flex items-center justify-between px-4 py-2.5 bg-amber-600 border-t-2 border-amber-700 text-amber-100 text-xs">
          {/* Left Arrow Button */}
          <button
            onPointerDown={() => {
              keysRef.current.left = true;
            }}
            onPointerUp={() => {
              keysRef.current.left = false;
            }}
            onPointerLeave={() => {
              keysRef.current.left = false;
            }}
            className="flex items-center gap-1.5 px-4 py-2 bg-amber-700 hover:bg-amber-800 active:bg-amber-900 active:scale-95 rounded-xl border border-amber-500 font-bold select-none touch-none shadow"
            aria-label="向左移動"
          >
            <ArrowLeft className="w-4 h-4" /> 向左
          </button>

          {/* Quick instructions / highscore badge */}
          <div className="text-center font-bold text-[11px] text-amber-200">
            最高分: <span className="text-white font-black">{highScore}</span>
          </div>

          {/* Right Arrow Button */}
          <button
            onPointerDown={() => {
              keysRef.current.right = true;
            }}
            onPointerUp={() => {
              keysRef.current.right = false;
            }}
            onPointerLeave={() => {
              keysRef.current.right = false;
            }}
            className="flex items-center gap-1.5 px-4 py-2 bg-amber-700 hover:bg-amber-800 active:bg-amber-900 active:scale-95 rounded-xl border border-amber-500 font-bold select-none touch-none shadow"
            aria-label="向右移動"
          >
            向右 <ArrowRight className="w-4 h-4" />
          </button>
        </footer>
      </div>
    </div>
  );
}
