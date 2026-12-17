// 화면 전체를 덮는 Canvas 파티클(폭죽·불꽃·별). 패키지 없이 직접 그린다.

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shape: "rect" | "circle" | "star";
  rot: number;
  vr: number;
  gravity: number;
}

const MAX_PARTICLES = 900;
const particles: Particle[] = [];
let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let running = false;
let last = 0;

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function initParticles(el: HTMLCanvasElement) {
  canvas = el;
  ctx = el.getContext("2d");
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = window.innerWidth * dpr;
    el.height = window.innerHeight * dpr;
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);
}

const PALETTE = ["#ff3d7f", "#ffd23f", "#3dffb5", "#3dc2ff", "#b26bff", "#ff8a3d", "#ffffff"];

function add(p: Particle) {
  if (particles.length >= MAX_PARTICLES) particles.shift();
  particles.push(p);
  if (!running) {
    running = true;
    last = performance.now();
    requestAnimationFrame(tick);
  }
}

export interface BurstOptions {
  count?: number;
  colors?: string[];
  speed?: number;
  spread?: number; // 라디안, 기본은 전 방향
  angle?: number; // 중심 방향
  gravity?: number;
  shapes?: Particle["shape"][];
  size?: number;
  life?: number;
}

/** 한 점에서 터지는 폭죽 */
export function burst(x: number, y: number, o: BurstOptions = {}) {
  const count = Math.round((o.count ?? 120) * (reducedMotion() ? 0.3 : 1));
  const colors = o.colors ?? PALETTE;
  const shapes = o.shapes ?? ["rect", "circle", "star"];
  for (let i = 0; i < count; i++) {
    const spread = o.spread ?? Math.PI * 2;
    const a = (o.angle ?? 0) + (Math.random() - 0.5) * spread;
    const sp = (o.speed ?? 9) * (0.35 + Math.random() * 0.9);
    const life = (o.life ?? 1.6) * (0.6 + Math.random() * 0.6);
    add({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life,
      maxLife: life,
      size: (o.size ?? 9) * (0.5 + Math.random()),
      color: colors[(Math.random() * colors.length) | 0],
      shape: shapes[(Math.random() * shapes.length) | 0],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.4,
      gravity: o.gravity ?? 0.22,
    });
  }
}

/** 화면 양쪽 아래에서 쏘아 올리는 큰 축하 폭죽 */
export function celebrate(power = 1) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const n = Math.round(160 * power);
  burst(0, h, { count: n, angle: -Math.PI / 3, spread: 0.9, speed: 22, gravity: 0.35, life: 2.4 });
  burst(w, h, { count: n, angle: (-2 * Math.PI) / 3, spread: 0.9, speed: 22, gravity: 0.35, life: 2.4 });
}

/** 위에서 쏟아지는 꽃가루 (시상대용) */
export function confettiRain(seconds = 4) {
  const w = window.innerWidth;
  const end = performance.now() + seconds * 1000;
  const drop = () => {
    for (let i = 0; i < (reducedMotion() ? 2 : 8); i++) {
      const life = 4 + Math.random() * 2;
      add({
        x: Math.random() * w,
        y: -20,
        vx: (Math.random() - 0.5) * 2,
        vy: 2 + Math.random() * 3,
        life,
        maxLife: life,
        size: 8 + Math.random() * 8,
        color: PALETTE[(Math.random() * PALETTE.length) | 0],
        shape: Math.random() < 0.7 ? "rect" : "star",
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        gravity: 0.03,
      });
    }
    if (performance.now() < end) requestAnimationFrame(drop);
  };
  drop();
}

function drawStar(c: CanvasRenderingContext2D, r: number) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  c.closePath();
  c.fill();
}

function tick(now: number) {
  if (!ctx || !canvas) return;
  const dt = Math.min((now - last) / 16.67, 3);
  last = now;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt / 60;
    if (p.life <= 0 || p.y > window.innerHeight + 60) {
      particles.splice(i, 1);
      continue;
    }
    p.vy += p.gravity * dt;
    p.vx *= 0.99;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (p.life / p.maxLife) * 2);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.shape === "rect") ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    else if (p.shape === "circle") {
      ctx.beginPath();
      ctx.arc(0, 0, p.size / 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else drawStar(ctx, p.size / 1.6);
    ctx.restore();
  }
  if (particles.length > 0) requestAnimationFrame(tick);
  else {
    running = false;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }
}
