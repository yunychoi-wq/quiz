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
    const {removeQuiz,removable}=await server.ssrLoadModule("/src/publish/github.ts");
    assert.equal(removable("sample-water-cycle.csv"),false);
    assert.equal(removable("../test.csv"),false);
    assert.equal(removable("index.json"),false);
    const readMock=globalThis.fetch;
    const writes=[];
    globalThis.fetch=async(url,opts)=>{
      if(url.endsWith("/commits/main"))return Response.json({sha:"head",commit:{tree:{sha:"base"}}});
      if(url.includes("/contents/"))return readMock(url,opts);
      writes.push([opts.method,JSON.parse(opts.body)]);
      return Response.json({sha:writes.length===1?"tree":"commit"});
    };
    await assert.rejects(removeQuiz(config,"교실.csv","복습",csv+"modified"));
    await assert.rejects(removeQuiz(config,"교실.csv","제목 변경",csv));
    assert.equal(writes.length,0);
    await removeQuiz(config,"교실.csv","복습",csv);
    assert.deepEqual(writes.map(w=>w[0]),["POST","POST","PATCH"]);
    assert.equal(writes[0][1].tree[0].sha,null);
    assert.equal(writes[0][1].tree[0].path,"public/quizzes/교실.csv");
    assert.deepEqual(JSON.parse(writes[0][1].tree[1].content),[]);
    assert.deepEqual(writes[1][1].parents,["head"]);
    assert.deepEqual(writes[2][1],{sha:"commit",force:false});
    console.log("Mock deletion and conflict checks passed");
  } finally { globalThis.fetch=original; }
} finally { await server.close(); }


await import("./scripts/gas-sim.mjs");

