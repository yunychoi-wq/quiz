// 게임 모드는 이 파일의 함수만 부른다.
import { burst, celebrate, confettiRain, initParticles, reducedMotion } from "./particles";
import { sfx, isMuted, setMuted } from "./sound";

export { burst, celebrate, confettiRain, initParticles, sfx, isMuted, setMuted };

/** 요소를 흔든다 (세기 1~3) */
export function shake(el: HTMLElement, power = 1) {
  if (reducedMotion()) return;
  el.style.setProperty("--shake", `${6 * power}px`);
  el.classList.remove("fx-shake");
  void el.offsetWidth;
  el.classList.add("fx-shake");
}

/** 요소를 통통 튀게 한다 */
export function pop(el: HTMLElement) {
  el.classList.remove("fx-pop");
  void el.offsetWidth;
  el.classList.add("fx-pop");
}

/** 요소 위치에서 글자가 떠오르며 사라진다 ("+150", "COMBO x3" 등) */
export function floatText(anchor: HTMLElement, text: string, color = "#ffd23f", big = false) {
  const r = anchor.getBoundingClientRect();
  const span = document.createElement("div");
  span.className = `fx-float${big ? " big" : ""}`;
  span.textContent = text;
  span.style.left = `${r.left + r.width / 2}px`;
  span.style.top = `${r.top + r.height / 3}px`;
  span.style.color = color;
  document.body.appendChild(span);
  span.addEventListener("animationend", () => span.remove());
}

/** 요소 중심에서 폭죽 */
export function burstAt(el: HTMLElement, opts: Parameters<typeof burst>[2] = {}) {
  const r = el.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, opts);
}

/** 화면 가운데 큰 글자 배너 (FEVER, 부활!, 탈락 등) */
export function banner(text: string, kind: "gold" | "fire" | "ghost" | "blue" = "gold", ms = 1400) {
  const b = document.createElement("div");
  b.className = `fx-banner ${kind}`;
  b.textContent = text;
  b.style.setProperty("--dur", `${ms}ms`);
  document.body.appendChild(b);
  b.addEventListener("animationend", () => b.remove());
}

/** 숫자가 촤라락 올라간다 */
export function countUp(el: HTMLElement, from: number, to: number, ms = 700) {
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = Math.round(from + (to - from) * eased).toLocaleString("ko-KR");
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** 화면 전체 번쩍 (1초에 3번 넘지 않게 호출 쪽에서 한 번만) */
export function flash(color = "rgba(255,255,255,0.55)") {
  if (reducedMotion()) return;
  const f = document.createElement("div");
  f.className = "fx-flash";
  f.style.background = color;
  document.body.appendChild(f);
  f.addEventListener("animationend", () => f.remove());
}
