import { createServer } from "vite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const server = await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,watch:null},appType:"custom"});
try {
  const {parseQuizText,validFile} = await server.ssrLoadModule("/src/engine/loader.ts");
  for(const bad of ["../private.json","x.csv?x","/x.csv","x.txt"]) assert.equal(validFile(bad),false);
  const read = file => readFile("public/quizzes/"+file,"utf8");
  const list = JSON.parse(await read("index.json"));
  assert.ok(Array.isArray(list) && list.length);
  for(const {file,title} of list) {
    assert.ok(validFile(file) && title.trim());
    const {quiz,issues} = parseQuizText(await read(file), file);
    assert.deepEqual(issues,[]);
    assert.ok(quiz.questions.length);
    console.log(file,quiz.questions.length);
  }
  const {publishToGitHub,parseRepo} = await server.ssrLoadModule("/src/publish/github.ts");
  const {quizToCsv} = await server.ssrLoadModule("/src/maker/convert.ts");
  const config={...parseRepo("https://github.com/yunychoi-wq/quiz.git"),branch:"main",token:"test"};
  const db=new Map();
  const original=globalThis.fetch;
  try {
    globalThis.fetch=async(url,options)=>{
      const key=decodeURIComponent(new URL(url).pathname.split("/contents/")[1]);
      if(options.method==="PUT"){
        const body=JSON.parse(options.body);
        if(db.get(key)?.sha!==body.sha) return new Response(null,{status:409});
        db.set(key,{sha:"v"+db.size,content:body.content});
        return Response.json({});
      }
      return db.has(key)?Response.json(db.get(key)):new Response(null,{status:404});
    };
    const csv=quizToCsv(parseQuizText(await read(list[0].file),list[0].file).quiz);
    const upload=(title,overwrite)=>publishToGitHub(config,"교실.csv",csv,title,overwrite,()=>{});
    assert.ok((await upload("첫 수업",false)).ok);
    assert.ok((await upload("중복",false)).exists);
    assert.ok((await upload("복습",true)).ok);
    const saved=key=>Buffer.from(db.get("public/quizzes/"+key).content,"base64").toString();
    assert.equal(saved("교실.csv"),csv);
    assert.deepEqual(parseQuizText(csv,"교실.csv").issues,[]);
    assert.deepEqual(JSON.parse(saved("index.json")),[{file:"교실.csv",title:"복습"}]);
    console.log("Mock GitHub publish, duplicate, overwrite and CSV roundtrip passed");
  } finally { globalThis.fetch=original; }
} finally { await server.close(); }


await import("./scripts/gas-sim.mjs");
