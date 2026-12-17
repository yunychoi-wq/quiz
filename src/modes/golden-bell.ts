// 골든벨: 선생님 화면 하나. 학생은 각자 보드(종이·화이트보드)에 답을 쓰고, 틀린 학생은 탈락한다.
// 최후의 1명이 남으면 '골든벨 도전 문제'를 풀고, 맞히면 골든벨이 울린다. 서버·학생 기기 없음.
//
// - 학생 명단을 받지 않으므로 자리는 번호(1~N)로만 표시한다.
// - 남은 학생이 모두 틀리면 아무도 탈락하지 않는다(한 번에 끝나는 일 방지).
// - 패자부활전은 한 번: 남은 학생이 처음 정원의 20% 이하(최소 2명)가 되면, 다음 문제에서 탈락자가 맞히면 돌아온다.
import type { Question, Quiz } from "../engine/quiz-schema";
import { banner, burstAt, celebrate, confettiRain, flash, floatText, pop, sfx, shake } from "../fx";
import { clear, h, shuffle, sleep } from "../ui";
import { explainView, questionView, type Tag } from "./common/teacher-screen";

export interface GoldenBellSettings {
  players: number; // 2~40
  seconds: number;
  shuffleQuestions: boolean;
}

interface Seat {
  no: number;
  out: boolean; // 탈락
  outAt: number; // 몇 번째 문제에서 탈락했는지(0 = 살아 있음)
  marked: boolean; // 이번 문제에서 틀렸다고 표시
  el?: HTMLButtonElement;
}

type Phase = "question" | "reveal" | "result" | "explain" | "end";
type Round = "normal" | "revival" | "final";

export function startGoldenBell(root: HTMLElement, quiz: Quiz, settings: GoldenBellSettings, onExit: () => void) {
  const pool = settings.shuffleQuestions ? shuffle(quiz.questions) : quiz.questions.slice();
  const totalQuestions = pool.length;
  const seats: Seat[] = Array.from({ length: settings.players }, (_, i) => ({ no: i + 1, out: false, outAt: 0, marked: false }));
  const revivalAt = Math.max(2, Math.floor(settings.players * 0.2));
  let revivalUsed = false;
  let asked = 0; // 낸 문제 수
  let current: Question | null = null;
  let round: Round = "normal";
  let phase: Phase = "question";
  let busy = false;
  let timerId = 0;

  clear(root);
  const screen = h("div", { class: "survival bell" });
  const top = h("div", { class: "sv-top" });
  const stage = h("div", { class: "sv-stage" });
  const grid = h("div", { class: "gb-seats" });
  const hint = h("div", { class: "sv-hint" });
  screen.append(top, stage, grid, hint);
  root.append(screen);
  grid.style.setProperty("--cols", String(settings.players > 30 ? 10 : settings.players > 16 ? 8 : Math.min(settings.players, 8)));

  const alive = () => seats.filter((s) => !s.out);

  function renderTop() {
    clear(top);
    const n = alive().length;
    top.append(
      h("div", { class: "sv-title", text: `🔔 ${quiz.title}` }),
      h("div", { class: "gb-count" }, h("small", { text: "남은 사람" }), h("b", { text: String(n) }), h("small", { text: ` / ${settings.players}` })),
      h("div", { class: "sv-progress" }, h("span", { text: String(asked) }), h("small", { text: ` / ${totalQuestions}` })),
      h("button", { class: "ghost-btn", text: "그만하기", on: { click: () => confirm("게임을 그만할까요?") && exit() } }),
    );
  }

  function buildSeats() {
    clear(grid);
    for (const s of seats) {
      const b = h("button", { class: "gb-seat", attrs: { "aria-label": `${s.no}번` } }, h("b", { text: String(s.no) }));
      b.addEventListener("click", (e) => {
        (e.currentTarget as HTMLElement).blur();
        toggle(s);
      });
      s.el = b;
      grid.append(b);
    }
    renderSeats();
  }

  /** 이번 문제에서 누를 수 있는 자리: 보통은 남은 학생, 패자부활전은 탈락한 학생 */
  const markable = (s: Seat) => (round === "revival" ? s.out : !s.out);

  function renderSeats() {
    for (const s of seats) {
      const el = s.el!;
      el.className = "gb-seat";
      if (s.out) el.classList.add("out");
      if (phase === "reveal" && markable(s)) el.classList.add("markable");
      if (s.marked) el.classList.add("marked");
      if (round === "revival" && s.out && phase !== "explain") el.classList.add("hopeful");
      if (round === "final" && !s.out) el.classList.add("champion");
      el.setAttribute("aria-pressed", String(s.marked));
    }
  }

  function pickQuestion(): Question | null {
    if (pool.length === 0) return null;
    if (round === "final") {
      // 골든벨 도전 문제는 남은 문제 중 가장 어려운 것
      let best = 0;
      pool.forEach((q, i) => {
        if ((q.difficulty ?? 1) > (pool[best].difficulty ?? 1)) best = i;
      });
      return pool.splice(best, 1)[0];
    }
    return pool.shift()!;
  }

  function roundTags(): Tag[] {
    if (round === "revival") return [{ kind: "revive", text: "🔥 패자부활전! 탈락한 친구들도 모두 답을 써요" }];
    if (round === "final") return [{ kind: "box", text: "🔔 골든벨 도전 문제!" }];
    return [];
  }

  async function showQuestion() {
    current = pickQuestion();
    if (!current) {
      await finish();
      return;
    }
    asked++;
    phase = "question";
    for (const s of seats) s.marked = false;
    renderTop();
    renderSeats();
    clear(stage);
    const view = questionView(current, false, roundTags());
    view.classList.add("enter");
    stage.append(view);
    if (settings.seconds > 0) {
      const ring = h("div", { class: "sv-timer" }, h("span", { text: String(settings.seconds) }));
      top.append(ring);
      let left = settings.seconds;
      ring.style.setProperty("--p", "1");
      clearInterval(timerId);
      timerId = window.setInterval(() => {
        left--;
        ring.firstElementChild!.textContent = String(Math.max(left, 0));
        ring.style.setProperty("--p", String(Math.max(left, 0) / settings.seconds));
        if (left <= 5 && left > 0) {
          ring.classList.add("urgent");
          screen.classList.add("danger");
          sfx.heartbeat();
          pop(ring);
        } else if (left > 0) sfx.tick();
        if (left <= 0) {
          clearInterval(timerId);
          void reveal();
        }
      }, 1000);
    }
    hint.textContent = "보드를 드세요! · 스페이스: 정답 공개";
  }

  async function reveal() {
    if (phase !== "question" || busy || !current) return;
    busy = true;
    clearInterval(timerId);
    top.querySelector(".sv-timer")?.remove();
    screen.classList.remove("danger");
    sfx.drumroll(0.9);
    clear(stage);
    stage.append(h("div", { class: "sv-drum", text: "정답은…" }));
    await sleep(950);
    phase = "reveal";
    clear(stage);
    const view = questionView(current, true, roundTags());
    stage.append(view);
    sfx.reveal();
    flash("rgba(255,255,255,0.3)");
    const right = view.querySelector<HTMLElement>(".right");
    if (right) {
      pop(right);
      burstAt(right, { count: 80, speed: 12 });
    }
    renderSeats();
    hint.textContent =
      round === "revival"
        ? "탈락자 중 틀린 번호를 누르세요(안 누른 사람은 부활) → 스페이스"
        : round === "final"
          ? "틀렸으면 번호를 누르세요 → 스페이스"
          : "틀린 번호를 누르세요 → 스페이스: 결과";
    busy = false;
  }

  function toggle(s: Seat) {
    if (phase !== "reveal" || busy || !markable(s)) return;
    s.marked = !s.marked;
    sfx.click();
    renderSeats();
    if (s.marked && s.el) shake(s.el, 1);
  }

  async function applyResult() {
    if (phase !== "reveal" || busy || !current) return;
    busy = true;
    phase = "result";
    hint.textContent = "";

    if (round === "final") {
      const champ = alive()[0];
      const success = !champ.marked;
      champ.marked = false;
      renderSeats();
      await ringBell(champ, success);
      return;
    }

    if (round === "revival") {
      const back = seats.filter((s) => s.out && !s.marked);
      for (const s of back) {
        s.out = false;
        s.outAt = 0;
      }
      for (const s of seats) s.marked = false;
      round = "normal";
      renderSeats();
      renderTop();
      if (back.length > 0) {
        sfx.revive();
        flash("rgba(255,61,127,0.3)");
        banner(`💖 ${back.length}명 부활!`, "gold", 1600);
        for (const s of back) if (s.el) burstAt(s.el, { count: 30, colors: ["#ff3d7f", "#ffffff", "#ffd23f"], speed: 7 });
      } else {
        sfx.wrong();
        banner("😮 아무도 부활하지 못했어요", "blue", 1400);
      }
      await sleep(1600);
      showExplain();
      return;
    }

    const living = alive();
    const wrong = living.filter((s) => s.marked);
    if (wrong.length > 0 && wrong.length === living.length) {
      // 모두 틀리면 아무도 탈락하지 않는다
      for (const s of seats) s.marked = false;
      renderSeats();
      sfx.wrong();
      banner("😮 모두 오답! 이번엔 모두 살아남아요", "blue", 1700);
      await sleep(1700);
    } else if (wrong.length > 0) {
      sfx.wrong();
      shake(grid, 1);
      for (const s of wrong) {
        s.out = true;
        s.outAt = asked;
        s.marked = false;
      }
      renderSeats();
      renderTop();
      for (const s of wrong) if (s.el) floatText(s.el, "탈락", "#ff4a62");
      banner(`💥 ${wrong.length}명 탈락! ${alive().length}명 남았어요`, "ghost", 1600);
      await sleep(1600);
    } else {
      sfx.correct();
      for (const s of living) if (s.el) burstAt(s.el, { count: 12, speed: 5 });
      banner("👏 모두 정답!", "gold", 1300);
      await sleep(1300);
    }
    showExplain();
  }

  function showExplain() {
    phase = "explain";
    clear(stage);
    if (current) stage.append(explainView(current));
    const n = alive().length;
    // 다음 문제 종류를 정한다
    if (n === 1 && pool.length > 0) round = "final";
    else if (!revivalUsed && n <= revivalAt && seats.some((s) => s.out) && pool.length >= 2) {
      round = "revival";
      revivalUsed = true;
    } else round = "normal";
    renderSeats();
    hint.textContent =
      pool.length === 0
        ? "스페이스: 최종 결과"
        : round === "final"
          ? "스페이스: 🔔 최후의 1인! 골든벨 도전"
          : round === "revival"
            ? "스페이스: 🔥 패자부활전"
            : "스페이스: 다음 문제";
    busy = false; // 결과 연출이 끝났으니 다음 입력을 받는다
  }

  async function next() {
    if (phase !== "explain" || busy) return;
    if (round === "final") {
      const champ = alive()[0];
      busy = true;
      sfx.fever();
      flash("rgba(255,210,63,0.4)");
      banner(`👑 ${champ.no}번 최후의 1인!`, "gold", 2000);
      if (champ.el) burstAt(champ.el, { count: 120, colors: ["#ffd23f", "#ffffff"], speed: 12 });
      await sleep(2100);
      busy = false;
    } else if (round === "revival") {
      busy = true;
      sfx.fever();
      banner("🔥 패자부활전!", "fire", 1600);
      await sleep(1600);
      busy = false;
    }
    await showQuestion();
  }

  async function ringBell(champ: Seat, success: boolean) {
    phase = "end";
    clear(stage);
    grid.classList.add("hide");
    if (success) {
      const bell = h("div", { class: "gb-bell" }, h("div", { class: "gb-rays" }), h("div", { class: "gb-bell-icon", text: "🔔" }));
      stage.append(
        h("div", { class: "gb-win" },
          bell,
          h("div", { class: "gb-win-title", text: "골든벨을 울렸습니다!" }),
          h("div", { class: "gb-win-who", text: `👑 ${champ.no}번` }),
        ),
      );
      for (let i = 0; i < 3; i++) {
        sfx.box();
        await sleep(350);
      }
      sfx.fanfare();
      flash("rgba(255,210,63,0.55)");
      celebrate(1.5);
      confettiRain(8);
      await sleep(1500);
      celebrate(1);
    } else {
      stage.append(
        h("div", { class: "gb-win" },
          h("div", { class: "gb-bell-icon quiet", text: "🔕" }),
          h("div", { class: "gb-win-title", text: "아쉽게 골든벨은 다음 기회에!" }),
          h("div", { class: "gb-win-who", text: `👑 최후의 1인 ${champ.no}번` }),
        ),
      );
      sfx.revive();
      confettiRain(4);
    }
    endButtons();
    busy = false;
  }

  async function finish() {
    // 문제가 다 떨어졌는데 여러 명이 남았다 → 모두 공동 우승
    phase = "end";
    busy = true;
    clear(stage);
    grid.classList.remove("hide");
    for (const s of seats) s.marked = false;
    round = "final";
    renderSeats();
    const winners = alive();
    stage.append(
      h("div", { class: "gb-win" },
        h("div", { class: "gb-bell-icon", text: "🏆" }),
        h("div", {
          class: "gb-win-title",
          text: winners.length === 1 ? "문제가 다 떨어졌어요! 최후의 1인" : `문제가 다 떨어졌어요! ${winners.length}명 공동 우승`,
        }),
        h("div", { class: "gb-win-who small", text: winners.map((s) => `${s.no}번`).join(" · ") }),
      ),
    );
    sfx.fanfare();
    celebrate(1);
    confettiRain(5);
    endButtons();
    busy = false;
  }

  function endButtons() {
    hint.textContent = "";
    stage.append(
      h("div", { class: "sv-end" },
        h("p", { text: "모두 수고했어요! 👏" }),
        h("button", { class: "big-btn", text: "처음으로", on: { click: exit } }),
      ),
    );
  }

  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      if (phase === "question") void reveal();
      else if (phase === "reveal") void applyResult();
      else if (phase === "explain") void next();
    }
  }

  function exit() {
    clearInterval(timerId);
    window.removeEventListener("keydown", onKey);
    onExit();
  }

  window.addEventListener("keydown", onKey);
  buildSeats();
  void showQuestion();
  banner("🔔 도전! 골든벨", "gold", 1500);
  sfx.fever();
}
