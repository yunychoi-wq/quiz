// 문제 형식은 이 파일 한곳에서만 정한다. 게임 모드·불러오기·검사가 모두 이것을 쓴다.

export type QuestionType = "ox" | "choice" | "short";

export interface QuizSource {
  video?: string;
  subject?: string;
  grade?: number;
}

interface BaseQuestion {
  id: string;
  question: string;
  explanation?: string;
  /** 근거 장면 "mm:ss" (또는 "h:mm:ss") */
  video_time?: string;
  difficulty?: 1 | 2 | 3;
}

export interface OxQuestion extends BaseQuestion {
  type: "ox";
  answer: boolean; // true = O
}

export interface ChoiceQuestion extends BaseQuestion {
  type: "choice";
  choices: string[]; // 2~5개
  answer: number; // 0부터 시작하는 정답 보기 번호
}

export interface ShortQuestion extends BaseQuestion {
  type: "short";
  answer: string[]; // 인정하는 답 여러 개
}

export type Question = OxQuestion | ChoiceQuestion | ShortQuestion;

export interface Quiz {
  title: string;
  source?: QuizSource;
  questions: Question[];
}

export interface QuizIssue {
  /** 몇 번째 문제(1부터). CSV면 머리글 다음 줄부터 센 번호 */
  at: number;
  message: string;
}

export interface ParsedQuiz {
  quiz: Quiz;
  issues: QuizIssue[];
}

const MAX_QUESTIONS = 200;
const MAX_TEXT = 500;

/** 단답 비교용: 띄어쓰기·대소문자·끝 문장부호 무시 */
export function normalizeShort(s: string): string {
  return s.replace(/\s+/g, "").replace(/[.?!。]+$/, "").toLowerCase();
}

export function isCorrect(q: Question, given: boolean | number | string): boolean {
  switch (q.type) {
    case "ox":
      return given === q.answer;
    case "choice":
      return given === q.answer;
    case "short":
      return typeof given === "string" && q.answer.some((a) => normalizeShort(a) === normalizeShort(given));
  }
}

export function videoTimeToSeconds(t: string | undefined): number | null {
  if (!t) return null;
  const parts = t.trim().split(":").map((p) => Number(p));
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isInteger(n) || n < 0)) return null;
  // 분·초 칸은 0~59 (맨 앞 칸은 90:00 처럼 커도 된다)
  if (parts.slice(1).some((n) => n > 59)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/**
 * 아무 모양의 값(JSON에서 읽은 것)을 검사해서 Quiz로 바꾼다.
 * 잘못된 문제는 issues에 이유를 남기고 빼며, 조용히 버리지 않는다.
 */
export function validateQuiz(raw: unknown, fallbackTitle = "이름 없는 퀴즈"): ParsedQuiz {
  const issues: QuizIssue[] = [];
  const obj = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const title = str(obj.title) ?? fallbackTitle;
  const rawQs = Array.isArray(obj.questions) ? obj.questions : [];
  if (!Array.isArray(obj.questions)) issues.push({ at: 0, message: "questions 목록이 없어요." });

  const questions: Question[] = [];
  const seen = new Set<string>();
  rawQs.slice(0, MAX_QUESTIONS).forEach((rq, i) => {
    const at = i + 1;
    const q = validateQuestion(rq, at, issues);
    if (!q) return;
    if (seen.has(q.id)) {
      q.id = `${q.id}-${at}`;
    }
    seen.add(q.id);
    questions.push(q);
  });
  if (rawQs.length > MAX_QUESTIONS) {
    issues.push({ at: MAX_QUESTIONS + 1, message: `문제는 ${MAX_QUESTIONS}개까지만 불러와요.` });
  }

  let source: QuizSource | undefined;
  if (typeof obj.source === "object" && obj.source !== null) {
    const s = obj.source as Record<string, unknown>;
    source = {
      video: str(s.video) ?? undefined,
      subject: str(s.subject) ?? undefined,
      grade: typeof s.grade === "number" ? s.grade : undefined,
    };
  }
  return { quiz: { title, source, questions }, issues };
}

function validateQuestion(raw: unknown, at: number, issues: QuizIssue[]): Question | null {
  const fail = (message: string) => {
    issues.push({ at, message });
    return null;
  };
  if (typeof raw !== "object" || raw === null) return fail("문제 모양이 아니에요.");
  const r = raw as Record<string, unknown>;
  const question = str(r.question);
  if (!question) return fail("문제 글(question)이 비어 있어요.");
  if (question.length > MAX_TEXT) return fail(`문제 글이 ${MAX_TEXT}자를 넘어요.`);

  const base: BaseQuestion = {
    id: str(r.id) ?? `q${at}`,
    question,
    explanation: str(r.explanation) ?? undefined,
    video_time: str(r.video_time) ?? undefined,
    difficulty: r.difficulty === 1 || r.difficulty === 2 || r.difficulty === 3 ? r.difficulty : undefined,
  };
  if (base.video_time && videoTimeToSeconds(base.video_time) === null) {
    issues.push({ at, message: `video_time "${base.video_time}"은 mm:ss 형식이 아니라서 뺐어요.` });
    base.video_time = undefined;
  }

  switch (r.type) {
    case "ox": {
      if (typeof r.answer === "boolean") return { ...base, type: "ox", answer: r.answer };
      const a = typeof r.answer === "string" ? r.answer.trim().toUpperCase() : "";
      if (a === "O" || a === "X") return { ...base, type: "ox", answer: a === "O" };
      return fail("ox 문제의 정답은 O 또는 X여야 해요.");
    }
    case "choice": {
      const choices = Array.isArray(r.choices) ? r.choices.map(str).filter((c): c is string => c !== null) : [];
      if (choices.length < 2 || choices.length > 5) return fail("보기는 2~5개여야 해요.");
      if (typeof r.answer !== "number" || !Number.isInteger(r.answer) || r.answer < 0 || r.answer >= choices.length) {
        return fail("choice 문제의 정답 번호가 보기 범위를 벗어나요.");
      }
      return { ...base, type: "choice", choices, answer: r.answer };
    }
    case "short": {
      const list = Array.isArray(r.answer) ? r.answer : [r.answer];
      const answers = list.map(str).filter((a): a is string => a !== null);
      if (answers.length === 0) return fail("short 문제의 정답이 비어 있어요.");
      return { ...base, type: "short", answer: answers };
    }
    default:
      return fail(`문제 종류 "${String(r.type)}"을 몰라요. ox, choice, short 중 하나로 써 주세요.`);
  }
}
