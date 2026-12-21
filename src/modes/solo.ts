// 혼자 풀기: 학생이 자기 기기에서 링크로 들어와 푼다. 서버가 없다(정적 파일만) → 몇 명이 들어와도 비용 0.
// 점수·보석 모으기는 그 기기 브라우저에만 남는다.
import { isCorrect, type Question, type Quiz } from "../engine/quiz-schema";
import { banner, burstAt, celebrate, confettiRain, countUp, flash, floatText, pop, sfx, shake } from "../fx";
import { reportBadge, type Reporter } from "../results/report-ui";
import { clear, h, shuffle, sleep } from "../ui";

const SECONDS = 20;
const BASE = 100;
const SPEED_MAX = 50;
const BOX_EVERY = 3; // 연속 정답 3개마다 보물 상자

const GEMS = [
  { id: "ruby", icon: "❤️‍🔥", name: "불꽃 루비" },
  { id: "sapphire", icon: "💎", name: "푸른 다이아" },
  { id: "emerald", icon: "🍀", name: "행운 클로버" },
  { id: "star", icon: "🌟", name: "반짝 별" },
  { id: "crown", icon: "👑", name: "황금 왕관" },
  { id: "rocket", icon: "🚀", name: "로켓" },
  { id: "dragon", icon: "🐉", name: "전설의 용" }, // 가장 드묾
];
const GEM_KEY = "qb-gems";

function loadGems(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(GEM_KEY) ?? "{}");
    return typeof v === "object" && v !== null ? v : {};
  } catch {
    return {};
  }
}
function addGem(id: string) {
  const g = loadGems();
  g[id] = (g[id] ?? 0) + 1;
  localStorage.setItem(GEM_KEY, JSON.stringify(g));
}
function rollGem() {
  return Math.random() < 0.06 ? GEMS[GEMS.length - 1] : GEMS[(Math.random() * (GEMS.length - 1)) | 0];
}

export function startSolo(
  root: HTMLElement,
  quiz: Quiz,
  opts: { onExit?: () => void; retryOf?: Question[]; reporter?: Reporter } = {},
) {
  const runStarted = performance.now();
  const questions = shuffle(opts.retryOf ?? quiz.questions);
  let qi = 0;
  let score = 0;
  let combo = 0;
  let bestCombo = 0;
  let locked = false;
  let timerId = 0;
  const wrong: Question[] = [];
  const gemsThisRun: string[] = [];

  clear(root);
  const screen = h("div", { class: "solo" });
  const bar = h("div", { class: "so-bar" });
  const timeBar = h("div", { class: "so-time" }, h("div", { class: "so-time-fill" }));
  const stage = h("div", { class: "so-stage" });
  screen.append(bar, timeBar, stage);
  root.append(screen);

  const scoreEl = h("b", { class: "so-score", text: "0" });
  const comboEl = h("span", { class: "so-combo" });
  const progEl = h("span", { class: "so-prog" });
  bar.append(
    h("div", { class: "so-title", text: opts.retryOf ? `🔁 ${quiz.title} · 틀린 문제` : quiz.title }),
    progEl,
    comboEl,
    h("div", { class: "so-scorebox" }, h("small", { text: "점수" }), scoreEl),
  );
  // 미리 풀기(선생님)처럼 나갈 곳이 있으면 풀다가도 나갈 수 있게
  let left = false;
  if (opts.onExit) {
    const onExit = opts.onExit;
    bar.prepend(h("button", { class: "ghost-btn so-leave", text: "✕", attrs: { "aria-label": "나가기" }, on: { click: () => {
      left = true;
      clearInterval(timerId);
      window.removeEventListener("keydown", onKey);
      onExit();
    } } }));
  }

  function setScore(add: number) {
    const from = score;
    score += add;
    countUp(scoreEl, from, score, 600);
    pop(scoreEl);
  }

  function renderCombo() {
    comboEl.textContent = combo >= 2 ? `🔥 ${combo}연속` : "";
    comboEl.className = `so-combo${combo >= 5 ? " fever" : combo >= 3 ? " hot" : ""}`;
    screen.classList.toggle("fever", combo >= 5);
  }

  function show() {
    if (left) return;
    locked = false;
    const q = questions[qi];
    progEl.textContent = `${qi + 1} / ${questions.length}`;
    clear(stage);
    screen.scrollTop = 0;
    window.scrollTo(0, 0);
    stage.classList.remove("explaining");

    const card = h("div", { class: "so-card enter" }, h("div", { class: "so-q", text: q.question }));
    stage.append(card);

    if (q.type === "ox") {
      const row = h("div", { class: "so-ox" });
      ([true, false] as const).forEach((v) => {
        const b = h("button", { class: `so-oxbtn ${v ? "o" : "x"}`, text: v ? "O" : "X", attrs: { "data-v": v ? "o" : "x" } });
        b.addEventListener("click", () => void answer(v, b));
        row.append(b);
      });
      card.append(row);
    } else if (q.type === "choice") {
      const list = h("div", { class: "so-choices" });
      q.choices.forEach((c, i) => {
        const b = h("button", { class: `choice c${i}` }, h("b", { text: String(i + 1) }), h("span", { text: c }));
        b.addEventListener("click", () => void answer(i, b));
        list.append(b);
      });
      card.append(list);
    } else {
      const input = h("input", { class: "so-input", attrs: { type: "text", placeholder: "정답을 쓰세요", maxlength: "60", autocomplete: "off" } });
      const go = h("button", { class: "big-btn", text: "확인" });
      const submit = () => {
        if (input.value.trim()) void answer(input.value, go);
      };
      go.addEventListener("click", submit);
      input.addEventListener("keydown", (e) => e.key === "Enter" && submit());
      // 화면 키보드가 올라오면 입력 칸이 가려지지 않게 보이는 곳으로
      input.addEventListener("focus", () => setTimeout(() => input.scrollIntoView({ block: "center", behavior: "smooth" }), 350));
      card.append(h("div", { class: "so-short" }, input, go));
      setTimeout(() => input.focus(), 50);
    }
    startTimer();
  }

  let started = 0;
  function startTimer() {
    clearInterval(timerId);
    started = performance.now();
    const fill = timeBar.firstElementChild as HTMLElement;
    timeBar.style.visibility = "";
    fill.style.transition = "none";
    fill.style.width = "100%";
    void fill.offsetWidth;
    fill.style.transition = `width ${SECONDS}s linear`;
    fill.style.width = "0%";
    timeBar.classList.remove("urgent");
    let lastSec = SECONDS;
    timerId = window.setInterval(() => {
      const left = SECONDS - (performance.now() - started) / 1000;
      if (left <= 5) timeBar.classList.add("urgent");
      if (left <= 5 && Math.ceil(left) !== lastSec && left > 0) {
        lastSec = Math.ceil(left);
        sfx.tick();
      }
      if (left <= 0) {
        clearInterval(timerId);
        void answer(null, null);
      }
    }, 200);
  }

  async function answer(given: boolean | number | string | null, btn: HTMLElement | null) {
    if (locked) return;
    locked = true;
    clearInterval(timerId);
    const q = questions[qi];
    const elapsed = (performance.now() - started) / 1000;
    const ok = given !== null && isCorrect(q, given);
    const card = stage.querySelector<HTMLElement>(".so-card")!;
    markAnswer(card, q, given);

    if (ok) {
      combo++;
      bestCombo = Math.max(bestCombo, combo);
      const speed = Math.round(SPEED_MAX * Math.max(0, 1 - elapsed / SECONDS));
      const mult = combo >= 5 ? 2 : 1;
      const pts = (BASE + speed + Math.min(combo - 1, 5) * 10) * mult;
      setScore(pts);
      renderCombo();
      sfx.correct();
      if (btn) {
        burstAt(btn, { count: combo >= 5 ? 120 : 60, speed: 10 });
        floatText(btn, `+${pts}`, mult > 1 ? "#ff6b3d" : "#ffd23f");
      }
      if (combo === 5) {
        await sleep(300);
        sfx.fever();
        flash("rgba(255,107,61,0.35)");
        banner("🔥 FEVER! 점수 2배", "fire", 1400);
      } else if (combo >= 3) {
        sfx.combo(combo);
      }
      await sleep(900);
      if (combo % BOX_EVERY === 0) await treasureBox();
      next();
    } else {
      combo = 0;
      renderCombo();
      wrong.push(q);
      sfx.wrong();
      shake(card, 2);
      if (given === null) banner("⏰ 시간 끝!", "blue", 1100);
      await sleep(700);
      showExplain(q);
    }
  }

  function markAnswer(card: HTMLElement, q: Question, given: boolean | number | string | null) {
    card.querySelectorAll("button, input").forEach((b) => b.setAttribute("disabled", ""));
    if (q.type === "ox") {
      card.querySelectorAll<HTMLElement>(".so-oxbtn").forEach((b) => {
        const v = b.dataset.v === "o";
        b.classList.add(v === q.answer ? "right" : v === given ? "picked-wrong" : "dim");
      });
    } else if (q.type === "choice") {
      card.querySelectorAll<HTMLElement>(".choice").forEach((b, i) => {
        b.classList.add(i === q.answer ? "right" : i === given ? "picked-wrong" : "dim");
      });
    }
  }

  function showExplain(q: Question) {
    const answerText =
      q.type === "ox" ? (q.answer ? "O" : "X") : q.type === "choice" ? `${q.answer + 1}번 ${q.choices[q.answer]}` : q.answer.join(" / ");
    const nextBtn = h("button", { class: "big-btn", text: qi + 1 < questions.length ? "다음 문제 ▶" : "결과 보기 🏆" });
    nextBtn.addEventListener("click", () => next(), { once: true });
    stage.classList.add("explaining");
    const box = h("div", { class: "sv-explain so-explain" },
        h("div", { class: "ex-label", text: "📖 괜찮아요, 다시 보면 돼요" }),
        h("div", { class: "ex-a", text: `정답: ${answerText}` }),
        q.explanation ? h("div", { class: "ex-body", text: q.explanation }) : null,
        q.video_time ? h("div", { class: "ex-video", text: `🎬 영상 ${q.video_time} 장면` }) : null,
        nextBtn,
    );
    stage.append(box);
    nextBtn.focus({ preventScroll: true });
    // 화면이 작아 넘치면 해설과 [다음 문제]가 보이도록
    box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  async function treasureBox() {
    const gem = rollGem();
    timeBar.style.visibility = "hidden";
    clear(stage);
    screen.scrollTop = 0;
    window.scrollTo(0, 0);
    const box = h("button", { class: "so-box", attrs: { "aria-label": "보물 상자 열기" }, text: "🎁" });
    const wrap = h("div", { class: "so-boxwrap" }, h("div", { class: "so-boxtitle", text: `${combo}연속 정답! 보물 상자를 눌러 열어요` }), box);
    stage.append(wrap);
    sfx.box();
    await new Promise<void>((resolve) => {
      let taps = 0;
      let opened = false;
      const open = async () => {
        if (opened) return; // 열린 뒤 더 누르면 보석·점수가 겹쳐 들어가지 않게
        taps++;
        sfx.click();
        shake(box, taps);
        if (taps < 3) return; // 세 번 두드려야 열린다 (기대감)
        opened = true;
        box.setAttribute("disabled", "");
        box.classList.add("open");
        box.textContent = gem.icon;
        addGem(gem.id);
        gemsThisRun.push(gem.id);
        const bonus = gem.id === "dragon" ? 500 : 150;
        setScore(bonus);
        flash(gem.id === "dragon" ? "rgba(255,210,63,0.5)" : "rgba(255,255,255,0.35)");
        burstAt(box, { count: gem.id === "dragon" ? 260 : 140, speed: 14 });
        if (gem.id === "dragon") {
          sfx.fanfare();
          celebrate(1);
        } else sfx.revive();
        wrap.append(h("div", { class: "so-gemname", text: `${gem.name} 획득! +${bonus}점` }));
        await sleep(1600);
        resolve();
      };
      box.addEventListener("click", () => void open());
    });
  }

  function next() {
    qi++;
    if (qi >= questions.length) void finish();
    else show();
  }

  async function finish() {
    if (left) return;
    clearInterval(timerId);
    window.removeEventListener("keydown", onKey);
    screen.classList.remove("fever");
    timeBar.remove();
    const correct = questions.length - wrong.length;
    const rate = correct / questions.length;
    const stars = rate >= 0.9 ? 3 : rate >= 0.7 ? 2 : rate >= 0.4 ? 1 : 0;
    clear(stage);
    screen.scrollTop = 0;
    window.scrollTo(0, 0);
    const starRow = h("div", { class: "so-stars" });
    for (let i = 0; i < 3; i++) starRow.append(h("span", { class: "so-star", text: "★" }));
    const finalScore = h("div", { class: "so-final", text: "0" });
    const all = loadGems();
    const gemShelf = h("div", { class: "so-shelf" });
    for (const g of GEMS) {
      const n = all[g.id] ?? 0;
      gemShelf.append(
        h("div", { class: `so-gem${n ? "" : " locked"}${gemsThisRun.includes(g.id) ? " new" : ""}`, attrs: { title: g.name } },
          h("span", { text: n ? g.icon : "❔" }),
          h("small", { text: n ? `×${n}` : "" }),
        ),
      );
    }
    const buttons = h("div", { class: "so-btns" });
    if (wrong.length > 0) {
      buttons.append(h("button", { class: "big-btn", text: `🔁 틀린 ${wrong.length}문제 다시 풀기`, on: { click: () => startSolo(root, quiz, { ...opts, retryOf: wrong.slice() }) } }));
    }
    buttons.append(h("button", { class: "ghost-btn", text: "처음부터 다시", on: { click: () => startSolo(root, quiz, { onExit: opts.onExit, reporter: opts.reporter }) } }));
    if (opts.onExit) buttons.append(h("button", { class: "ghost-btn", text: "나가기", on: { click: opts.onExit } }));

    // 선생님 시트로 보내기: 처음부터 푼 판만(틀린 문제 다시 풀기는 연습이라 보내지 않는다)
    const report =
      opts.reporter && !opts.retryOf
        ? reportBadge(opts.reporter, {
            quiz: quiz.title,
            mode: "solo",
            score,
            correct,
            total: questions.length,
            mistakes: wrong.length,
            stars,
            seconds: Math.round((performance.now() - runStarted) / 1000),
            wrong: wrong.map((q) => q.question.slice(0, 30)).join(" / ").slice(0, 200),
          })
        : null;

    stage.append(
      h("div", { class: "so-result" },
        h("div", { class: "so-rtitle", text: stars === 3 ? "완벽해요! 🎉" : stars === 2 ? "아주 잘했어요! 👏" : stars === 1 ? "좋아요, 조금만 더! 💪" : "다시 도전해 봐요! 🔥" }),
        starRow,
        finalScore,
        h("div", { class: "so-stats" },
          h("span", { text: `✅ ${correct} / ${questions.length}` }),
          h("span", { text: `🔥 최고 ${bestCombo}연속` }),
          h("span", { text: `💎 이번에 ${gemsThisRun.length}개` }),
        ),
        h("div", { class: "so-shelftitle", text: "내 보석 모음 (이 기기에 저장돼요)" }),
        gemShelf,
        buttons,
        report,
      ),
    );
    sfx.drumroll(1);
    await sleep(1000);
    countUp(finalScore, 0, score, 1200);
    const starEls = starRow.querySelectorAll<HTMLElement>(".so-star");
    for (let i = 0; i < stars; i++) {
      await sleep(450);
      starEls[i].classList.add("on");
      sfx.combo(i * 2 + 2);
      burstAt(starEls[i], { count: 50, colors: ["#ffd23f", "#ffffff", "#ffb02e"] });
    }
    if (stars === 3) {
      await sleep(300);
      sfx.fanfare();
      celebrate(1.2);
      confettiRain(5);
    } else if (stars >= 1) {
      sfx.correct();
    }
  }

  function onKey(e: KeyboardEvent) {
    // 버튼에 초점이 있으면 브라우저가 Enter/Space로 그 버튼을 누르므로 여기서는 두 번 처리하지 않는다
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) return;
    const q = questions[qi];
    if (!q || locked) {
      if ((e.code === "Space" || e.code === "Enter") && stage.querySelector(".so-explain")) {
        e.preventDefault();
        next();
      }
      return;
    }
    if (q.type === "ox" && (e.key === "o" || e.key === "O" || e.key === "x" || e.key === "X")) {
      const v = e.key.toLowerCase() === "o";
      void answer(v, stage.querySelector<HTMLElement>(`.so-oxbtn.${v ? "o" : "x"}`));
    } else if (q.type === "choice" && /^Digit[1-5]$/.test(e.code)) {
      const i = Number(e.code.slice(5)) - 1;
      if (i < q.choices.length) void answer(i, stage.querySelectorAll<HTMLElement>(".choice")[i]);
    }
  }

  window.addEventListener("keydown", onKey);
  renderCombo();
  show();
}
