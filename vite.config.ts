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

export default defineConfig({
  // 상대 경로: GitHub Pages(https://계정.github.io/저장소/)처럼 어느 하위 주소에 올려도 그대로 돌아간다
  base: "./",
  plugins: [mockSheet()],
});
