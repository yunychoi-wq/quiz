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
} finally { await server.close(); }

