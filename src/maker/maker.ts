import { pdfPicker } from "./pdf";
// ✍️ 문제 만들기 도우미: ① AI 요청 문장 만들기 → ② AI 답 붙여 넣기(바로 검사·미리 보기) → ③ 미리 풀기·교실 대결·내려받기
// 유료 AI API는 쓰지 않는다. 선생님이 요청 문장을 AI 대화창에 붙여 넣고 답을 다시 붙여 넣는다.
import type { ParsedQuiz, Question } from "../engine/quiz-schema";
import { sfx } from "../fx";
import { startSolo } from "../modes/solo";
import { clear, h, stepper } from "../ui";
import {
  buildPrompt, extractUrls, parseAiAnswer, quizToCsv, quizToJson, reviewNotes, safeFileName, SOURCE_KINDS,
  type PromptSettings, type SourceKind,
} from "./convert";

const DRAFT_KEY = "qb-maker-draft";
const MAX_DRAFT = 300_000; // 기기 저장소가 넘치지 않게

interface Draft extends PromptSettings {
  source: SourceKind;
  /** 자료 종류마다 따로 기억(바꿔 눌러도 지워지지 않게) */
  materials: Record<SourceKind, string>;
  answer: string;
}

/** 자료 종류마다 자료 칸이 하는 일 */
const SOURCE_UI: Record<SourceKind, { box: string; placeholder: string; rows: number; guide: string }> = {
  video: {
    box: "영상 자막",
    placeholder: "영상 자막을 여기에 붙여 넣으세요.\n유튜브: 영상 아래 [더보기] → [스크립트 표시] → 시각과 함께 전체 복사",
    rows: 7,
    guide: "자막에 시각(00:45)이 있으면 문제마다 영상 시각이 붙어 방탈출 단서로 쓰여요.",
  },
  pdf: {
    box: "범위·추가 요청 (선택)",
    placeholder: "예: 12~15쪽만 / 2단원 '물의 순환' 부분만 / 그래프 해석 문제를 많이",
    rows: 3,
    guide: "그림과 스캔 자료는 원본을 AI 대화창에 직접 첨부하세요.",
  },
  image: {
    box: "범위·추가 요청 (선택)",
    placeholder: "예: 교과서 34쪽과 35쪽 사진이에요 / 판서 사진이라 글씨가 작아요",
    rows: 3,
    guide: "📎 요청 문장을 붙여 넣은 AI 대화창에 사진을 함께 첨부해서 보내세요(여러 장 가능). 글씨가 또렷하게 보이도록 반듯하게 찍어 주세요.",
  },
  url: {
    box: "웹 페이지 주소 (한 줄에 하나)",
    placeholder: "https://…\n(위키·뉴스·교육 자료 페이지 등)",
    rows: 3,
    guide: "AI가 페이지를 열지 못할 수도 있어요. 그러면 페이지 글을 복사해서 [📝 글 붙여 넣기]로 만드세요. 학교 계정 로그인이 필요한 페이지는 열 수 없어요.",
  },
  text: {
    box: "자료 글",
    placeholder: "교과서·학습지·기사 등의 글을 여기에 붙여 넣으세요.",
    rows: 7,
    guide: "PDF나 웹 페이지에서 필요한 부분만 복사해 붙여도 돼요.",
  },
};

function loadDraft(): Draft {
  const d: Draft = {
    grade: 2, subject: "", title: "", ox: 4, choice: 4, short: 2,
    source: "video",
    materials: { video: "", pdf: "", image: "", url: "", text: "" },
    answer: "",
  };
  try {
    const s = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
    if (s && typeof s === "object") {
      for (const k of ["grade", "ox", "choice", "short"] as const) if (typeof s[k] === "number") d[k] = s[k];
      for (const k of ["subject", "title", "answer"] as const) if (typeof s[k] === "string") d[k] = s[k];
      if (typeof s.source === "string" && s.source in SOURCE_KINDS) d.source = s.source as SourceKind;
      if (s.materials && typeof s.materials === "object") {
        for (const k of Object.keys(d.materials) as SourceKind[]) if (typeof s.materials[k] === "string") d.materials[k] = s.materials[k];
      }
      if (typeof s.subtitles === "string" && !d.materials.video) d.materials.video = s.subtitles; // 예전 저장 모양
    }
  } catch {
    /* 무시 */
  }
  return d;
}

export function startMaker(root: HTMLElement, opts: { onExit: () => void; onUse: (p: ParsedQuiz) => void }) {
  const draft = loadDraft();
  let saveTimer = 0;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      try {
        const s = JSON.stringify(draft);
        if (s.length <= MAX_DRAFT) localStorage.setItem(DRAFT_KEY, s);
      } catch {
        /* 저장 공간이 없으면 저장하지 않는다 */
      }
    }, 400);
  };

  clear(root);

  // ---------- ① 요청 문장 ----------
  const total = () => draft.ox + draft.choice + draft.short;
  const totalEl = h("div", { class: "mk-total" });
  const showTotal = () => {
    totalEl.textContent = `모두 ${total()}문제`;
    copyPrompt.toggleAttribute("disabled", total() === 0);
  };
  const num = (label: string, key: "ox" | "choice" | "short") =>
    stepper(label, draft[key], 0, 20, 1, (v) => `${v}개`, (v) => {
      draft[key] = v;
      showTotal();
      save();
    });

  const gradeSel = h("select", { class: "mk-select", attrs: { "aria-label": "학년" } });
  for (const g of [1, 2, 3]) {
    const o = h("option", { text: `중${g}`, attrs: { value: String(g) } });
    if (g === draft.grade) o.selected = true;
    gradeSel.append(o);
  }
  gradeSel.addEventListener("change", () => ((draft.grade = Number(gradeSel.value)), save()));
  const subjectIn = h("input", { class: "mk-input", attrs: { type: "text", maxlength: "20", placeholder: "과목 (예: 과학)" } });
  subjectIn.value = draft.subject;
  subjectIn.addEventListener("input", () => ((draft.subject = subjectIn.value), save()));
  const titleIn = h("input", { class: "mk-input", attrs: { type: "text", maxlength: "60", placeholder: "퀴즈 제목 (예: 물의 순환 영상 퀴즈)" } });
  titleIn.value = draft.title;
  titleIn.addEventListener("input", () => {
    draft.title = titleIn.value;
    save();
    check();
  });

  // 자료 종류 고르기
  const sourcePick = h("div", { class: "mk-sources", attrs: { role: "radiogroup", "aria-label": "자료 종류" } });
  const sourceButtons = {} as Record<SourceKind, HTMLButtonElement>;
  for (const k of Object.keys(SOURCE_KINDS) as SourceKind[]) {
    const b = h("button", { text: SOURCE_KINDS[k].label, attrs: { role: "radio" } });
    b.addEventListener("click", () => {
      draft.source = k;
      sfx.click();
      applySource();
      save();
      check();
    });
    sourceButtons[k] = b;
    sourcePick.append(b);
  }
  const boxLabel = h("div", { class: "mk-boxlabel" });
  const guide = h("div", { class: "mk-guide" });
  const pdf=pdfPicker();
  const subs = h("textarea", { class: "mk-text" });
  const subsInfo = h("div", { class: "mk-hint" });
  const showSubsInfo = () => {
    const v = subs.value.trim();
    const src = draft.source;
    if (src === "url") {
      const urls = extractUrls(v);
      subsInfo.textContent = v === "" ? "주소 없이 복사하면 요청 문장 끝에 주소를 쓸 자리가 남아요." : urls.length ? `주소 ${urls.length}개` : "⚠ http:// 또는 https:// 로 시작하는 주소를 찾지 못했어요.";
    } else if (src === "pdf" || src === "image") {
      subsInfo.textContent = "";
    } else {
      const what = SOURCE_KINDS[src].material;
      const n = v.length;
      subsInfo.textContent = n === 0 ? `${what} 없이 복사하면 요청 문장 끝에 ${what}을 붙일 자리가 남아요.` : `${what} ${n.toLocaleString()}자${n > 30000 ? " — 너무 길면 AI가 뒷부분을 놓칠 수 있어요. 나눠서 만들어 보세요." : ""}`;
    }
  };
  function applySource() {
    const src = draft.source;
    for (const k of Object.keys(sourceButtons) as SourceKind[]) {
      sourceButtons[k].classList.toggle("on", k === src);
      sourceButtons[k].setAttribute("aria-checked", String(k === src));
    }
    pdf.panel.hidden = src !== "pdf";
    const ui = SOURCE_UI[src];
    boxLabel.textContent = ui.box;
    guide.textContent = ui.guide;
    guide.classList.toggle("attach", src === "pdf" || src === "image");
    subs.placeholder = ui.placeholder;
    subs.rows = ui.rows;
    subs.value = draft.materials[src];
    showSubsInfo();
  }
  subs.addEventListener("input", () => {
    draft.materials[draft.source] = subs.value;
    showSubsInfo();
    save();
  });

  const copyPrompt = h("button", { class: "big-btn mk-copy", text: "📋 AI 요청 문장 복사" });
  const promptBox = h("textarea", { class: "mk-text mk-prompt", attrs: { readonly: "", rows: "6" } });
  promptBox.style.display = "none";
  const clearCopy = () => { promptBox.value=""; promptBox.style.display="none"; copyPrompt.textContent="📋 AI 요청 문장 복사"; };
  pdf.panel.addEventListener("input", clearCopy);
  pdf.panel.addEventListener("drop", clearCopy);
  pdf.panel.addEventListener("click", clearCopy);
  sourcePick.addEventListener("click", clearCopy);
  copyPrompt.addEventListener("click", async () => {
    const excerpt=draft.source==="pdf"?pdf.read():"";
    if(excerpt===null)return;
    const text = buildPrompt(draft, draft.source, draft.materials[draft.source],excerpt);
    try {
      await navigator.clipboard.writeText(text);
      sfx.correct();
      copyPrompt.textContent = "✅ 복사됨 — AI 대화창에 붙여 넣으세요";
      promptBox.style.display = "none";
    } catch {
      promptBox.value = text;
      promptBox.style.display = "block";
      promptBox.select();
      copyPrompt.textContent = "아래 글을 Ctrl+C로 복사하세요";
    }
    setTimeout(() => (copyPrompt.textContent = "📋 AI 요청 문장 복사"), 3000);
  });

  // ---------- ② AI 답 ----------
  const answer = h("textarea", { class: "mk-text mk-answer", attrs: { rows: "8", placeholder: "AI가 준 답(CSV)을 통째로 붙여 넣으세요.\n앞뒤 설명이나 ``` 표시가 섞여 있어도 괜찮아요." } });
  answer.value = draft.answer;
  const result = h("div", { class: "mk-result" });
  const preview = h("ol", { class: "mk-preview" });
  let parsed: ParsedQuiz | null = null;

  // ---------- ③ 쓰기 ----------
  const tryBtn = h("button", { class: "ghost-btn", text: "▶ 혼자 풀기로 미리 풀어 보기" });
  const useBtn = h("button", { class: "big-btn", text: "⚔ 이 문제로 교실 대결" });
  const csvBtn = h("button", { class: "ghost-btn", text: "💾 CSV 내려받기" });
  const jsonBtn = h("button", { class: "ghost-btn", text: "💾 JSON 내려받기" });
  const fileHint = h("div", { class: "mk-hint" });
  const indexLine = h("input", { class: "link-input", attrs: { readonly: "", "aria-label": "index.json에 넣을 줄" } });
  const copyIndex = h("button", { class: "ghost-btn", text: "📋 복사" });
  copyIndex.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(indexLine.value);
      copyIndex.textContent = "✅";
    } catch {
      indexLine.select();
      copyIndex.textContent = "Ctrl+C";
    }
    setTimeout(() => (copyIndex.textContent = "📋 복사"), 2000);
  });
  const actionButtons = [tryBtn, useBtn, csvBtn, jsonBtn, copyIndex];

  function download(name: string, text: string, type: string) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h("a", { attrs: { href: url, download: name } });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    sfx.click();
  }
  const fileBase = () => safeFileName(parsed?.quiz.title ?? "quiz");
  csvBtn.addEventListener("click", () => parsed && download(`${fileBase()}.csv`, quizToCsv(parsed.quiz), "text/csv;charset=utf-8"));
  jsonBtn.addEventListener("click", () => parsed && download(`${fileBase()}.json`, quizToJson(parsed.quiz), "application/json"));
  tryBtn.addEventListener("click", () => {
    if (!parsed) return;
    sfx.click();
    const p = parsed;
    pdf.reset();
    startSolo(root, p.quiz, { onExit: () => startMaker(root, opts) });
  });
  useBtn.addEventListener("click", () => {
    if (!parsed) return;
    sfx.click();
    pdf.reset();
    opts.onUse(parsed);
  });

  function questionCard(q: Question, i: number) {
    const li = h("li", { class: "mk-q" });
    const kind = q.type === "ox" ? "OX" : q.type === "choice" ? "4지선다" : "단답";
    li.append(
      h("div", { class: "mk-qhead" },
        h("span", { class: `mk-kind mk-k-${q.type}`, text: kind }),
        q.difficulty ? h("span", { class: "mk-diff", text: "★".repeat(q.difficulty) }) : null,
        q.video_time ? h("span", { class: "mk-time", text: `🎬 ${q.video_time}` }) : null,
      ),
      // 검사 안내의 "N번째 문제"와 맞게, 원래 줄 번호(q3 → 3)를 쓴다
      h("div", { class: "mk-qtext", text: `${q.id.match(/^q(\d+)$/)?.[1] ?? i + 1}. ${q.question}` }),
    );
    if (q.type === "ox") li.append(h("div", { class: "mk-ans", text: `정답: ${q.answer ? "O" : "X"}` }));
    else if (q.type === "choice") {
      const ul = h("ol", { class: "mk-choices" });
      q.choices.forEach((c, k) => ul.append(h("li", { class: k === q.answer ? "right" : "", text: k === q.answer ? `${c}  ✔` : c })));
      li.append(ul);
    } else li.append(h("div", { class: "mk-ans", text: `정답: ${q.answer.join(" / ")}` }));
    if (q.explanation) li.append(h("div", { class: "mk-exp", text: `💡 ${q.explanation}` }));
    return li;
  }

  function check() {
    clear(result);
    clear(preview);
    parsed = null;
    const text = answer.value;
    if (text.trim() === "") {
      result.append(h("p", { class: "muted", text: "붙여 넣으면 바로 검사해서 아래에 문제를 보여 줘요." }));
    } else {
      const p = parseAiAnswer(text, draft.title.trim() || "새 퀴즈");
      const n = p.quiz.questions.length;
      result.append(h("div", { class: n > 0 ? "qs-title" : "qs-warn", text: n > 0 ? `✅ ${p.quiz.title} — 문제 ${n}개를 읽었어요` : "⚠ 읽은 문제가 없어요" }));
      if (p.issues.length > 0) {
        const ul = h("ul", { class: "issues" });
        for (const is of p.issues) ul.append(h("li", { text: is.at > 0 ? `${is.at}번째 문제: ${is.message}` : is.message }));
        result.append(h("div", { class: "qs-warn", text: `⚠ 고쳐야 할 곳 ${p.issues.length}개 — 읽지 못한 문제는 빼고 써요. 위 칸에서 고치면 바로 다시 검사해요.` }), ul);
      }
      const notes = reviewNotes(p.quiz.questions, total(), draft.source);
      if (notes.length > 0) {
        const ul = h("ul", { class: "mk-notes" });
        for (const t of notes) ul.append(h("li", { text: t }));
        result.append(h("div", { class: "mk-notes-title", text: "👀 한번 확인해 보세요" }), ul);
      }
      if (n > 0) {
        parsed = p;
        p.quiz.questions.forEach((q, i) => preview.append(questionCard(q, i)));
      }
    }
    for (const b of actionButtons) b.toggleAttribute("disabled", !parsed);
    const name = `${fileBase()}.csv`;
    indexLine.value = parsed ? `{ "file": "${name}", "title": ${JSON.stringify(parsed.quiz.title)} },` : "";
    fileHint.textContent = parsed
      ? `학생 링크(혼자 풀기·방탈출)를 만들려면 내려받은 ${name}을 public/quizzes 폴더에 넣고, index.json의 [ ] 안에 아래 줄을 더해요.`
      : "";
  }
  let checkTimer = 0;
  answer.addEventListener("input", () => {
    draft.answer = answer.value;
    save();
    clearTimeout(checkTimer);
    checkTimer = window.setTimeout(check, 250);
  });

  const clearBtn = h("button", { class: "ghost-btn mk-small", text: "비우기" });
  clearBtn.addEventListener("click", () => {
    if (answer.value && !confirm("붙여 넣은 AI 답을 지울까요?")) return;
    answer.value = "";
    draft.answer = "";
    save();
    check();
  });

  root.append(
    h("div", { class: "maker" },
      h("header", { class: "mk-top" },
        h("button", { class: "ghost-btn", text: "← 처음 화면", on: { click: () => { pdf.reset(); opts.onExit(); } } }),
        h("h1", { text: "✍️ 문제 만들기 도우미" }),
        h("span", { class: "mk-hint", text: "첨부 파일과 추출문을 제외한 입력은 자동 저장돼요" }),
      ),
      h("section", { class: "panel mk-step" },
        h("h2", { text: "① AI에게 보낼 요청 문장 만들기" }),
        h("div", { class: "mk-row" }, gradeSel, subjectIn),
        titleIn,
        h("div", { class: "mk-counts" }, num("OX", "ox"), num("4지선다", "choice"), num("단답", "short")),
        totalEl,
        h("div", { class: "mk-boxlabel", text: "문제를 뽑을 자료" }),
        sourcePick,
        pdf.panel,
        boxLabel,
        subs,
        subsInfo,
        guide,
        copyPrompt,
        promptBox,
        h("p", { class: "mk-hint", text: "복사한 문장을 Claude 같은 AI 대화창에 붙여 넣고 보내세요. 무료 대화창으로 충분해요(PDF·사진 첨부는 대화창마다 한도가 있어요)." }),
      ),
      h("section", { class: "panel mk-step" },
        h("h2", {}, "② AI 답 붙여 넣기 ", clearBtn),
        answer,
        result,
        h("div", { class: "mk-warn", text: "⚠ AI는 틀린 정답이나 자료에 없는 내용을 만들 수 있어요. 아래 정답(✔)을 하나씩 확인하고, 고칠 곳은 위 칸에서 바로 고치세요." }),
        preview,
      ),
      h("section", { class: "panel mk-step mk-use" },
        h("h2", { text: "③ 쓰기" }),
        h("div", { class: "mk-actions" }, useBtn, tryBtn),
        h("div", { class: "mk-actions" }, csvBtn, jsonBtn),
        fileHint,
        h("div", { class: "link-row" }, indexLine, copyIndex),
      ),
    ),
  );
  showTotal();
  applySource();
  check();
  window.scrollTo(0, 0);
}

