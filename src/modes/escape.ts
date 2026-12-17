// 방탈출: 학생 기기(태블릿 가로가 기본)에서 링크로 푼다. 서버 없음.
// 문제를 방 1~3개로 나누고, 맞힐 때마다 자물쇠 번호가 한 자리씩 드러난다. 방의 번호가 다 모이면 문이 열린다.
// 틀리면 시간이 줄고 영상 장면 단서가 나오며, 같은 문제를 다시 풀 수 있다(막혀서 끝나는 일이 없다).
import { isCorrect, type Question, type Quiz } from "../engine/quiz-schema";
import { banner, burstAt, celebrate, confettiRain, countUp, flash, floatText, pop, sfx, shake } from "../fx";
import { reportBadge, type Reporter } from "../results/report-ui";
import { clear, h, shuffle, sleep } from "../ui";

const SECONDS_PER_QUESTION = 45;
const MIN_SECONDS = 120;
const PENALTY = 10;

const THEMES = [
  { name: "수상한 실험실", icon: "🧪", wall: "#173a4a", accent: "#3dffb5", item: "🔑" },
  { name: "비밀 서재", icon: "📚", wall: "#3a2416", accent: "#ffb02e", item: "📜" },
  { name: "황금 금고", icon: "💰", wall: "#3a1036", accent: "#ffd23f", item: "💎" },
];

interface Room {
  theme: (typeof THEMES)[number];
  questions: Question[];
  code: string[]; // 문제 수만큼 숫자
  solved: boolean[];
}

function splitRooms(qs: Question[]): Room[] {
  const n = qs.length;
  const roomCount = n >= 9 ? 3 : n >= 5 ? 2 : 1;
  const rooms: Room[] = [];
  let start = 0;
  for (let r = 0; r < roomCount; r++) {
    const size = Math.floor(n / roomCount) + (r < n % roomCount ? 1 : 0);
    const part = qs.slice(start, start + size);
    start += size;
    rooms.push({
      theme: THEMES[r],
      questions: part,
      code: part.map(() => String((Math.random() * 10) | 0)),
      solved: part.map(() => false),
    });
  }
  return rooms;
}

export function startEscape(root: HTMLElement, quiz: Quiz, opts: { onExit?: () => void; reporter?: Reporter } = {}) {
  let runStarted = 0;
  const missed = new Set<Question>(); // 한 번이라도 틀린 문제
  const rooms = splitRooms(shuffle(quiz.questions));
  const total = quiz.questions.length;
  let ri = 0; // 지금 방
  let qi = 0; // 방 안의 문제
  let mistakes = 0;
  let timeLeft = Math.max(MIN_SECONDS, total * SECONDS_PER_QUESTION);
  let overtime = false;
  let timerId = 0;
  let locked = false;
  let finished = false;

  clear(root);
  const screen = h("div", { class: "escape" });
  const hud = h("div", { class: "es-hud" });
  const scene = h("div", { class: "es-scene" });
  const panel = h("div", { class: "es-panel" });
  screen.append(hud, scene, panel);
  root.append(screen);

  const clock = h("div", { class: "es-clock" });
  const roomLabel = h("div", { class: "es-roomlabel" });
  hud.append(roomLabel, clock);

  function fmt(s: number) {
    const m = Math.floor(Math.max(0, s) / 60);
    return `${m}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;
  }

  function renderClock() {
    if (overtime) {
      clock.textContent = "⏳ 연장전";
      clock.className = "es-clock over";
      return;
    }
    clock.textContent = `⏱ ${fmt(timeLeft)}`;
    clock.className = `es-clock${timeLeft <= 30 ? " danger" : timeLeft <= 60 ? " warn" : ""}`;
  }

  function startClock() {
    clearInterval(timerId);
    timerId = window.setInterval(() => {
      if (finished || overtime) return;
      timeLeft--;
      renderClock();
      if (timeLeft <= 30 && timeLeft > 0) {
        screen.classList.add("danger");
        if (timeLeft % 2 === 0) sfx.heartbeat();
      }
      if (timeLeft <= 0) {
        overtime = true;
        screen.classList.remove("danger");
        renderClock();
        sfx.eliminated();
        banner("⏰ 시간 초과! 연장전으로 끝까지 풀어요", "ghost", 2000);
      }
    }, 1000);
  }

  /** 왼쪽: 방 그림(문·자물쇠·번호 칸·모은 물건) */
  function renderScene(open = false) {
    const room = rooms[ri];
    clear(scene);
    scene.style.setProperty("--wall", room.theme.wall);
    scene.style.setProperty("--accent", room.theme.accent);
    roomLabel.textContent = `${room.theme.icon} 방 ${ri + 1}/${rooms.length} · ${room.theme.name}`;

    const slots = h("div", { class: "es-code" });
    room.code.forEach((d, i) => slots.append(h("div", { class: `es-digit${room.solved[i] ? " on" : ""}${i === qi && !open ? " now" : ""}`, text: room.solved[i] ? d : "?" })));
    const lock = h("div", { class: `es-lock${open ? " open" : ""}`, text: open ? "🔓" : "🔒" });
    const door = h("div", { class: `es-door${open ? " open" : ""}` },
      h("div", { class: "es-door-panel" }, h("div", { class: "es-knob" })),
      h("div", { class: "es-beyond", text: ri + 1 < rooms.length ? "➡" : "🌅" }),
    );
    const items = h("div", { class: "es-items" });
    rooms.forEach((r, i) => {
      const got = i < ri || (i === ri && open);
      items.append(h("span", { class: got ? "got" : "", text: got ? r.theme.item : "▫" }));
    });
    scene.append(
      h("div", { class: "es-roomicon", text: room.theme.icon }),
      door,
      h("div", { class: "es-lockrow" }, lock, slots),
      h("div", { class: "es-itemrow" }, h("small", { text: "모은 열쇠" }), items),
    );
  }

  /** 오른쪽: 지금 문제 */
  function renderQuestion() {
    locked = false;
    const q = rooms[ri].questions[qi];
    clear(panel);
    window.scrollTo(0, 0);
    const card = h("div", { class: "es-card enter" },
      h("div", { class: "es-qno", text: `🔐 자물쇠 ${qi + 1}번째 칸` }),
      h("div", { class: "es-q", text: q.question }),
    );
    const feedback = h("div", { class: "es-feedback" });
    if (q.type === "ox") {
      const row = h("div", { class: "so-ox es-ox" });
      ([true, false] as const).forEach((v) => {
        const b = h("button", { class: `so-oxbtn ${v ? "o" : "x"}`, text: v ? "O" : "X" });
        b.addEventListener("click", () => void answer(v, b, feedback));
        row.append(b);
      });
      card.append(row);
    } else if (q.type === "choice") {
      const list = h("div", { class: "so-choices es-choices" });
      q.choices.forEach((c, i) => {
        const b = h("button", { class: `choice c${i}` }, h("b", { text: String(i + 1) }), h("span", { text: c }));
        b.addEventListener("click", () => void answer(i, b, feedback));
        list.append(b);
      });
      card.append(list);
    } else {
      const input = h("input", { class: "so-input", attrs: { type: "text", placeholder: "정답을 쓰세요", maxlength: "60", autocomplete: "off" } });
      const go = h("button", { class: "big-btn", text: "확인" });
      const submit = () => {
        if (input.value.trim()) void answer(input.value, go, feedback, input);
      };
      go.addEventListener("click", submit);
      input.addEventListener("keydown", (e) => e.key === "Enter" && submit());
      card.append(h("div", { class: "so-short" }, input, go));
      setTimeout(() => input.focus(), 50);
    }
    card.append(feedback);
    panel.append(card);
  }

  async function answer(given: boolean | number | string, btn: HTMLElement, feedback: HTMLElement, input?: HTMLInputElement) {
    if (locked || finished) return;
    locked = true;
    const room = rooms[ri];
    const q = room.questions[qi];
    if (isCorrect(q, given)) {
      room.solved[qi] = true;
      btn.classList.add("right");
      sfx.correct();
      burstAt(btn, { count: 60, colors: [room.theme.accent, "#ffffff", "#ffd23f"] });
      renderScene();
      const digit = scene.querySelectorAll<HTMLElement>(".es-digit")[qi];
      if (digit) {
        pop(digit);
        burstAt(digit, { count: 40, colors: [room.theme.accent, "#ffffff"], speed: 7 });
        floatText(digit, `번호 ${room.code[qi]} 발견!`, room.theme.accent);
      }
      await sleep(1100);
      qi++;
      if (qi >= room.questions.length) await openDoor();
      else {
        renderScene();
        renderQuestion();
      }
      return;
    }

    // 틀림: 시간 -10초, 단서, 같은 문제 다시
    mistakes++;
    missed.add(q);
    sfx.wrong();
    shake(panel.querySelector<HTMLElement>(".es-card") ?? panel, 2);
    flash("rgba(255,42,74,0.25)");
    if (!overtime) {
      timeLeft = Math.max(1, timeLeft - PENALTY);
      renderClock();
      floatText(clock, `-${PENALTY}초`, "#ff4a62");
    }
    if (q.type === "choice" || q.type === "ox") {
      btn.classList.add("picked-wrong");
      btn.setAttribute("disabled", ""); // 같은 답을 또 고르지 않게
    } else if (input) {
      input.value = "";
      input.focus();
    }
    clear(feedback);
    feedback.append(
      h("b", { text: "❌ 자물쇠가 꿈쩍도 하지 않아요" }),
      q.video_time
        ? h("span", { text: `🎬 단서: 영상 ${q.video_time} 장면을 떠올려 보세요` })
        : h("span", { text: "🔎 문제를 다시 천천히 읽어 보세요" }),
    );
    feedback.classList.remove("show");
    void feedback.offsetWidth;
    feedback.classList.add("show");
    await sleep(500);
    locked = false;
  }

  async function openDoor() {
    const room = rooms[ri];
    clear(panel);
    window.scrollTo(0, 0);
    // 번호 다이얼이 돌아가다 맞춰지는 연출
    const dial = h("div", { class: "es-dial" });
    const reels = room.code.map(() => h("div", { class: "es-reel", text: "0" }));
    reels.forEach((r) => dial.append(r));
    panel.append(h("div", { class: "es-unlock" }, h("div", { class: "es-unlock-title", text: "🔐 번호를 맞추는 중…" }), dial));
    sfx.drumroll(1.2);
    const spin = window.setInterval(
      () => reels.forEach((r) => !r.classList.contains("set") && (r.textContent = String((Math.random() * 10) | 0))),
      60,
    );
    for (let i = 0; i < reels.length; i++) {
      await sleep(i === 0 ? 700 : 260);
      reels[i].textContent = room.code[i];
      reels[i].classList.add("set");
      sfx.tick();
    }
    clearInterval(spin);
    await sleep(250);
    sfx.revive();
    flash(`color-mix(in srgb, ${room.theme.accent} 40%, transparent)`);
    renderScene(true);
    const door = scene.querySelector<HTMLElement>(".es-door");
    if (door) burstAt(door, { count: 160, colors: [room.theme.accent, "#ffffff", "#ffd23f"], speed: 13 });
    const last = ri + 1 >= rooms.length;
    banner(last ? "🚪 마지막 문이 열렸다!" : `🚪 방 ${ri + 1} 탈출!`, "gold", 1600);
    await sleep(1800);

    if (last) {
      await escaped();
      return;
    }
    ri++;
    qi = 0;
    scene.classList.add("next-room");
    await sleep(450);
    scene.classList.remove("next-room");
    renderScene();
    renderQuestion();
    banner(`${rooms[ri].theme.icon} ${rooms[ri].theme.name}`, "blue", 1300);
  }

  async function escaped() {
    finished = true;
    clearInterval(timerId);
    screen.classList.remove("danger");
    const rate = overtime ? 0 : timeLeft / Math.max(MIN_SECONDS, total * SECONDS_PER_QUESTION);
    const stars = overtime ? 1 : mistakes === 0 ? 3 : mistakes <= Math.ceil(total / 4) || rate > 0.4 ? 2 : 1;
    clear(panel);
    window.scrollTo(0, 0);
    clear(scene);
    scene.classList.add("outside");
    scene.append(h("div", { class: "es-sun", text: "🌅" }), h("div", { class: "es-free", text: "탈출 성공!" }));
    const starRow = h("div", { class: "so-stars" });
    for (let i = 0; i < 3; i++) starRow.append(h("span", { class: "so-star", text: "★" }));
    const timeEl = h("div", { class: "es-left", text: overtime ? "연장전에서 탈출" : `남은 시간 ${fmt(timeLeft)}` });
    const buttons = h("div", { class: "so-btns" },
      h("button", { class: "big-btn", text: "🔁 다른 번호로 다시 도전", on: { click: () => startEscape(root, quiz, opts) } }),
    );
    if (opts.onExit) buttons.append(h("button", { class: "ghost-btn", text: "나가기", on: { click: opts.onExit } }));
    const scoreEl = h("div", { class: "so-final", text: "0" });
    const score = rooms.reduce((a, r) => a + r.questions.length, 0) * 100 + (overtime ? 0 : timeLeft * 5) - mistakes * 20;
    panel.append(
      h("div", { class: "es-result" },
        h("div", { class: "so-rtitle", text: stars === 3 ? "완벽한 탈출! 🎉" : stars === 2 ? "멋진 탈출! 👏" : "탈출했어요! 💪" }),
        starRow,
        scoreEl,
        h("div", { class: "so-stats" }, timeEl, h("span", { text: `❌ 실수 ${mistakes}번` }), h("span", { text: `🚪 방 ${rooms.length}개` })),
        buttons,
        opts.reporter
          ? reportBadge(opts.reporter, {
              quiz: quiz.title,
              mode: "escape",
              score: Math.max(0, score),
              correct: total - missed.size, // 한 번에 맞힌 문제 수
              total,
              mistakes,
              stars,
              seconds: Math.round((performance.now() - runStarted) / 1000),
              wrong: [...missed].map((q) => q.question.slice(0, 30)).join(" / ").slice(0, 200),
            })
          : null,
      ),
    );
    sfx.fanfare();
    celebrate(1.2);
    confettiRain(5);
    await sleep(800);
    countUp(scoreEl, 0, Math.max(0, score), 1200);
    const starEls = starRow.querySelectorAll<HTMLElement>(".so-star");
    for (let i = 0; i < stars; i++) {
      await sleep(450);
      starEls[i].classList.add("on");
      sfx.combo(i * 2 + 2);
      burstAt(starEls[i], { count: 50, colors: ["#ffd23f", "#ffffff"] });
    }
  }

  // 시작: 방 소개 → 시계 시작
  renderClock();
  renderScene();
  clear(panel);
    window.scrollTo(0, 0);
  const startBtn = h("button", { class: "big-btn start", text: "🔦 방에 들어가기" });
  panel.append(
    h("div", { class: "es-intro" },
      h("div", { class: "es-intro-title", text: `🔐 ${quiz.title}` }),
      h("p", { text: `방 ${rooms.length}개에 갇혔어요! 문제를 맞히면 자물쇠 번호가 하나씩 드러나요.` }),
      h("ul", {},
        h("li", { text: `⏱ 제한 시간 ${fmt(timeLeft)} — 틀리면 ${PENALTY}초가 줄어요` }),
        h("li", { text: "🎬 틀리면 영상 단서가 나오고, 다시 풀 수 있어요" }),
        h("li", { text: "🚪 번호가 다 모이면 문이 열려요" }),
      ),
      startBtn,
    ),
  );
  startBtn.addEventListener("click", () => {
    sfx.click();
    banner(`${rooms[0].theme.icon} ${rooms[0].theme.name}`, "blue", 1300);
    runStarted = performance.now();
    renderQuestion();
    startClock();
  });
}
