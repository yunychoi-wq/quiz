import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

/**
 * 개발 서버에서만 쓰는 가짜 구글 시트(Apps Script 흉내).
 * - GET  /__mock-sheet?ping=1 → 연결 확인
 * - POST /__mock-sheet        → 한 줄 추가(기록 ID 중복은 한 줄만)
 * - GET  /__mock-sheet?rows=1 → 지금까지 받은 줄
 * - GET  /__mock-sheet?reset=1 → 비우기
 * Apps Script처럼 동시에 처리하는 요청 수에 상한(30)을 두고, 넘으면 BUSY를 돌려준다. ?fail=0.3 으로 무작위 실패율을 줄 수 있다.
 */
function mockSheet(): Plugin {
  const rows: Record<string, unknown>[] = [];
  const ids = new Set<string>();
  let inflight = 0;
  let failRate = 0;
  let maxInflight = 0;
  let busyCount = 0;
  return {
    name: "mock-sheet",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__mock-sheet", (req, res) => {
        const url = new URL(req.url ?? "", "http://x");
        const send = (obj: unknown) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(obj));
        };
        if (req.method === "GET") {
          if (url.searchParams.has("reset")) {
            rows.length = 0;
            ids.clear();
            maxInflight = 0;
            busyCount = 0;
            failRate = Number(url.searchParams.get("fail") ?? 0);
            return send({ ok: true });
          }
          if (url.searchParams.has("rows")) return send({ rows, maxInflight, busyCount });
          return send({ ok: true, app: "quiz-battle", sheet: "가짜 시트(개발용)" });
        }
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          if (inflight >= 30) {
            busyCount++;
            return send({ ok: false, error: "BUSY" });
          }
          inflight++;
          maxInflight = Math.max(maxInflight, inflight);
          setTimeout(() => {
            inflight--;
            if (Math.random() < failRate) {
              res.statusCode = 500;
              return res.end("fail");
            }
            try {
              const d = JSON.parse(body);
              if (!ids.has(d.id)) {
                ids.add(d.id);
                rows.push(d);
              }
              send({ ok: true });
            } catch {
              send({ ok: false, error: "BAD_JSON" });
            }
          }, 300 + Math.random() * 500);
        });
      });
    },
  };
}

/**
 * 개발 서버에서만: [학생용으로 올리기]가 내 컴퓨터의 public/quizzes에 바로 저장한다(배포 사이트에서는 GitHub 저장소로 올린다).
 * POST /__save-quiz {name, text, title, overwrite} → 파일 쓰기 + index.json에 한 줄 추가/제목 갱신
 */
function localQuizSave(): Plugin {
  const dir = fileURLToPath(new URL("./public/quizzes", import.meta.url));
  const NAME_RE = /^[\w가-힣-]{1,60}\.(csv|json)$/;
  return {
    name: "local-quiz-save",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__save-quiz", (req, res) => {
        const send = (status: number, obj: unknown) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(obj));
        };
        if (req.method !== "POST") return send(405, { ok: false });
        let body = "";
        req.on("data", (c) => {
          body += c;
          if (body.length > 1_000_000) req.destroy();
        });
        req.on("end", async () => {
          try {
            const d = JSON.parse(body) as { name?: string; text?: string; title?: string; overwrite?: boolean };
            if (!d.name || d.name.toLowerCase() === 'index.json' || !NAME_RE.test(d.name) || typeof d.text !== "string" || typeof d.title !== "string") return send(400, { ok: false, error: "BAD_REQUEST" });
            const file = path.join(dir, d.name);
            const indexFile = path.join(dir, "index.json");
            const list = JSON.parse(await fs.readFile(indexFile, "utf8")) as { file: string; title: string }[];
            const exists = list.some((e) => e.file === d.name) || (await fs.stat(file).then(() => true, () => false));
            if (exists && !d.overwrite) return send(409, { ok: false, exists: true });
            await fs.writeFile(file, d.text, "utf8");
            const entry = list.find((e) => e.file === d.name);
            if (entry) entry.title = d.title.slice(0, 80);
            else list.push({ file: d.name, title: d.title.slice(0, 80) });
            await fs.writeFile(indexFile, JSON.stringify(list, null, 2) + "\n", "utf8");
            send(200, { ok: true });
          } catch (e) {
            send(500, { ok: false, error: String(e) });
          }
        });
      });
    },
  };
}

function pdfFonts(): Plugin {
  const dir = fileURLToPath(new URL("./node_modules/pdfjs-dist/cmaps/", import.meta.url));
  return {
    name:"pdf-character-maps",
    async buildStart(){
      if(this.meta.watchMode) return;
      for(const name of await fs.readdir(dir)){
        this.emitFile({type:"asset",fileName:"cmaps/"+name,source:await fs.readFile(path.join(dir,name))});
      }
    },
    configureServer(server){
      server.middlewares.use("/cmaps",async(req,res,next)=>{
        const name=req.url?.slice(1)??"";
        if(!/^[a-zA-Z0-9_-]+[.]bcmap$/.test(name))return next();
        try { res.end(await fs.readFile(path.join(dir,name))) } catch {next()}
      });
    }
  };
}

export default defineConfig({
  // 상대 경로: GitHub Pages(https://계정.github.io/저장소/)처럼 어느 하위 주소에 올려도 그대로 돌아간다
  base: "./",
  plugins: [pdfFonts(), mockSheet(), localQuizSave()],
});
