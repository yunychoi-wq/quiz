// 작은 DOM 도우미. 문제 글 같은 내용은 언제나 textContent로 넣는다.
import { sfx } from "./fx/sound";

type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { class?: string; text?: string; attrs?: Record<string, string>; on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>> } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) el.setAttribute(k, v);
  if (props.on) for (const [k, fn] of Object.entries(props.on)) if (fn) el.addEventListener(k, fn);
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return el;
}

/** − 값 + 조절기(태블릿에서 누르기 쉬운 52px 버튼) */
export function stepper(label: string, value: number, min: number, max: number, step: number, fmt: (v: number) => string, set: (v: number) => void) {
  const out = h("output", { text: fmt(value) });
  const change = (d: number) => {
    value = Math.min(max, Math.max(min, value + d));
    out.textContent = fmt(value);
    set(value);
    sfx.click();
  };
  return h("div", { class: "stepper" },
    h("span", { class: "st-label", text: label }),
    h("button", { text: "−", attrs: { "aria-label": `${label} 줄이기` }, on: { click: () => change(-step) } }),
    out,
    h("button", { text: "+", attrs: { "aria-label": `${label} 늘리기` }, on: { click: () => change(step) } }),
  );
}

export function clear(el: HTMLElement) {
  while (el.firstChild) el.firstChild.remove();
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
