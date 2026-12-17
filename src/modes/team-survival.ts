// 모둠 서바이벌: 선생님 화면 하나로 진행. 모둠은 O/X 카드(또는 보기 번호)를 들고,
// 선생님이 정답을 공개한 뒤 틀린 모둠을 누른다. 서버·학생 기기가 필요 없어 200명도 비용 0.
import type { Question, Quiz } from "../engine/quiz-schema";
import { banner, burstAt, celebrate, countUp, flash, floatText, pop, sfx, shake } from "../fx";
import { clear, h, shuffle, sleep } from "../ui";
import { explainView, questionView as sharedQuestionView, showPodium, TEAM_COLORS, TEAM_ICONS, type Tag } from "./common/teacher-screen";

export interface SurvivalSettings {
  teamCount: number; // 2~8
  hearts: number; // 1~5
  seconds: number; // 0이면 시간 제한 없음
  shuffleQuestions: boolean;
}

interface Team {
  idx: number;
  name: string;
  icon: string;
  color: string;
  score: number;
  hearts: number;
  combo: number;
  ghost: boolean; // 하트를 다 잃음 → 유령으로 계속 참여, 부활 찬스에서 살아남
  wrong: boolean; // 이번 문제에서 틀렸다고 표시됨
  el?: HTMLElement;
}

const ICONS = TEAM_ICONS;
const COLORS = TEAM_COLORS;

const BASE_POINTS = 100;
const GHOST_POINTS = 50;
const FEVER_COMBO = 5;
const SURVIVOR_BONUS = 300;

type Phase = "question" | "reveal" | "explain" | "end";

export function startTeamSurvival(root: HTMLElement, quiz: Quiz, settings: SurvivalSettings, onExit: () => void) {
  const questions = settings.shuffleQuestions ? shuffle(quiz.questions) : quiz.questions.slice();
  const teams: Team[] = Array.from({ length: settings.teamCount }, (_, i) => ({
    idx: i,
    name: `${i + 1}모둠`,
    icon: ICONS[i % ICONS.length],
    color: COLORS[i % COLORS.length],
    score: 0,
    hearts: settings.hearts,
    combo: 0,
    ghost: false,
    wrong: false,
  }));

  let qi = 0;
  let phase: Phase = "question";
  let timerId = 0;
  let busy = false; // 연출 중에는 키 입력을 막는다

  clear(root);
  const screen = h("div", { class: "survival" });
  const top = h("div", { class: "sv-top" });
  const stage = h("div", { class: "sv-stage" });
  const teamGrid = h("div", { class: "sv-teams" });
  const hint = h("div", { class: "sv-hint" });
  screen.append(top, stage, teamGrid, hint);
  root.append(screen);

  const isRevivalChance = () => qi % 3 === 2 && teams.some((t) => t.ghost);
  const isBoxRound = () => qi % 4 === 3;

  function renderTop() {
    clear(top);
    top.append(
      h("div", { class: "sv-title", text: quiz.title }),
      h("div", { class: "sv-progress" },
        h("span", { text: `${qi + 1}` }),
        h("small", { text: ` / ${questions.length}` }),
      ),
      h("button", { class: "ghost-btn", text: "그만하기", on: { click: () => confirm("게임을 그만할까요?") && exit() } }),
    );
  }

  function rankOf(t: Team) {
    const sorted = teams.slice().sort((a, b) => b.score - a.score);
    const pos = sorted.findIndex((x) => x.score === t.score);
    return t.score > 0 ? pos + 1 : 0;
  }

  function renderTeams() {
    clear(teamGrid);
    teamGrid.style.setProperty("--cols", String(Math.min(teams.length, 4)));
    for (const t of teams) {
      const rank = rankOf(t);
      const hearts = h("div", { class: "sv-hearts" });
      for (let i = 0; i < settings.hearts; i++) {
        hearts.append(h("span", { class: i < t.hearts ? "heart" : "heart lost", text: i < t.hearts ? "❤" : "🖤" }));
      }
      const card = h(
        "button",
        {
          class: `sv-team${t.ghost ? " ghost" : ""}${t.wrong ? " wrong" : ""}${t.combo >= FEVER_COMBO ? " fever" : t.combo >= 3 ? " hot" : ""}`,
          attrs: { "aria-pressed": String(t.wrong), "aria-label": `${t.name} ${t.wrong ? "틀림" : "맞음"}` },
          on: {
            click: (e) => {
              // 초점을 남기면 다음 스페이스가 이 카드를 또 눌러 버린다
              (e.currentTarget as HTMLElement).blur();
              toggleWrong(t);
            },
          },
        },
        rank >= 1 && rank <= 3 ? h("div", { class: `sv-rank r${rank}`, text: rank === 1 ? "👑" : String(rank) }) : null,
        h("div", { class: "sv-key", text: String(t.idx + 1) }),
        h("div", { class: "sv-icon", text: t.ghost ? "👻" : t.icon }),
        h("div", { class: "sv-name", text: t.name }),
        hearts,
        h("div", { class: "sv-score", text: t.score.toLocaleString("ko-KR") }),
        t.combo >= 2 ? h("div", { class: "sv-combo", text: `🔥 ${t.combo}연속` }) : null,
        phase === "reveal" ? h("div", { class: "sv-mark", text: t.wrong ? "✗ 틀림" : "✓ 맞음" }) : null,
      );
      card.style.setProperty("--team", t.color);
      t.el = card;
      teamGrid.append(card);
    }
  }

  function questionView(q: Question, showAnswer: boolean) {
    const tags: Tag[] = [];
    if (isRevivalChance()) tags.push({ kind: "revive", text: "💖 부활 찬스! 유령 모둠이 맞히면 살아나요" });
    if (isBoxRound()) tags.push({ kind: "box", text: "🎁 보너스 상자 라운드" });
    return sharedQuestionView(q, showAnswer, tags);
  }

  function showQuestion() {
    phase = "question";
    for (const t of teams) t.wrong = false;
    renderTop();
    renderTeams();
    clear(stage);
    const q = questions[qi];
    const view = questionView(q, false);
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
          sfx.tickUrgent();
          pop(ring);
        } else if (left > 0) sfx.tick();
        if (left <= 0) {
          clearInterval(timerId);
          void reveal();
        }
      }, 1000);
    }
    hint.textContent = settings.seconds > 0 ? "스페이스: 바로 정답 공개" : "스페이스: 정답 공개";
  }

  async function reveal() {
    if (phase !== "question" || busy) return;
    busy = true;
    clearInterval(timerId);
    top.querySelector(".sv-timer")?.remove();
    screen.classList.remove("danger");
    phase = "reveal";
    const q = questions[qi];
    sfx.drumroll(0.9);
    clear(stage);
    stage.append(h("div", { class: "sv-drum", text: "두구두구두구…" }));
    await sleep(950);
    clear(stage);
    const view = questionView(q, true);
    stage.append(view);
    sfx.reveal();
    flash("rgba(255,255,255,0.35)");
    const right = view.querySelector<HTMLElement>(".right");
    if (right) {
      pop(right);
      burstAt(right, { count: 90, speed: 12 });
    }
    renderTeams();
    hint.textContent = "틀린 모둠을 누르세요 (숫자키 1~8) → 스페이스: 결과 보기";
    busy = false;
  }

  function toggleWrong(t: Team) {
    if (phase !== "reveal" || busy) return;
    t.wrong = !t.wrong;
    sfx.click();
    renderTeams();
    if (t.wrong && t.el) shake(t.el, 1);
  }

  async function applyResult() {
    if (phase !== "reveal" || busy) return;
    busy = true;
    hint.textContent = "";
    const q = questions[qi];
    const revival = isRevivalChance();
    const boxRound = isBoxRound();

    // 살아 있는 모둠이 모두 틀리면 이번 문제는 봐준다 (한 번에 전멸 방지)
    const alive = teams.filter((t) => !t.ghost);
    const mercy = alive.length > 0 && alive.every((t) => t.wrong);
    if (mercy) {
      banner("😮 전원 오답! 이번엔 봐줄게요", "blue", 1700);
      sfx.wrong();
      for (const t of teams) t.combo = 0;
      await sleep(1500);
    }

    const before = new Map(teams.map((t) => [t, t.score]));
    let anyFever = false;
    const newlyDead: Team[] = [];
    const revived: Team[] = [];

    for (const t of teams) {
      if (!t.wrong) {
        if (t.ghost) {
          t.score += GHOST_POINTS;
          if (revival) {
            t.ghost = false;
            t.hearts = 1;
            t.combo = 0;
            t.score += BASE_POINTS;
            revived.push(t);
          }
        } else {
          t.combo += 1;
          const fever = t.combo >= FEVER_COMBO;
          if (fever && t.combo === FEVER_COMBO) anyFever = true;
          const pts = (BASE_POINTS + Math.min(t.combo - 1, 5) * 20) * (fever ? 2 : 1);
          t.score += pts;
        }
      } else if (!mercy && !t.ghost) {
        t.combo = 0;
        t.hearts -= 1;
        if (t.hearts <= 0) {
          t.ghost = true;
          newlyDead.push(t);
        }
      }
    }

    // 🎁 보너스 상자: 이번에 맞힌 모둠 가운데 점수가 가장 낮은 모둠이 연다 (역전 장치)
    let boxTeam: Team | null = null;
    let boxPrize = "";
    if (boxRound) {
      const candidates = teams.filter((t) => !t.wrong && !t.ghost).sort((a, b) => a.score - b.score);
      boxTeam = candidates[0] ?? null;
      if (boxTeam) {
        const roll = Math.random();
        if (roll < 0.3 && boxTeam.hearts < settings.hearts) {
          boxTeam.hearts += 1;
          boxPrize = "❤ 하트 +1";
        } else {
          const pts = [150, 250, 400][(Math.random() * 3) | 0];
          boxTeam.score += pts;
          boxPrize = `💰 +${pts}점`;
        }
      }
    }

    renderTeams();

    // 연출: 맞힌 모둠 폭죽·점수, 틀린 모둠 흔들림
    let anyCorrect = false;
    for (const t of teams) {
      if (!t.el) continue;
      const gained = t.score - (before.get(t) ?? 0);
      const scoreEl = t.el.querySelector<HTMLElement>(".sv-score");
      if (scoreEl && gained > 0) countUp(scoreEl, before.get(t) ?? 0, t.score);
      if (!t.wrong) {
        anyCorrect = true;
        if (gained > 0) floatText(t.el, `+${gained}`, t.combo >= FEVER_COMBO ? "#ff6b3d" : "#ffd23f");
        burstAt(t.el, { count: t.combo >= FEVER_COMBO ? 110 : 45, colors: [t.color, "#ffffff", "#ffd23f"], speed: 8 });
        if (t.combo >= 3 && !t.ghost) {
          await sleep(120);
          floatText(t.el, `COMBO x${t.combo}`, "#ff3d7f", true);
          sfx.combo(t.combo);
        }
      } else if (!mercy) {
        shake(t.el, t.ghost ? 3 : 2);
      }
    }
    if (anyCorrect) sfx.correct();
    if (!mercy && teams.some((t) => t.wrong && !t.ghost)) setTimeout(() => sfx.wrong(), 150);
    if (!mercy && teams.some((t) => t.wrong)) shake(screen, 1);

    await sleep(900);
    if (anyFever) {
      sfx.fever();
      flash("rgba(255,107,61,0.4)");
      banner("🔥 FEVER! 점수 2배", "fire", 1600);
      celebrate(0.7);
      await sleep(1500);
    }
    for (const t of newlyDead) {
      sfx.eliminated();
      banner(`👻 ${t.name} 유령이 되었어요… 부활 찬스를 노려요!`, "ghost", 1600);
      await sleep(1500);
    }
    for (const t of revived) {
      sfx.revive();
      banner(`💖 ${t.name} 부활!`, "gold", 1500);
      if (t.el) burstAt(t.el, { count: 160, colors: ["#ff3d7f", "#ffffff", "#ffd23f"], speed: 14 });
      await sleep(1400);
    }
    if (boxTeam && boxTeam.el) {
      sfx.box();
      banner(`🎁 ${boxTeam.name} 보너스 상자! ${boxPrize}`, "gold", 1800);
      burstAt(boxTeam.el, { count: 140, speed: 13 });
      await sleep(1700);
    }

    showExplain(q);
    busy = false;
  }

  function showExplain(q: Question) {
    phase = "explain";
    clear(stage);
    stage.append(explainView(q));
    hint.textContent = qi + 1 < questions.length ? "스페이스: 다음 문제" : "스페이스: 최종 결과 발표";
  }

  async function next() {
    if (phase !== "explain" || busy) return;
    qi++;
    if (qi >= questions.length) await finish();
    else showQuestion();
  }

  async function finish() {
    phase = "end";
    busy = true;
    for (const t of teams) if (!t.ghost) t.score += SURVIVOR_BONUS;
    renderTeams();
    clear(stage);
    teamGrid.classList.add("hide");
    hint.textContent = "";
    stage.append(h("div", { class: "sv-drum", text: "🏆 최종 결과 발표! 생존 모둠 +300" }));
    sfx.drumroll(2.2);
    await sleep(2300);

    const ranked = teams.slice().sort((a, b) => b.score - a.score);
    // 같은 점수는 같은 등수 (1 + 나보다 점수가 높은 모둠 수)
    const placeOf = (t: Team) => 1 + teams.filter((x) => x.score > t.score).length;
    await showPodium(
      stage,
      ranked.map((t) => ({ name: t.name, icon: t.ghost ? "👻" : t.icon, color: t.color, value: t.score, place: placeOf(t) })),
      exit,
    );
    busy = false;
  }

  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === "Space" || e.code === "Enter") {
      e.preventDefault();
      if (phase === "question") void reveal();
      else if (phase === "reveal") void applyResult();
      else if (phase === "explain") void next();
    } else if (/^Digit[1-8]$/.test(e.code) && phase === "reveal") {
      const t = teams[Number(e.code.slice(5)) - 1];
      if (t) toggleWrong(t);
    }
  }

  function exit() {
    clearInterval(timerId);
    window.removeEventListener("keydown", onKey);
    onExit();
  }

  window.addEventListener("keydown", onKey);
  showQuestion();
  banner("⚔ 모둠 서바이벌 시작!", "gold", 1400);
  sfx.fever();
}
