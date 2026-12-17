// [☁ 학생용으로 올리기] 창: 열어 둔 퀴즈(내 문제 파일·문제 만들기 도우미)를 public/quizzes에 올려 학생 링크·QR이 생기게 한다.
// - 배포 사이트: 선생님의 GitHub 저장소로 올린다(토큰, 한 번만 설정) → 1~2분 뒤 사이트에 반영
// - 내 컴퓨터 개발 서버: public/quizzes 폴더에 바로 저장(개발용)
import type { ParsedQuiz } from "../engine/quiz-schema";
import { sfx } from "../fx";
import { quizToCsv, safeFileName } from "../maker/convert";
import { clear, h } from "../ui";
import { checkRepo, GhError, guessRepoFromLocation, loadConfig, parseRepo, publishToGitHub, saveConfig, type GhConfig } from "./github";

const LOCAL = import.meta.env.DEV;

async function saveLocal(name: string, text: string, title: string, overwrite: boolean): Promise<{ ok: true } | { ok: false; exists: true }> {
  const res = await fetch("/__save-quiz", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, text, title, overwrite }) });
  if (res.status === 409) return { ok: false, exists: true };
  if (!res.ok) throw new GhError("내 컴퓨터 public/quizzes에 저장하지 못했어요. 개발 서버를 다시 켜 보세요.");
  return { ok: true };
}

/** 올린 뒤 사이트에 반영됐는지 선생님 화면에서만 살펴본다(10초마다, 5분까지). 학생 기기는 묻지 않는다 */
export function deployWatcher(file: string, expected: string, onReady: () => void): HTMLElement {
  const el = h("div", { class: "pub-watch busy", text: "⏳ 사이트에 반영하는 중이에요(보통 1~2분). 그동안 학생이 열면 '아직 준비 중'이라고 나와요." });
  const started = Date.now();
  const tick = async () => {
    if (!el.isConnected && Date.now() - started > 2000) return; // 화면을 떠났으면 그만
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}quizzes/index.json?t=${Date.now()}`, { cache: "no-store" });
      const list = (await res.json()) as { file?: string }[];
      if (Array.isArray(list) && list.some((e) => e.file === file)) {
        const live = await fetch(import.meta.env.BASE_URL + "quizzes/" + encodeURIComponent(file) + "?t=" + Date.now(), { cache: "no-store" });
        if (!live.ok || (await live.text()).replace(/\r\n/g, "\n") !== expected.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")) throw new Error("pending");
        el.className = "pub-watch ready";
        el.textContent = "✅ 사이트에 반영됐어요. 이제 학생 태블릿에서 열 수 있어요!";
        sfx.correct();
        onReady();
        return;
      }
    } catch {
      /* 다시 */
    }
    if (Date.now() - started > 5 * 60_000) {
      el.className = "pub-watch late";
      el.textContent = "⚠ 5분이 지나도 반영되지 않았어요. GitHub 저장소의 Actions 탭에서 배포가 실패했는지 확인해 주세요.";
      return;
    }
    setTimeout(tick, 10_000);
  };
  setTimeout(tick, LOCAL ? 300 : 10_000);
  return el;
}

export function openPublish(parsed: ParsedQuiz, onDone: (file: string, text: string) => void) {
  const dlg = h("dialog", { class: "sheet-dialog pub-dialog" });
  const body = h("div", {});
  const close = () => dlg.close();
  dlg.append(body);
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();

  if (!LOCAL && !loadConfig()) renderSetup();
  else renderUpload();

  // ---------- 저장소 연결(처음 한 번) ----------
  function renderSetup() {
    clear(body);
    const guess = guessRepoFromLocation();
    const cur = loadConfig();
    const repoIn = h("input", { class: "link-input", attrs: { type: "text", placeholder: "https://github.com/계정/저장소", autocomplete: "off" } });
    repoIn.value = cur ? `${cur.owner}/${cur.repo}` : guess ? `${guess.owner}/${guess.repo}` : "";
    const tokenIn = h("input", { class: "link-input", attrs: { type: "password", placeholder: "github_pat_…", autocomplete: "off", spellcheck: "false" } });
    const remember = h("input", { attrs: { type: "checkbox" } });
    remember.checked = false;
    const msg = h("div", { class: "sheet-msg" });
    const save = h("button", { class: "big-btn", text: "연결 확인 후 저장" });
    save.addEventListener("click", async () => {
      const r = parseRepo(repoIn.value);
      const token = tokenIn.value.trim() || cur?.token || "";
      if (!r) return bad("저장소 주소를 'https://github.com/계정/저장소' 모양으로 넣어 주세요.");
      if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) return bad("토큰은 github_pat_ 로 시작해요. 복사할 때 앞뒤가 잘리지 않았는지 확인해 주세요.");
      const cfg: GhConfig = { ...r, branch: "main", token };
      busy(save, true);
      try {
        await checkRepo(cfg);
        saveConfig(cfg, remember.checked);
        sfx.correct();
        renderUpload();
      } catch (e) {
        bad(e instanceof GhError ? e.message : "연결하지 못했어요.");
      } finally {
        busy(save, false);
      }
    });
    function bad(t: string) {
      msg.className = "sheet-msg bad";
      msg.textContent = t;
    }
    body.append(
      h("h2", { text: "☁ 학생용으로 올릴 저장소 연결 (처음 한 번)" }),
      h("p", { class: "muted", text: "이 사이트가 들어 있는 GitHub 저장소의 public/quizzes에 퀴즈를 올려요. 올리면 1~2분 뒤 학생 링크·QR로 열 수 있어요." }),
      h("ol", { class: "sheet-steps" },
        h("li", {}, "GitHub 오른쪽 위 내 사진 → ", h("b", { text: "Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token" })),
        h("li", {}, "Repository access: ", h("b", { text: "Only select repositories" }), " → 이 사이트 저장소 하나만 고르기"),
        h("li", {}, "Permissions → Repository permissions → ", h("b", { text: "Contents: Read and write" }), " (다른 권한은 주지 않아요)"),
        h("li", {}, "Expiration(기한)은 1년 이하로. [Generate token]을 누르고 나온 토큰(github_pat_…)을 아래에 붙여 넣어요."),
      ),
      h("label", { class: "pub-label", text: "저장소 주소" }), repoIn,
      h("label", { class: "pub-label", text: cur ? "토큰 (바꿀 때만 넣으세요)" : "토큰" }), tokenIn,
      h("label", { class: "check" }, remember, h("span", { text: "개인용 컴퓨터에서만 계속 기억하기 (기본은 현재 탭만)" })),
      h("div", { class: "sheet-actions" }, save, cur ? h("button", { class: "ghost-btn", text: "연결 지우기", on: { click: () => (saveConfig(null), renderSetup()) } }) : null, h("button", { class: "ghost-btn", text: "닫기", on: { click: close } })),
      msg,
      h("p", { class: "muted small", text: "토큰은 이 브라우저에만 저장되고 GitHub에만 보내요. 토큰이 있으면 그 저장소를 고칠 수 있으니 다른 사람에게 보여 주지 마세요." }),
    );
  }

  // ---------- 올리기 ----------
  function renderUpload() {
    clear(body);
    const cfg = loadConfig();
    const nameIn = h("input", { class: "link-input pub-name", attrs: { type: "text", maxlength: "40", autocomplete: "off" } });
    nameIn.value = defaultName(parsed.quiz.title);
    const msg = h("div", { class: "sheet-msg" });
    const go = h("button", { class: "big-btn", text: LOCAL ? "💾 내 컴퓨터 public/quizzes에 저장" : "☁ 올리기" });
    const n = parsed.quiz.questions.length;

    async function upload(overwrite: boolean) {
      if (go.disabled) return;
      const name = `${safeFileName(nameIn.value)}.csv`;
      nameIn.value = name.replace(/\.csv$/, "");
      const text = quizToCsv(parsed.quiz); // 검사를 통과한 문제만, 깔끔한 CSV로
      busy(go, true);
      msg.className = "sheet-msg";
      try {
        const r = LOCAL
          ? await saveLocal(name, text, parsed.quiz.title, overwrite)
          : await publishToGitHub(cfg!, name, text, parsed.quiz.title, overwrite, (s) => (msg.textContent = s));
        if (!r.ok) {
          busy(go, false);
          if (confirm(`"${name}" 퀴즈가 이미 있어요. 이 내용으로 바꿀까요?\n(그 퀴즈의 학생 링크는 그대로이고, 내용만 새것으로 바뀌어요)`)) return upload(true);
          msg.textContent = "파일 이름을 바꿔서 다시 올려 주세요.";
          return;
        }
        sfx.fanfare();
        close();
        onDone(name, text);
      } catch (e) {
        msg.className = "sheet-msg bad";
        msg.textContent = e instanceof GhError ? e.message : "올리지 못했어요. 잠시 뒤 다시 해 주세요.";
      } finally {
        busy(go, false);
      }
    }
    go.addEventListener("click", () => void upload(false));
    nameIn.addEventListener("keydown", (e) => e.key === "Enter" && void upload(false));

    body.append(
      h("h2", { text: "☁ 학생용으로 올리기" }),
      h("p", { class: "muted", text: `"${parsed.quiz.title}" — 문제 ${n}개${parsed.issues.length ? ` (읽지 못한 ${parsed.issues.length}개는 빼고 올려요)` : ""}` }),
      h("label", { class: "pub-label", text: "파일 이름 (학생 링크에 들어가요. 영어·숫자가 링크·QR이 짧아요)" }),
      h("div", { class: "pub-name-row" }, nameIn, h("span", { text: ".csv" })),
      LOCAL
        ? h("p", { class: "pub-note", text: "🛠 지금은 내 컴퓨터 개발 서버라서 public/quizzes 폴더에 바로 저장해요. 배포한 사이트에서는 GitHub 저장소로 올라가요." })
        : h("p", { class: "pub-note" }, `저장소: ${cfg!.owner}/${cfg!.repo} `, h("button", { class: "ghost-btn mk-small", text: "저장소 바꾸기", on: { click: renderSetup } })),
      h("div", { class: "sheet-actions" }, go, h("button", { class: "ghost-btn", text: "닫기", on: { click: close } })),
      msg,
    );
    nameIn.focus();
  }
}

/**
 * 기본 파일 이름. 한글은 링크에서 한 글자가 9자(%EC%8B%9C)로 늘어 QR이 촘촘해지므로,
 * 제목이 영어·숫자가 아니면 짧은 영어 이름(quiz-날짜-4자)으로 한다. 선생님이 바꿀 수 있다.
 */
function defaultName(title: string) {
  const s = safeFileName(title);
  if (/^[A-Za-z0-9_-]+$/.test(s) && s !== "quiz") return s.slice(0, 30);
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `quiz-${ymd}-${Math.random().toString(36).slice(2, 6)}`;
}

function busy(b: HTMLButtonElement, on: boolean) {
  b.toggleAttribute("disabled", on);
  b.classList.toggle("busy", on);
}
