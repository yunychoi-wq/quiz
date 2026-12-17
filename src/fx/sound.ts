// 효과음은 파일 없이 Web Audio로 합성한다. 처음 클릭 뒤에만 소리가 난다(브라우저 정책).

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let muted = localStorage.getItem("qb-muted") === "1";

function audio(): AudioContext | null {
  if (muted) return null;
  if (!ac) {
    ac = new AudioContext();
    master = ac.createGain();
    master.gain.value = 0.35;
    master.connect(ac.destination);
  }
  if (ac.state === "suspended") void ac.resume();
  return ac;
}

export function isMuted() {
  return muted;
}

export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem("qb-muted", m ? "1" : "0");
  if (m && ac) void ac.suspend();
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "square", vol = 0.5, slideTo?: number) {
  const a = audio();
  if (!a || !master) return;
  const t = a.currentTime + start;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(start: number, dur: number, vol = 0.3) {
  const a = audio();
  if (!a || !master) return;
  const buf = a.createBuffer(1, a.sampleRate * dur, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = a.createBufferSource();
  const g = a.createGain();
  g.gain.value = vol;
  src.buffer = buf;
  src.connect(g).connect(master);
  src.start(a.currentTime + start);
}

const C5 = 523.25;
const semi = (n: number) => C5 * Math.pow(2, n / 12);

export const sfx = {
  click: () => tone(880, 0, 0.05, "square", 0.2),
  tick: () => tone(1200, 0, 0.04, "sine", 0.25),
  tickUrgent: () => {
    tone(1500, 0, 0.06, "square", 0.3);
  },
  heartbeat: () => {
    tone(70, 0, 0.12, "sine", 0.9, 50);
    tone(65, 0.18, 0.12, "sine", 0.7, 45);
  },
  reveal: () => {
    noise(0, 0.5, 0.25);
    tone(220, 0, 0.35, "sawtooth", 0.3, 880);
  },
  correct: () => [0, 4, 7, 12].forEach((n, i) => tone(semi(n), i * 0.07, 0.25, "square", 0.35)),
  wrong: () => {
    tone(180, 0, 0.35, "sawtooth", 0.4, 90);
    tone(185, 0.02, 0.35, "sawtooth", 0.3, 92);
  },
  combo: (level: number) => {
    for (let i = 0; i < Math.min(level, 8); i++) tone(semi(i * 2 + 7), i * 0.05, 0.15, "square", 0.3);
  },
  fever: () => {
    [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => tone(semi(n), i * 0.05, 0.3, "sawtooth", 0.3));
    noise(0.35, 0.6, 0.2);
  },
  box: () => [12, 7, 16, 12, 19, 24].forEach((n, i) => tone(semi(n), i * 0.08, 0.2, "triangle", 0.45)),
  revive: () => [0, 7, 12, 19, 24].forEach((n, i) => tone(semi(n - 12), i * 0.1, 0.4, "triangle", 0.5)),
  eliminated: () => [7, 4, 0, -5].forEach((n, i) => tone(semi(n - 12), i * 0.15, 0.3, "triangle", 0.45)),
  fanfare: () => {
    const notes: [number, number, number][] = [
      [0, 0, 0.15], [0, 0.17, 0.15], [0, 0.34, 0.15], [7, 0.51, 0.5],
      [5, 1.05, 0.15], [7, 1.22, 0.15], [12, 1.39, 0.9],
    ];
    notes.forEach(([n, s, d]) => {
      tone(semi(n), s, d, "square", 0.35);
      tone(semi(n - 12), s, d, "triangle", 0.4);
    });
    noise(1.39, 1.2, 0.15);
  },
  drumroll: (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.06) noise(t, 0.05, 0.08 + (t / seconds) * 0.2);
  },
};
