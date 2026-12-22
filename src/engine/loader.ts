// JSON·CSV 문제 파일을 읽어 같은 Quiz 형식으로 바꾼다.
import { validateQuiz, type ParsedQuiz } from "./quiz-schema";

export interface QuizListEntry {
  file: string;
  title: string;
}

export function validFile(file: string) {
  return /^[\w가-힣 .-]+(?:\/[\w가-힣 .-]+)*\.(json|csv)$/i.test(file)
    && !file.includes("..") && !file.split("/").includes(".");
}

export async function loadQuizList(fresh = false): Promise<QuizListEntry[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}quizzes/index.json${fresh ? "?t="+Date.now() : ""}`, { cache: "no-store" });
  if (!res.ok) throw new Error("문제 목록(quizzes/index.json)을 읽지 못했어요.");
  const data: unknown = await res.json();
  if (!Array.isArray(data)) return [];
  return data
    .filter((e): e is QuizListEntry => typeof e?.file === "string" && typeof e?.title === "string")
    .filter((e) => validFile(e.file));
}

export async function loadQuizFile(file: string, fresh = false): Promise<ParsedQuiz> {
  if (!validFile(file)) throw new Error("문제 파일 주소를 확인하세요.");
  const res = await fetch(`${import.meta.env.BASE_URL}quizzes/${encodeURI(file)}${fresh ? "?t="+Date.now() : ""}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`문제 파일 ${file}을 읽지 못했어요.`);
  const text = await res.text();
  return parseQuizText(text, file);
}

/** 사용자가 끌어다 놓은 파일도 같은 길로 읽는다 */
export function parseQuizText(text: string, fileName: string): ParsedQuiz {
  const title = fileName.replace(/^.*[\\/]/, "").replace(/\.(json|csv)$/i, "");
  if (/\.csv$/i.test(fileName)) return parseCsvQuiz(text, title);
  try {
    return validateQuiz(JSON.parse(text.replace(/^﻿/, "")), title);
  } catch {
    return { quiz: { title, questions: [] }, issues: [{ at: 0, message: "JSON 형식이 깨져 있어요." }] };
  }
}

/** RFC 4180 방식 CSV(따옴표 안 쉼표·줄바꿈 허용) */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/**
 * CSV 열: type,question,choice1,choice2,choice3,choice4,answer,explanation,video_time,difficulty
 * 첫 줄 머리글의 이름으로 열을 찾으므로 순서가 달라도 된다. 첫 줄이 "# 제목"이면 퀴즈 제목으로 쓴다.
 */
export function parseCsvQuiz(text: string, fallbackTitle: string): ParsedQuiz {
  const rows = parseCsv(text);
  let title = fallbackTitle;
  if (rows[0]?.[0]?.startsWith("#")) {
    title = rows.shift()![0].replace(/^#\s*/, "") || fallbackTitle;
  }
  const header = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const choiceCols = header.map((h, i) => (/^choice\d$/.test(h) ? i : -1)).filter((i) => i >= 0);

  const questions = rows.map((r, i) => {
    const get = (name: string) => {
      const idx = col(name);
      return idx >= 0 ? (r[idx] ?? "").trim() : "";
    };
    const type = get("type").toLowerCase();
    const answer = get("answer");
    const choices = choiceCols.map((c) => (r[c] ?? "").trim()).filter((c) => c !== "");
    const diff = Number(get("difficulty"));
    return {
      id: `q${i + 1}`,
      type,
      question: get("question"),
      choices,
      answer:
        type === "choice"
          ? /^\d+$/.test(answer)
            ? Number(answer) - 1
            : -1
          : type === "short"
            ? answer.split("|")
            : answer,
      explanation: get("explanation"),
      video_time: get("video_time"),
      difficulty: Number.isInteger(diff) ? diff : undefined,
    };
  });
  return validateQuiz({ title, questions }, fallbackTitle);
}

