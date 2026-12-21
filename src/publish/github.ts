// 선생님 브라우저에서 GitHub 저장소의 public/quizzes에 퀴즈를 올린다(서버 없음).
// GitHub API는 브라우저에서 바로 부를 수 있다(CORS 허용). 토큰은 선생님이 만든 "이 저장소 Contents 쓰기"만 되는 fine-grained 토큰.
// 올리면 main에 커밋 → GitHub Actions가 1~2분 안에 사이트에 반영한다.

export interface GhConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
}

const KEY = "qb-gh";
const API = "https://api.github.com";
const NAME_RE = /^[A-Za-z0-9-]{1,39}$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** "https://github.com/계정/저장소", "계정/저장소" 모두 받는다 */
export function parseRepo(input: string): { owner: string; repo: string } | null {
  const s = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m = s.match(/^(?:https?:\/\/github\.com\/)?([^/\s]+)\/([^/\s]+)$/);
  if (!m || !NAME_RE.test(m[1]) || !REPO_RE.test(m[2])) return null;
  return { owner: m[1], repo: m[2] };
}

/** GitHub Pages 주소(계정.github.io/저장소/)에서 열렸으면 저장소를 짐작한다 */
export function guessRepoFromLocation(): { owner: string; repo: string } | null {
  const m = location.hostname.match(/^([A-Za-z0-9-]+)\.github\.io$/);
  if (!m) return null;
  const first = location.pathname.split("/").filter(Boolean)[0];
  return { owner: m[1], repo: first ?? `${m[1]}.github.io` };
}

export function loadConfig(): GhConfig | null {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const c = JSON.parse(store.getItem(KEY) ?? "null");
      if (c && typeof c.owner === "string" && typeof c.repo === "string" && typeof c.token === "string") {
        return { owner: c.owner, repo: c.repo, branch: typeof c.branch === "string" && c.branch ? c.branch : "main", token: c.token };
      }
    } catch {
      /* 무시 */
    }
  }
  return null;
}

/** remember=false면 이 탭을 닫을 때까지만 기억(같이 쓰는 컴퓨터) */
export function saveConfig(cfg: GhConfig | null, remember = false) {
  localStorage.removeItem(KEY);
  sessionStorage.removeItem(KEY);
  if (cfg) (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(cfg));
}

export class GhError extends Error {}

async function gh(cfg: GhConfig, path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API}/repos/${cfg.owner}/${cfg.repo}${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${cfg.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
    });
  } catch {
    throw new GhError("GitHub에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
  }
  if (res.status === 401) throw new GhError("토큰이 맞지 않거나 기한이 지났어요. [저장소 바꾸기]에서 토큰을 다시 넣어 주세요.");
  if (res.status === 403) throw new GhError("토큰에 쓰기 권한이 없어요. 토큰의 Contents 권한을 'Read and write'로 만들어 주세요.");
  return res;
}

/** 연결 확인: 저장소가 보이고 쓰기 권한이 있는지 */
export async function checkRepo(cfg: GhConfig): Promise<void> {
  const res = await gh(cfg, "");
  if (res.status === 404) throw new GhError("저장소를 찾지 못했어요. 주소가 맞는지, 토큰을 만들 때 이 저장소를 골랐는지 확인해 주세요.");
  if (!res.ok) throw new GhError(`GitHub 오류(${res.status})`);
  const d = (await res.json()) as { permissions?: { push?: boolean } };
  if (d.permissions && d.permissions.push === false) throw new GhError("이 토큰으로는 저장소에 쓸 수 없어요. Contents 권한을 'Read and write'로 만들어 주세요.");
}

function encodePath(p: string) {
  return p.split("/").map(encodeURIComponent).join("/");
}

function toBase64(text: string) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string) {
  const bin = atob(b64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function getFile(cfg: GhConfig, path: string): Promise<{ sha: string; text: string } | null> {
  const res = await gh(cfg, `/contents/${encodePath(path)}?ref=${encodeURIComponent(cfg.branch)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GhError(`GitHub 오류(${res.status}) — ${path}`);
  const d = (await res.json()) as { sha: string; content?: string };
  return { sha: d.sha, text: d.content ? fromBase64(d.content) : "" };
}

async function putFile(cfg: GhConfig, path: string, text: string, message: string, sha?: string) {
  const res = await gh(cfg, `/contents/${encodePath(path)}`, {
    method: "PUT",
    body: JSON.stringify({ message, content: toBase64(text), branch: cfg.branch, ...(sha ? { sha } : {}) }),
  });
  if (res.status === 409 || res.status === 422) return false; // 그사이 바뀜 → 다시
  if (!res.ok) throw new GhError(`GitHub에 쓰지 못했어요(${res.status}) — ${path}`);
  return true;
}

export type PublishResult = { ok: true } | { ok: false; exists: true };

/**
 * public/quizzes/{name}을 쓰고 index.json에 한 줄을 더한다(있으면 제목만 바꾼다).
 * 같은 이름이 있고 overwrite가 아니면 {exists:true}.
 */
export async function publishToGitHub(cfg: GhConfig, name: string, text: string, title: string, overwrite: boolean, onStep: (s: string) => void): Promise<PublishResult> {
  const quizPath = `public/quizzes/${name}`;
  onStep("저장소를 확인하는 중…");
  const [index, existing] = await Promise.all([getFile(cfg, "public/quizzes/index.json"), getFile(cfg, quizPath)]);
  let list: { file: string; title: string }[] = [];
  if (index) {
    try {
      const v = JSON.parse(index.text);
      if (!Array.isArray(v)) throw new Error(); else list = v;
    } catch {
      throw new GhError("저장소의 public/quizzes/index.json이 깨져 있어요. GitHub에서 열어 고쳐 주세요.");
    }
  }
  if ((existing || list.some((e) => e.file === name)) && !overwrite) return { ok: false, exists: true };

  onStep("퀴즈 파일을 올리는 중…");
  if (!(await putFile(cfg, quizPath, text, `퀴즈 올리기: ${title}`, existing?.sha))) {
    if (!overwrite) return { ok: false, exists: true };
    throw new GhError("다른 변경이 있어요. 최신 파일을 확인하고 다시 올려 주세요.");
  }

  onStep("목록(index.json)에 더하는 중…");
  // 그사이 다른 선생님이 목록을 바꿨으면 다시 읽어서 한 번 더
  for (let tries = 0; tries < 3; tries++) {
    const cur = tries === 0 ? index : await getFile(cfg, "public/quizzes/index.json");
    let l: { file: string; title: string }[] = [];
    try {
      const v = cur ? JSON.parse(cur.text) : [];
      if (!Array.isArray(v)) throw new Error(); else l = v;
    } catch {
      throw new GhError("목록 형식을 확인해 주세요.");
    }
    const entry = l.find((e) => e.file === name);
    if (entry) entry.title = title;
    else l.push({ file: name, title });
    if (await putFile(cfg, "public/quizzes/index.json", JSON.stringify(l, null, 2) + "\n", `퀴즈 목록에 더하기: ${title}`, cur?.sha)) return { ok: true };
  }
  throw new GhError("목록(index.json)을 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.");
}

export function removable(file: string) {
  return /^[\w가-힣-]{1,60}\.csv$/i.test(file) && file !== "sample-water-cycle.csv";
}

// 같은 커밋에서 읽은 목록과 파일만 변경한다. main이 먼저 변경되면 강제 갱신하지 않는다.
export async function removeQuiz(cfg: GhConfig, file: string, title: string, displayed: string) {
  if (!removable(file) || cfg.branch !== "main") throw new GhError("직접 올린 CSV 퀴즈만 삭제할 수 있어요.");
  async function request(path: string, body?: object, method = "POST") {
    const res = await gh(cfg, path, body ? { method, body: JSON.stringify(body) } : {});
    if (!res.ok) throw new GhError(
      [409,422].includes(res.status) ? "저장소가 변경됐거나 수정이 제한돼요. 새로고침 후 다시 확인하세요."
      : "GitHub 요청 실패 (" + res.status + "). 저장소와 토큰 권한을 확인하세요.");
    return res.json();
  }
  const head = await request("/commits/main");
  const snapshot = { ...cfg, branch: head.sha };
  const path = "public/quizzes/" + file;
  const indexPath = "public/quizzes/index.json";
  const [index,quiz] = await Promise.all([getFile(snapshot,indexPath),getFile(snapshot,path)]);
  const changed = new GhError("사이트와 GitHub의 문제가 달라요. 배포가 끝나면 새로고침해 주세요.");
  if (!index || !quiz || !quiz.text || quiz.text !== displayed.replace(/^\uFEFF/, "")) throw changed;
  const list = JSON.parse(index.text);
  if (!Array.isArray(list) || !list.every(e=>typeof e?.file==="string" && typeof e.title==="string")) throw changed;
  const targets = list.filter(e=>e.file===file);
  if (targets.length !== 1 || targets[0].title !== title) throw changed;
  const remaining = list.filter(e=>e.file!==file);
  const tree = await request("/git/trees", {
    base_tree: head.commit.tree.sha,
    tree: [
      { path, mode:"100644", type:"blob", sha:null },
      { path:indexPath, mode:"100644", type:"blob", content:JSON.stringify(remaining,null,2)+"\n" }
    ]
  });
  const commit = await request("/git/commits", {
    message:"퀴즈 삭제: "+title, tree:tree.sha, parents:[head.sha]
  });
  await request("/git/refs/heads/main",{sha:commit.sha,force:false},"PATCH");
}

