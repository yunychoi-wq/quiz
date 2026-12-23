// 혼자 풀기·방탈출 결과를 선생님 구글 시트(Apps Script 웹 앱)로 보낸다.
// - 보내는 곳은 script.google.com 의 웹 앱만 허용한다(링크를 바꿔 다른 곳으로 보내게 하지 못하게).
// - 학생 링크에는 웹 앱 주소 대신 배포 ID만 싣는다(&s=ID).
// - 한 판에 한 번만 보낸다. 실패하면 잠시 뒤 다시 보내고(학생 200명이 같은 순간에 끝나도 나눠 들어가게 무작위로 기다림),
//   그래도 안 되면 그 탭에 보관했다가 같은 탭에서 다시 열 때 다시 보낸다. 기록 ID로 시트가 중복을 걸러 낸다.

export interface GameResult {
  quiz: string;
  mode: "solo" | "escape";
  score: number;
  correct: number;
  total: number;
  mistakes: number;
  stars: number;
  seconds: number;
  wrong: string; // 틀린 문제 앞부분(짧게)
}

export interface Student {
  no: string;
  name: string;
}

interface Payload extends GameResult, Student {
  late?: boolean;
  app: "quiz-battle";
  id: string;
}

const TEACHER_KEY = "qb-sheet-id";

const PENDING_KEY = "qb-pending";
const ID_RE = /^[A-Za-z0-9_-]{20,120}$/;
/** 개발 서버에서만: 가짜 시트(vite.config.ts의 /__mock-sheet)로 시험 */
export const MOCK_ID = "local-mock-sheet-0000000000";

export function idFromUrl(input: string): string | null {
  const s = input.trim();
  const m = s.match(/^https:\/\/script\.google\.com\/(?:a\/[^/]+\/)?macros\/s\/([A-Za-z0-9_-]{20,120})\/(?:exec|dev)\b/);
  if (m) return m[1];
  if (ID_RE.test(s)) return s;
  return null;
}

export function urlFromId(id: string): string | null {
  if (import.meta.env.DEV && id === MOCK_ID) return "/__mock-sheet";
  return ID_RE.test(id) ? `https://script.google.com/macros/s/${id}/exec` : null;
}

// ---------- 선생님 쪽 설정 ----------
export const DEFAULT_SHEET = "AKfycbwxWIQ6DZ3uKscqdNkG9BWO6c1GFzKMcPTkn1PQ5i32PGIgzYy_cMeGDnOXr8zuQyF7";
export function getTeacherSheetId(mode: "solo" | "escape" = "solo"): string | null {
  const saved = localStorage.getItem(TEACHER_KEY);
  if (saved !== null) return ID_RE.test(saved) ? saved : null;
  return mode === "solo" && location.hostname === "yunychoi-wq.github.io" && location.pathname.startsWith("/quiz/") ? DEFAULT_SHEET : null;
}
export function setTeacherSheetId(id: string | null) {
  if (id) localStorage.setItem(TEACHER_KEY, id);
  else localStorage.setItem(TEACHER_KEY, "off");
}

/** 연결 확인: 웹 앱이 이 앱용인지 묻는다 */
export async function ping(id: string): Promise<{ ok: true; sheet: string; ver: string } | { ok: false; message: string }> {
  const url = urlFromId(id);
  if (!url) return { ok: false, message: "주소 형식이 맞지 않아요." };
  try {
    const res = await fetch(`${url}?ping=1`, { method: "GET", redirect: "follow" });
    const data: unknown = await res.json();
    const d = data as { ok?: boolean; app?: string; sheet?: string; ver?: string };
    if (d?.ok && d.app === "quiz-battle") return { ok: true, sheet: String(d.sheet ?? ""), ver: String(d.ver ?? "") };
    return { ok: false, message: "퀴즈 배틀용 스크립트가 아니에요. 코드를 다시 붙여 넣고 새로 배포해 주세요." };
  } catch {
    return {
      ok: false,
      message: "연결하지 못했어요. 배포할 때 '액세스 권한: 모든 사용자'로 했는지, 주소가 …/exec 로 끝나는지 확인해 주세요.",
    };
  }
}

// ---------- 학생 쪽 ----------
function newId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}

type Pending = { sheetId: string; payload: Payload };

function loadPending(): Pending[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function savePending(list: Pending[]) {
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-20)));
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 한 번 보내 본다. 시트가 받았으면 true */
async function postOnce(sheetId: string, payload: Payload): Promise<boolean> {
  const url = urlFromId(sheetId);
  if (!url) return false;
  // 한 번에 40초 넘게 걸리면 끊고 다시 보낸다(그사이 시트에 들어갔어도 기록 ID로 한 줄만 남는다)
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 40000);
  try {
    // text/plain + 사용자 헤더 없음 = "단순 요청"이라 미리 묻기(preflight)가 없다. Apps Script가 받는 방식.
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload), redirect: "follow", signal: ctrl.signal });
    const d = (await res.json()) as { ok?: boolean };
    return d?.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export type SendState = "sending" | "sent" | "failed";

/** 다시 보내기 간격(밀리초). 실제 기다림은 이 값 ~ 2배 사이 무작위 → 몰린 요청이 흩어진다 */
// 200명 실제 시험(2026-12-21)에서 몰리면 2분 넘게 걸린 학생이 있었다 → 최소 약 3분 동안 다시 보낸다.
export const RETRY_WAITS = [0, 2000, 5000, 10000, 15000, 20000, 30000, 30000, 30000, 30000];

/**
 * 결과를 보낸다. 실패하면 9번까지 다시(RETRY_WAITS + 무작위, 최소 약 3분), 끝내 안 되면 현재 탭에 보관.
 * onState로 화면에 상태를 알린다.
 */
export async function sendResult(sheetId: string, student: Student, result: GameResult, onState: (s: SendState) => void) {
  const payload: Payload = { app: "quiz-battle", id: newId(), ...student, ...result };
  const pending = loadPending();
  pending.push({ sheetId, payload });
  savePending(pending); // 보내는 도중 같은 탭을 새로고침하면 다시 보낸다
  onState("sending");
  // 같은 순간 끝난 학생들이 한꺼번에 몰리지 않게 처음에도 조금 기다린다
  await sleep(Math.random() * 3000);
  for (const wait of RETRY_WAITS) {
    if (wait) await sleep(wait + Math.random() * wait);
    if (await postOnce(sheetId, wait ? { ...payload, late: true } : payload)) {
      savePending(loadPending().filter((p) => p.payload.id !== payload.id));
      onState("sent");
      return;
    }
  }
  onState("failed");
}

/** 다시 보내기 버튼·다음 접속 때: 보관된 결과를 보낸다 */
export async function flushPending(): Promise<number> {
  let sent = 0;
  for (const p of loadPending()) {
    // late: 나중에 다시 보내는 것 → 시트가 최근 줄에서도 중복을 거른다(임시 기억은 6시간뿐)
    if (await postOnce(p.sheetId, { ...p.payload, late: true })) {
      savePending(loadPending().filter((x) => x.payload.id !== p.payload.id));
      sent++;
    }
  }
  return sent;
}

export function pendingCount() {
  return loadPending().length;
}
