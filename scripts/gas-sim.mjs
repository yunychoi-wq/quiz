// Code.gs를 가짜 구글 서비스 위에서 돌려 본다: 처음 탭 만들기, 같은 ID 두 번, 줄 추가 실패 후 다시 보내기
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(process.argv[2] || "apps-script/Code.gs", "utf8");
const rows = []; let sheetExists = false; let failNext = false; let inserts = 0;
const cacheStore = new Map(); let locked = false;
const sheet = {
  appendRow(r) { if (failNext) { failNext = false; throw new Error("x"); } rows.push(r); },
  setFrozenRows() {}, getLastRow: () => rows.length,
  getRange: (r, c, n) => ({ setFontWeight() {}, getValues: () => rows.slice(r - 1, r - 1 + n).map((x) => [x[c - 1]]) }),
};
const ctx = {
  SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getName: () => "s", getSheetByName: () => (sheetExists ? sheet : null), insertSheet: () => { inserts++; sheetExists = true; return sheet; } }) },
  LockService: { getScriptLock: () => ({ tryLock() { if(locked)return false;locked=true;return true; }, waitLock() { if (locked) throw new Error("busy"); locked = true; }, releaseLock() { locked = false; } }) },
  CacheService: { getScriptCache: () => ({ get: (k) => cacheStore.get(k) ?? null, put: (k, v) => cacheStore.set(k, v), remove: (k) => cacheStore.delete(k) }) },
  ContentService: { MimeType: { JSON: 1 }, createTextOutput: (s) => ({ setMimeType: () => JSON.parse(s) }) },
};
vm.createContext(ctx); vm.runInContext(src, ctx);
const post = (o) => ctx.doPost({ postData: { contents: JSON.stringify({ app: "quiz-battle", quiz: "q", mode: "solo", no: "1", name: "=a", score: 1, ...o }) } });
const out = [];
out.push(["첫 결과(탭 만들기)", post({ id: "aaaaaaaa1" })]);
out.push(["같은 ID 다시", post({ id: "aaaaaaaa1" })]);
failNext = true;
out.push(["줄 추가 실패", post({ id: "bbbbbbbb2" })]);
out.push(["실패 뒤 다시", post({ id: "bbbbbbbb2" })]);
cacheStore.clear();
out.push(["6시간 뒤 같은 ID, 나중 보내기(시트로 거름)", post({ id: "aaaaaaaa1", late: true })]);
out.push(["나중 보내기, 새 ID", post({ id: "cccccccc3", late: true })]);
out.push(["잘못된 요청", post({ id: "x" })]);
console.log(out.map(([a, b]) => `${a}: ${JSON.stringify(b)}`).join("\n"));
console.log(`탭 만든 횟수 ${inserts}, 줄 수 ${rows.length} (머리줄 포함), 이름 칸 ${JSON.stringify(rows[1]?.[4])}, 잠금 남음 ${locked}`);

import assert from "node:assert/strict";
assert.deepEqual(out.map(x=>x[1].ok),[true,true,false,true,true,true,false]);
assert.equal(rows.length,4);
assert.equal(rows[1][4],"'=a");
assert.equal(ctx.doGet().ver,"result-v2");
cacheStore.set("rid_pending01","pending");
assert.equal(post({id:"pending01"}).error,"IN_PROGRESS");
assert.equal(post({id:"-abcdefghi"}).ok,false);
for(let i=0;i<200;i++)assert.equal(post({id:"student_"+i}).ok,true);
assert.equal(rows.length,204);
assert.equal(locked,false);
console.log("200 simulated rows OK");

