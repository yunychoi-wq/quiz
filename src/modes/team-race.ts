// 모둠 레이스: 선생님 화면 하나. 맞힌 모둠 캐릭터가 트랙을 달려 결승선으로.
// 탈락이 없어서 모든 모둠이 끝까지 달리고, 뒤처진 모둠은 순풍·별 칸으로 따라잡는다. 서버 없음.
import type { Quiz } from "../engine/quiz-schema";
import { banner, burstAt, flash, floatText, pop, sfx, shake } from "../fx";
import { clear, h, shuffle, sleep } from "../ui";
import { explainView, questionView, showPodium, TEAM_COLORS, TEAM_ICONS, type Tag } from "./common/teacher-screen";

export interface RaceSettings {
  teamCount: number;
  seconds: number;
  shuffleQuestions: boolean;
}

interface Runner {
  idx: number;
  name: string;
  icon: string;
  color: string;
  pos: number; // 0 = 출발, length = 결승선
  combo: number;
  wrong: boolean;
  finishedAt: number; // 결승선을 넘은 순서(1부터), 0이면 아직
  lane?: HTMLElement;
  runner?: HTMLElement;
}

const BOOST_COMBO = 3; // 3연속부터 🚀 한 칸 더

type Phase = "question" | "reveal" | "moving" | "explain" | "end";

export function startTeamRace(root: HTMLElement, quiz: Quiz, settings: RaceSettings, onExit: () => void) {
  const questions = settings.shuffleQuestions ? shuffle(quiz.questions) : quiz.questions.slice();
  // 부스터·별 칸을 받으면 한 문제에 1.5~2칸쯤 가므로, 잘하는 모둠이 문제의 70~80% 지점에서 들어오게 1.2배
  // (10문제 시험에서 0.7배로 했더니 6번째 문제에서 모두 들어와 버렸다)
  const length = Math.max(5, Math.min(30, Math.round(questions.length * 1.2)));
  // ⭐ 별 칸: 3~4칸마다, 출발·결승선 제외
  const stars = new Set<number>();
  for (let p = 2; p < length - 1; p += 3 + ((Math.random() * 2) | 0)) stars.add(p);

  const runners: Runner[] = Array.from({ length: settings.teamCount }, (_, i) => ({
    idx: i,
    name: `${i + 1}모둠`,
    icon: TEAM_ICONS[i % TEAM_ICONS.length],
    color: TEAM_COLORS[i % TEAM_COLORS.length],
    pos: 0,
    combo: 0,
    wrong: false,
    finishedAt: 0,
  }));
  let finishCount = 0;
  let qi = 0;
  let phase: Phase = "question";
  let busy = false;
  let timerId = 0;

  clear(root);
  const screen = h("div", { class: "race" });
  const top = h("div", { class: "sv-top" });
  const stage = h("div", { class: "sv-stage rc-stage" });
  const track = h("div", { class: "rc-track" });
  const hint = h("div", { class: "sv-hint" });
  screen.append(top, stage, track, hint);
  root.append(screen);
  track.style.setProperty("--len", String(length));
  track.style.setProperty("--lanes", String(runners.length));

  function renderTop() {
    clear(top);
    top.append(
      h("div", { class: "sv-title", text: `🏁 ${quiz.title}` }),
      h("div", { class: "sv-progress" }, h("span", { text: `${qi + 1}` }), h("small", { text: ` / ${questions.length}` })),
      h("button", { class: "ghost-btn", text: "그만하기", on: { click: () => confirm("게임을 그만할까요?") && exit() } }),
    );
  }

  /** 트랙은 한 번만 만들고, 이후에는 위치만 바꿔서 캐릭터가 미끄러지듯 달린다 */
  function buildTrack() {
    clear(track);
    for (const r of runners) {
      const cells = h("div", { class: "rc-cells" });
      for (let p = 1; p <= length; p++) {
        cells.append(h("div", { class: `rc-cell${stars.has(p) ? " star" : ""}${p === length ? " goal" : ""}`, text: stars.has(p) ? "⭐" : p === length ? "🏁" : "" }));
      }
      const runner = h("div", { class: "rc-runner" }, h("span", { class: "rc-icon", text: r.icon }));
      const laneBtn = h(
        "button",
        {
          class: "rc-lane",
          attrs: { "aria-label": `${r.name}` },
          on: {
            click: (e) => {
              (e.currentTarget as HTMLElement).blur();
              toggleWrong(r);
            },
          },
        },
        h("div", { class: "rc-label" }, h("small", { text: String(r.idx + 1) }), h("b", { text: r.name })),
        h("div", { class: "rc-road" }, cells, runner),
        h("div", { class: "rc-mark" }),
      );
      laneBtn.style.setProperty("--team", r.color);
      r.lane = laneBtn;
      r.runner = runner;
      track.append(laneBtn);
      placeRunner(r);
    }
  }

  function placeRunner(r: Runner) {
    if (!r.runner) return;
    r.runner.style.setProperty("--pos", String(r.pos));
  }

  function renderLanes() {
    for (const r of runners) {
      const lane = r.lane!;
      lane.classList.toggle("wrong", phase === "reveal" && r.wrong);
      lane.classList.toggle("boost", r.combo >= BOOST_COMBO && !r.finishedAt);
      lane.classList.toggle("done", r.finishedAt > 0);
      const mark = lane.querySelector<HTMLElement>(".rc-mark")!;
      if (r.finishedAt) mark.textContent = r.finishedAt === 1 ? "🥇" : r.finishedAt === 2 ? "🥈" : r.finishedAt === 3 ? "🥉" : "🏁";
      else if (phase === "reveal") mark.textContent = r.wrong ? "✗" : "✓";
      else mark.textContent = r.combo >= 2 ? `🔥${r.combo}` : "";
      lane.setAttribute("aria-pressed", String(phase === "reveal" && r.wrong));
    }
  }

  function tags(): Tag[] {
    const t: Tag[] = [];
    if (finishCount === 0 && runners.some((r) => r.pos >= length - 2)) t.push({ kind: "box", text: "🏁 결승선이 코앞!" });
    return t;
  }

  function showQuestion() {
    phase = "question";
    for (const r of runners) r.wrong = false;
    renderTop();
    renderLanes();
    clear(stage);
    const view = questionView(questions[qi], false, tags());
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
    hint.textContent = "스페이스: 정답 공개";
  }

  async function reveal() {
    if (phase !== "question" || busy) return;
    busy = true;
    clearInterval(timerId);
    top.querySelector(".sv-timer")?.remove();
    screen.classList.remove("danger");
    sfx.drumroll(0.9);
    clear(stage);
    stage.append(h("div", { class: "sv-drum", text: "두구두구두구…" }));
    await sleep(950);
    phase = "reveal";
    clear(stage);
    const view = questionView(questions[qi], true);
    stage.append(view);
    sfx.reveal();
    flash("rgba(255,255,255,0.3)");
    const right = view.querySelector<HTMLElement>(".right");
    if (right) {
      pop(right);
      burstAt(right, { count: 80, speed: 12 });
    }
    renderLanes();
    hint.textContent = "틀린 모둠 줄을 누르세요 (숫자키 1~8) → 스페이스: 출발!";
    busy = false;
  }

  function toggleWrong(r: Runner) {
    if (phase !== "reveal" || busy) return;
    r.wrong = !r.wrong;
    sfx.click();
    renderLanes();
    if (r.wrong && r.lane) shake(r.lane, 1);
  }

  /** 한 칸씩 움직인다 (칸마다 발소리) */
  async function step(r: Runner, n: number) {
    for (let i = 0; i < n && r.pos < length; i++) {
      r.pos++;
      placeRunner(r);
      sfx.tick();
      await sleep(260);
    }
    if (r.pos >= length && !r.finishedAt) {
      finishCount++;
      r.finishedAt = finishCount;
      renderLanes();
      if (r.runner) burstAt(r.runner, { count: finishCount === 1 ? 220 : 120, colors: [r.color, "#ffd23f", "#ffffff"], speed: 14 });
      if (finishCount === 1) {
        sfx.fanfare();
        flash("rgba(255,210,63,0.45)");
        banner(`🏁 ${r.name} 1등으로 결승선 통과!`, "gold", 2000);
        await sleep(1900);
      } else {
        sfx.revive();
        banner(`🏁 ${r.name} ${finishCount}등 골인!`, "blue", 1400);
        await sleep(1300);
      }
    }
  }

  async function go() {
    if (phase !== "reveal" || busy) return;
    busy = true;
    phase = "moving";
    hint.textContent = "";
    renderLanes();

    const racing = runners.filter((r) => !r.finishedAt);
    const correct = racing.filter((r) => !r.wrong);
    const minPos = Math.min(...racing.map((r) => r.pos));
    const maxPos = Math.max(...runners.map((r) => r.pos));

    if (correct.length === 0) {
      sfx.wrong();
      shake(track, 1);
      banner("😮 모두 제자리!", "blue", 1300);
      await sleep(1300);
    } else {
      sfx.correct();
    }

    for (const r of racing) {
      if (r.wrong) {
        r.combo = 0;
        if (r.lane) shake(r.lane, 1);
      }
    }

    // 맞힌 모둠: 동시에 한 칸 출발 → 그다음 보너스를 한 모둠씩 (누가 무엇을 받았는지 보이게)
    const bonus = new Map<Runner, string[]>();
    for (const r of correct) {
      r.combo++;
      const extras: string[] = [];
      if (r.combo >= BOOST_COMBO) extras.push("🚀 부스터");
      // 순풍: 앞선 모둠이 있을 때 맨 뒤에 있던 모둠만
      if (r.pos === minPos && minPos < maxPos) extras.push("🌪 순풍");
      bonus.set(r, extras);
    }
    await Promise.all(correct.map((r) => step(r, 1)));
    renderLanes();

    for (const r of correct) {
      const extras = bonus.get(r)!;
      if (r.finishedAt || extras.length === 0) continue;
      if (r.runner) floatText(r.runner, extras.join(" "), extras.includes("🚀 부스터") ? "#ff6b3d" : "#3dffb5");
      if (extras.includes("🚀 부스터")) sfx.combo(r.combo);
      else sfx.box();
      await step(r, extras.length);
    }
    // ⭐ 별 칸에 멈추면 한 칸 더 (연쇄는 한 번만)
    for (const r of correct) {
      if (!r.finishedAt && stars.has(r.pos)) {
        if (r.runner) {
          floatText(r.runner, "⭐ 별 칸! +1", "#ffd23f");
          burstAt(r.runner, { count: 50, colors: ["#ffd23f", "#ffffff"] });
        }
        sfx.box();
        await sleep(300);
        await step(r, 1);
      }
    }
    renderLanes();
    await sleep(600);

    phase = "explain";
    clear(stage);
    stage.append(explainView(questions[qi]));
    const allIn = runners.every((r) => r.finishedAt);
    hint.textContent = qi + 1 < questions.length && !allIn ? "스페이스: 다음 문제" : "스페이스: 최종 결과 발표";
    busy = false;
  }

  async function next() {
    if (phase !== "explain" || busy) return;
    qi++;
    if (qi >= questions.length || runners.every((r) => r.finishedAt)) await finish();
    else showQuestion();
  }

  async function finish() {
    phase = "end";
    busy = true;
    clear(stage);
    hint.textContent = "";
    stage.append(h("div", { class: "sv-drum", text: "🏆 최종 순위 발표!" }));
    sfx.drumroll(2);
    await sleep(2100);
    track.classList.add("hide");
    // 결승선 통과 순서 → 아직 달리는 모둠은 앞선 위치 순. 같은 위치는 같은 등수
    const key = (r: Runner) => (r.finishedAt ? 1000 - r.finishedAt : r.pos);
    const ranked = runners.slice().sort((a, b) => key(b) - key(a));
    const placeOf = (r: Runner) => 1 + runners.filter((x) => key(x) > key(r)).length;
    await showPodium(
      stage,
      ranked.map((r) => ({
        name: r.name,
        icon: r.icon,
        color: r.color,
        note: r.finishedAt ? "🏁 골인" : `${r.pos}칸`,
        place: placeOf(r),
      })),
      exit,
    );
    busy = false;
  }

  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      if (phase === "question") void reveal();
      else if (phase === "reveal") void go();
      else if (phase === "explain") void next();
    } else if (/^Digit[1-8]$/.test(e.code) && phase === "reveal") {
      const r = runners[Number(e.code.slice(5)) - 1];
      if (r && !r.finishedAt) toggleWrong(r);
    }
  }

  function exit() {
    clearInterval(timerId);
    window.removeEventListener("keydown", onKey);
    onExit();
  }

  window.addEventListener("keydown", onKey);
  buildTrack();
  showQuestion();
  banner("🏁 모둠 레이스 출발!", "gold", 1400);
  sfx.fever();
}
