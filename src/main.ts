import "./style.css";
import { loadQuizFile, loadQuizList, parseQuizText, type QuizListEntry } from "./engine/loader";
import type { ParsedQuiz } from "./engine/quiz-schema";
import { initParticles, isMuted, setMuted, sfx } from "./fx";
import { startEscape } from "./modes/escape";
import type { Reporter } from "./results/report-ui";
import { sheetStatusRow } from "./results/setup-ui";
import { flushPending, getTeacherSheetId, urlFromId } from "./results/sheet";
import { startSolo } from "./modes/solo";
import { startGoldenBell } from "./modes/golden-bell";
import { startTeamRace } from "./modes/team-race";
import { startTeamSurvival, type SurvivalSettings } from "./modes/team-survival";
import { startMaker } from "./maker/maker";
import { showQr } from "./qr-view";
import { deployWatcher, openPublish } from "./publish/publish-ui";
import { clear, h, stepper } from "./ui";
import { manageQuiz } from "./publish/manage";
import { removable } from "./publish/github";

const app = document.getElementById("app")!;
initParticles(document.getElementById("fx") as HTMLCanvasElement);

type TeamMode = "survival" | "race" | "bell";
const savedMode = localStorage.getItem("qb-mode");
let mode: TeamMode = savedMode === "race" || savedMode === "bell" ? savedMode : "survival";
let bellPlayers = Number(localStorage.getItem("qb-players")) || 30;

const MODE_RULES: Record<TeamMode, string[]> = {
  survival: [
    "모둠마다 O·X 카드(또는 보기 번호 카드)를 준비해요.",
    "시간이 끝나면 정답 공개 → 틀린 모둠을 눌러요(숫자키도 돼요).",
    "틀리면 ❤ 하나 잃고, 다 잃으면 👻 유령. 💖 부활 찬스에서 살아나요.",
    "3연속 🔥, 5연속은 FEVER 점수 2배! 🎁 보너스 상자는 점수 낮은 모둠에게.",
  ],
  race: [
    "모둠마다 O·X 카드(또는 보기 번호 카드)를 준비해요.",
    "정답 공개 → 틀린 모둠 줄을 누르고 스페이스를 누르면 맞힌 모둠이 한 칸 달려요.",
    "3연속부터 🚀 부스터 한 칸 더, 꼴찌 모둠이 맞히면 🌪 순풍 한 칸 더, ⭐ 칸에 서면 한 칸 더.",
    "탈락은 없어요. 결승선 🏁 통과 순서로 1·2·3등!",
  ],
  bell: [
    "학생마다 번호를 정하고 보드(종이·화이트보드)를 준비해요.",
    "정답 공개 → 틀린 번호를 누르면 탈락. 모두 틀리면 아무도 탈락하지 않아요.",
    "남은 사람이 20% 이하가 되면 🔥 패자부활전 한 번!",
    "최후의 1인은 🔔 골든벨 도전 문제(가장 어려운 문제)를 풀어요.",
  ],
};

const settings: SurvivalSettings = {
  teamCount: 6,
  hearts: 3,
  seconds: 20,
  shuffleQuestions: false,
};

let current: ParsedQuiz | null = null;

function muteButton() {
  const btn = h("button", {
    class: "mute-btn",
    attrs: { "aria-label": "소리 켜기/끄기" },
    text: isMuted() ? "🔇" : "🔊",
  });
  btn.addEventListener("click", () => {
    setMuted(!isMuted());
    btn.textContent = isMuted() ? "🔇" : "🔊";
    sfx.click();
  });
  return btn;
}
document.body.append(muteButton());

/** 방금 [학생용으로 올리기]로 올린 파일 이름(사이트 반영을 지켜본다) */
const uploads = new Map<string, { text: string; parsed: ParsedQuiz }>();
let lastList: QuizListEntry[] = [];

/**
 * initial: 문제 만들기 도우미에서 넘어온 문제나 방금 올린 문제(바로 골라 둔다)
 * initialFile: 그 문제가 public/quizzes에 있는 파일 이름(학생 링크용)
 */
async function home(initial?: ParsedQuiz, initialFile?: string) {
  clear(app);
  window.scrollTo(0, 0);
  const quizList = h("div", { class: "quiz-list" }, h("p", { class: "muted", text: "문제 목록을 불러오는 중…" }));
  let selectedFile = initialFile ?? null;
  const progress=h("div",{class:"publish-progress",attrs:{"aria-live":"polite"}});
  const status = h("div", { class: "quiz-status" });
  const manage = h("button",{class:"ghost-btn quiz-manage",text:"문제 관리",attrs:{"aria-pressed":"false"}});
  const notice = h("div",{class:"manage-notice",attrs:{role:"status"}});
  manage.onclick = () => {
    const active=quizList.classList.toggle("managing");
    manage.textContent=active?"관리 끝내기":"문제 관리";
    manage.setAttribute("aria-pressed",String(active));
    notice.textContent=active?"직접 올린 퀴즈만 삭제할 수 있어요. 기본 예제는 유지됩니다.":"";
  };
  const startBtn = h("button", { class: "big-btn start", text: "⚔ 게임 시작", attrs: { disabled: "" } });

  const fileInput = h("input", { attrs: { type: "file", accept: ".json,.csv", id: "file" } });
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files?.[0];
    if (f) select(parseQuizText(await f.text(), f.name), null, null);
  });

  const dropZone = h("label", { class: "drop", attrs: { for: "file" } },
    h("b", { text: "📂 내 문제 파일 열기" }),
    h("span", { text: "JSON·CSV 파일을 고르거나 여기로 끌어다 놓으세요" }),
  );
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("over");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("over"));
  dropZone.addEventListener("drop", async (e) => {
    e.preventDefault();
    dropZone.classList.remove("over");
    const f = e.dataTransfer?.files[0];
    if (f) select(parseQuizText(await f.text(), f.name), null, null);
  });

  function select(parsed: ParsedQuiz, entryEl: HTMLElement | null, file: string | null) {
    selectedFile=file;
    current = parsed;
    quizList.querySelectorAll(".quiz-item").forEach((el) => el.classList.remove("on"));
    entryEl?.classList.add("on");
    clear(status);
    const n = parsed.quiz.questions.length;
    status.append(h("div", { class: "qs-title", text: `✅ ${parsed.quiz.title} — 문제 ${n}개` }));
    if (parsed.issues.length > 0) {
      const ul = h("ul", { class: "issues" });
      for (const is of parsed.issues) ul.append(h("li", { text: is.at > 0 ? `${is.at}번째 문제: ${is.message}` : is.message }));
      status.append(h("div", { class: "qs-warn", text: `⚠ 불러오지 못한 문제 ${parsed.issues.length}개 (이 문제들은 빼고 진행해요)` }), ul);
    }
    if (n > 0) startBtn.removeAttribute("disabled");
    else startBtn.setAttribute("disabled", "");
    if (n > 0) status.append(h("button",{class:"big-btn live-host",text:"⚡ 실시간 배틀 방 열기",on:{click:()=>void import("./live").then(m=>m.host(app,parsed.quiz,settings.seconds))}}), h("p",{class:"muted",text:"아래 제한 시간이 적용돼요. 교사 탭을 열어 두세요. 결과는 종료 후 CSV로 저장하세요."}), studentLinkBox(parsed, file));
    sfx.click();
  }

  startBtn.addEventListener("click", () => {
    if (!current || current.quiz.questions.length === 0) return;
    if (mode === "race") startTeamRace(app, current.quiz, { ...settings }, () => void home());
    else if (mode === "bell") startGoldenBell(app, current.quiz, { ...settings, players: bellPlayers }, () => void home());
    else startTeamSurvival(app, current.quiz, { ...settings }, () => void home());
  });

  const heartsStepper = stepper("생명", settings.hearts, 1, 5, 1, (v) => "❤".repeat(v), (v) => (settings.hearts = v));
  const teamStepper = stepper("모둠 수", settings.teamCount, 2, 8, 1, (v) => `${v}모둠`, (v) => (settings.teamCount = v));
  const playerStepper = stepper("참가 인원", bellPlayers, 2, 40, 1, (v) => `${v}명`, (v) => {
    bellPlayers = v;
    localStorage.setItem("qb-players", String(v));
  });
  const rulesList = h("ol", {});
  const modePick = h("div", { class: "mode-pick" });
  const pickButtons: Record<TeamMode, HTMLButtonElement> = {
    survival: h("button", {}, h("b", { text: "⚔ 서바이벌" }), h("span", { text: "하트를 지켜 살아남기" })),
    race: h("button", {}, h("b", { text: "🏁 레이스" }), h("span", { text: "탈락 없이 결승선까지" })),
    bell: h("button", {}, h("b", { text: "🔔 골든벨" }), h("span", { text: "개인전 · 최후의 1인" })),
  };
  function applyMode() {
    for (const m of Object.keys(pickButtons) as TeamMode[]) pickButtons[m].classList.toggle("on", m === mode);
    heartsStepper.style.display = mode === "survival" ? "" : "none";
    teamStepper.style.display = mode === "bell" ? "none" : "";
    playerStepper.style.display = mode === "bell" ? "" : "none";
    clear(rulesList);
    for (const r of MODE_RULES[mode]) rulesList.append(h("li", { text: r }));
    startBtn.textContent = mode === "race" ? "🏁 레이스 시작" : mode === "bell" ? "🔔 골든벨 시작" : "⚔ 서바이벌 시작";
  }
  for (const m of Object.keys(pickButtons) as TeamMode[]) {
    pickButtons[m].addEventListener("click", () => {
      mode = m;
      localStorage.setItem("qb-mode", m);
      sfx.click();
      applyMode();
    });
    modePick.append(pickButtons[m]);
  }
  applyMode();
  if (initial) queueMicrotask(() => select(initial, null, initialFile ?? null));

  app.append(
    h("div", { class: "home" },
      h("header", { class: "logo" },
        h("div", { class: "logo-main", text: "QUIZ BATTLE" }),
        h("div", { class: "logo-sub", text: "모둠 대결 ⚔🏁 · 혼자 풀기 📱" }),
      ),
      h("nav",{class:"live-links"},h("a",{class:"ghost-btn",text:"⚡ 배틀 참여",attrs:{href:"?room="}}),h("a",{class:"ghost-btn",text:"🏆 수업 순위표",attrs:{href:"./rank.html?v=class3"}})),
      h("section", { class: "panel" },
        h("div",{class:"quiz-heading"},h("h2", { text: "1. 문제 고르기" }), manage),
        notice,
        quizList,
        progress,
        dropZone,
        fileInput,
        h("button", {
          class: "maker-btn",
          on: { click: () => (sfx.click(), startMaker(app, { onExit: () => void home(), onUse: (p) => void home(p) })) },
        }, h("b", { text: "✍️ 문제 만들기 도우미" }), h("span", { text: "영상 자막·PDF·사진·웹 주소 → AI → 검사·미리 보기 → 파일" })),
        status,
      ),
      h("section", { class: "panel" },
        h("h2", { text: "2. 교실 대결 (선생님 화면)" }),
        modePick,
        teamStepper,
        playerStepper,
        heartsStepper,
        stepper("제한 시간", settings.seconds, 0, 60, 5, (v) => (v === 0 ? "없음" : `${v}초`), (v) => (settings.seconds = v)),
        h("label", { class: "check" },
          (() => {
            const c = h("input", { attrs: { type: "checkbox" } });
            c.checked = settings.shuffleQuestions;
            c.addEventListener("change", () => (settings.shuffleQuestions = c.checked));
            return c;
          })(),
          h("span", { text: "문제 순서 섞기" }),
        ),
        h("div", { class: "rules" },
          h("b", { text: "진행 방법" }),
          rulesList,
        ),
        startBtn,
      ),
    ),
  );

  let version=0;
  function renderList(){
    const list = [
      ...Array.from(uploads,([file,p])=>({file,title:p.parsed.quiz.title})).reverse(),
      ...lastList.filter(entry=>!uploads.has(entry.file))
    ];
    clear(quizList);
    if (list.length === 0) quizList.append(h("p", { class: "muted", text: "public/quizzes/index.json에 문제가 없어요." }));
    for (const entry of list) {
      const el = quizItem(entry, select);
      if (entry.file === selectedFile) el.classList.add("on");
      if (uploads.has(entry.file)) el.append(h("small",{class:"posting-tag",text:"배포 중"}));
      const row=h("div",{class:"quiz-row"},el);
      if(removable(entry.file)&&!uploads.has(entry.file)){
        const remove=h("button",{class:"quiz-remove",text:"삭제",attrs:{"aria-label":entry.title+" 삭제"}});
        remove.onclick=()=>manageQuiz(entry,()=>{
          if(el.classList.contains("on")){
            current=null;
            clear(status);
            startBtn.disabled=true;
          }
          if(selectedFile===entry.file)selectedFile=null;
          lastList=lastList.filter(e=>e.file!==entry.file);
          version++;
          row.remove();
          notice.textContent="‘"+entry.title+"’ 삭제 완료 · 사이트에는 배포가 끝나면 반영됩니다.";
        });
        row.append(remove);
      }
      quizList.append(row);
    }
  }
  if(uploads.size || lastList.length)renderList();
  for(const [file,posted] of uploads){
    progress.append(deployWatcher(file,posted.text,posted.parsed.quiz.title,list=>{
      if(!quizList.isConnected || uploads.get(file)!==posted)return;
      uploads.delete(file);
      version++;
      lastList=[...list.filter(e=>e.file===file),...list.filter(e=>e.file!==file)];
      renderList();
    }));
  }
  try {
    const list=await loadQuizList(true);
    if(quizList.isConnected && version===0){lastList=list;renderList()}
  } catch (e) {
    if(!version){
      if(!lastList.length&&!uploads.size)clear(quizList);
      notice.textContent=(e as Error).message;
    }
  }
}

type StudentMode = "solo" | "escape";
const STUDENT_MODES: Record<StudentMode, { label: string; start: (quiz: ParsedQuiz["quiz"], onExit?: () => void) => void }> = {
  solo: { label: "📱 혼자 풀기", start: (q, onExit) => startSolo(app, q, { onExit }) },
  escape: { label: "🔐 방탈출", start: (q, onExit) => startEscape(app, q, { onExit }) },
};

/** 학생 링크(혼자 풀기 / 방탈출). 끌어다 놓은 파일은 서버에 없어서 링크를 만들 수 없다 */
function studentLinkBox(parsed: ParsedQuiz, file: string | null) {
  let smode: StudentMode = localStorage.getItem("qb-smode") === "escape" ? "escape" : "solo";
  const box = h("div", { class: "student-link" });
  const head = h("div", { class: "sl-head" }, h("b", { text: "학생 기기로 풀기" }));
  const pick = h("div", { class: "sl-pick" });
  const preview = h("button", { class: "ghost-btn", text: "▶ 미리 해 보기" });
  preview.addEventListener("click", () => STUDENT_MODES[smode].start(parsed.quiz, () => void home()));
  const input = h("input", { class: "link-input", attrs: { type: "text", readonly: "" } });
  const urlFor = () => {
    const sheetId = getTeacherSheetId(smode);
    return `${location.origin}${location.pathname}?play=${encodeURIComponent(file ?? "")}${smode === "escape" ? "&mode=escape" : ""}${sheetId ? `&s=${sheetId}` : ""}`;
  };
  const buttons = {} as Record<StudentMode, HTMLButtonElement>;
  for (const m of Object.keys(STUDENT_MODES) as StudentMode[]) {
    const b = h("button", { text: STUDENT_MODES[m].label });
    b.addEventListener("click", () => {
      smode = m;
      localStorage.setItem("qb-smode", m);
      sfx.click();
      apply();
    });
    buttons[m] = b;
    pick.append(b);
  }
  function apply() {
    for (const m of Object.keys(buttons) as StudentMode[]) buttons[m].classList.toggle("on", m === smode);
    input.value = urlFor();
    box.querySelector(".sheet-row")?.replaceWith(sheetStatusRow(apply, smode));
  }
  head.append(pick);
  box.append(head);
  apply();
  if (!file) {
    // 내 문제 파일·문제 만들기 도우미에서 온 퀴즈: 올려야 학생 태블릿이 받아 갈 수 있다
    const publish = h("button", { class: "big-btn sl-qr", text: "☁ 학생용으로 올리기 → 링크·QR 만들기" });
    publish.addEventListener("click", () =>
      openPublish(parsed, (name, text) => {
        const saved={quiz:parsed.quiz,issues:[]};
        uploads.delete(name);
        uploads.set(name,{text,parsed:saved});
        void home(saved,name);
      }),
    );
    box.append(
      h("p", { class: "muted small", text: "이 퀴즈는 아직 이 컴퓨터에만 있어요. 올리면 학생이 각자 태블릿에서 링크·QR로 열 수 있어요." }),
      publish,
      h("div", { class: "link-row" }, preview),
    );
    return box;
  }
  const copy = h("button", { class: "ghost-btn", text: "📋 복사" });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(urlFor());
      copy.textContent = "✅ 복사됨";
    } catch {
      input.select();
      copy.textContent = "Ctrl+C로 복사하세요";
    }
    setTimeout(() => (copy.textContent = "📋 복사"), 2000);
  });
  const qr = h("button", { class: "big-btn sl-qr", text: "🔳 QR 크게 보기" });
  qr.addEventListener("click", async () => {
    qr.classList.add("busy");
    try {
      await showQr({
        url: urlFor(),
        title: parsed.quiz.title,
        badge: STUDENT_MODES[smode].label,
        tone: smode,
        collecting: !!getTeacherSheetId(smode),
      });
    } catch {
      alert("QR을 만들지 못했어요. 링크 복사로 나눠 주세요.");
    } finally {
      qr.classList.remove("busy");
    }
  });
  box.append(h("div", { class: "link-row" }, input, copy, preview), qr);
  box.insertBefore(sheetStatusRow(apply, smode), qr);
  return box;
}

/** 결과를 모으는 링크면 번호·이름을 받는다. 다 쓰면 start(reporter) */
function studentForm(sheetId: string, onReady: (r: Reporter) => void, label: string) {
  localStorage.removeItem("qb-student");
  const no = h("input", { class: "so-input sf-no", attrs: { type: "text", inputmode: "numeric", maxlength: "10", placeholder: "번호 (예: 20801)", autocomplete: "off" } });
  const name = h("input", { class: "so-input sf-name", attrs: { type: "text", maxlength: "20", placeholder: "별명", autocomplete: "off" } });


  const go = h("button", { class: "big-btn start", text: label });
  const check = () => {
    const ok = no.value.trim() !== "" && name.value.trim() !== "";
    if (ok) go.removeAttribute("disabled");
    else go.setAttribute("disabled", "");
  };
  no.addEventListener("input", check);
  name.addEventListener("input", check);
  check();
  go.addEventListener("click", () => {
    const student = { no: no.value.trim().slice(0, 10), name: name.value.trim().slice(0, 20) };
    if (!student.no || !student.name) return;

    sfx.click();
    onReady({ sheetId, student });
  });
  return h("div", { class: "student-form" },
    h("p", { class: "sf-note", text: "📊 선생님이 준 링크인지 확인하세요. 번호·별명과 점수·오답·풀이 시간이 연결된 구글 시트로 전송돼요." }),
    h("div", { class: "sf-row" }, no, name),
    go,
  );
}

/** ?play=파일(&mode=escape)(&s=시트) 로 들어온 학생 화면 */
async function studentEntry(file: string, smode: StudentMode, sheetId: string | null) {
  clear(app);
  const wrap = h("div", { class: "student-start" }, h("p", { class: "muted", text: "문제를 불러오는 중…" }));
  app.append(wrap);
  if (sheetId) void flushPending(); // 지난번에 못 보낸 결과가 있으면 먼저 보낸다
  try {
    const list = await loadQuizList();
    if (!list.some((e) => e.file === file)) throw new Error("이 퀴즈를 아직 찾지 못했어요. 선생님이 방금 올렸다면 1~2분 뒤 [다시 열기]를 눌러 주세요.");
    const parsed = await loadQuizFile(file);
    if (parsed.quiz.questions.length === 0) throw new Error("이 퀴즈에는 풀 수 있는 문제가 없어요.");
    clear(wrap);
    if (smode === "escape") {
      // 방탈출은 자기 소개 화면이 있다. 결과를 모으면 그 앞에 번호·이름만 받는다
      if (!sheetId) {
        startEscape(app, parsed.quiz);
        return;
      }
      wrap.append(
        h("div", { class: "logo-main small", text: "QUIZ BATTLE" }),
        h("h1", { text: `🔐 ${parsed.quiz.title}` }),
        studentForm(sheetId, (reporter) => startEscape(app, parsed.quiz, { reporter }), "🔐 방탈출 시작"),
      );
      return;
    }
    const start = h("button", { class: "big-btn start", text: "▶ 시작하기" });
    start.addEventListener("click", () => {
      sfx.click();
      startSolo(app, parsed.quiz);
    });
    wrap.append(
      h("div", { class: "logo-main small", text: "QUIZ BATTLE" }),
      h("h1", { text: parsed.quiz.title }),
      h("p", { class: "muted", text: `문제 ${parsed.quiz.questions.length}개 · 문제마다 ${20}초 · 빨리 맞힐수록 점수 UP` }),
      h("ul", { class: "student-rules" },
        h("li", { text: "🔥 연속으로 맞히면 콤보! 5연속은 점수 2배" }),
        h("li", { text: "🎁 3연속마다 보물 상자 — 보석을 모아요" }),
        h("li", { text: "🔁 틀린 문제는 끝나고 다시 풀 수 있어요" }),
      ),
      sheetId ? studentForm(sheetId, (reporter) => startSolo(app, parsed.quiz, { reporter }), "▶ 시작하기") : start,
    );
  } catch (e) {
    clear(wrap);
    wrap.append(
      h("p", { text: (e as Error).message }),
      h("button", { class: "big-btn", text: "↻ 다시 열기", on: { click: () => location.reload() } }),
    );
  }
}

function quizItem(entry: QuizListEntry, select: (p: ParsedQuiz, el: HTMLElement, file: string) => void) {
  const el = h("button", { class: "quiz-item", text: entry.title });
  el.addEventListener("click", async () => {
    try {
      const parsed=uploads.get(entry.file)?.parsed ?? await loadQuizFile(entry.file,true);
      if(el.isConnected)select(parsed, el, entry.file);
    } catch (e) {
      alert((e as Error).message);
    }
  });
  return el;
}

const params = new URLSearchParams(location.search);
const play = params.get("play");
// 시트 ID는 형식이 맞을 때만 쓴다(script.google.com 으로만 보낸다)
const sheetParam = params.get("s");
const sheetId = sheetParam && urlFromId(sheetParam) ? sheetParam : null;
if (params.has("room")) void import("./live").then(m=>m.join(app,params.get("room")||""));
else if (play) void studentEntry(play, params.get("mode") === "escape" ? "escape" : "solo", sheetId);
else void home();


