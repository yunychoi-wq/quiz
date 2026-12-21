import { h } from "../ui";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";

export function pdfPicker(){
  const input=h("input",{attrs:{type:"file",accept:".pdf,application/pdf",hidden:""}});
  const choose=h("button",{class:"pdf-pick",text:"📎 PDF 파일 첨부"});
  const remove=h("button",{class:"ghost-btn",text:"첨부 해제"});
  const status=h("div",{attrs:{role:"status"}});
  const name=h("strong");
  const from=h("input",{attrs:{type:"number",min:"1","aria-label":"시작 쪽"}});
  const to=h("input",{attrs:{type:"number",min:"1","aria-label":"끝 쪽"}});
  const range=h("div",{class:"pdf-range"},from,"쪽부터",to,"쪽까지");
  const preview=h("textarea",{class:"mk-text",attrs:{rows:"6","aria-label":"PDF에서 읽은 글"}});
  const panel=h("div",{class:"pdf-panel"},input,h("div",{class:"pdf-actions"},choose,remove),name,range,status,preview,
    h("small",{text:"이 기기에서만 읽어요. 복사하면 아래 요청과 추출한 글이 함께 들어갑니다. 원본과 추출문은 자동 저장되지 않아요."}));
  let job:PDFDocumentLoadingTask|undefined, doc:PDFDocumentProxy|undefined, seq=0, reading=false;
  function reset(){
    seq++;void job?.destroy();job=undefined;doc=undefined;reading=false;
    choose.textContent="📎 PDF 파일 첨부";name.textContent="";preview.value="";
    status.textContent="또는 PDF 파일을 여기로 끌어 놓으세요.";
    range.hidden=preview.hidden=remove.hidden=true;
  }
  async function extract(){
    const source=doc;
    if(!source)return;
    const turn=++seq,a=from.valueAsNumber,b=to.valueAsNumber;
    reading=false;preview.value="";preview.hidden=true;
    if(!Number.isInteger(a)||!Number.isInteger(b)||a<1||b<a||b>source.numPages){
      status.textContent="쪽 범위를 1~"+source.numPages+" 안에서 확인하세요.";return;
    }
    reading=true;
    const parts:string[]=[],empty:number[]=[];
    try{
      for(let i=a;i<=b;i++){
        status.textContent="글을 읽는 중 · "+i+" / "+b+"쪽";
        const page=await source.getPage(i);
        if(turn!==seq)return;
        const data=await page.getTextContent();
        if(turn!==seq)return;
        const text=data.items.map(t=>"str" in t?t.str+(t.hasEOL?"\n":" "):"").join("").trim();
        if(text)parts.push("["+i+"쪽]\n"+text);else empty.push(i);
        page.cleanup();
      }
      preview.value=parts.join("\n\n");preview.hidden=!parts.length;
      status.textContent=parts.length?"추출 완료 · "+parts.length+"쪽 · "+preview.value.length.toLocaleString()+"자 · 아래 글을 수정할 수 있어요."+(empty.length?" 글자가 없는 "+empty.length+"쪽은 제외했어요.":""):"글자를 찾지 못했어요. 스캔 자료는 원본을 AI 대화창에 직접 첨부하세요.";
    }catch{if(turn===seq)status.textContent="선택한 쪽을 읽을 수 없어요. 범위를 조정하거나 원본을 AI에 첨부하세요."}
    finally{if(turn===seq)reading=false}
  }
  async function open(file:File){
    reset();
    if(!/\.pdf$/i.test(file.name)&&file.type!=="application/pdf"){status.textContent="PDF 파일을 선택하세요.";return}
    const turn=seq;reading=true;name.textContent=file.name;remove.hidden=false;
    choose.textContent="PDF 바꾸기";status.textContent="PDF를 여는 중…";
    try{
      const [pdf,worker,bytes]=await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"),import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),file.arrayBuffer()]);
      if(turn!==seq)return;
      pdf.GlobalWorkerOptions.workerSrc=worker.default;
      job=pdf.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,cMapUrl:new URL("./cmaps/",location.href).href,cMapPacked:true});
      const loaded=await job.promise;
      if(turn!==seq)return;
      doc=loaded;name.textContent=file.name+" · 총 "+doc.numPages+"쪽";
      from.max=to.max=String(doc.numPages);from.value="1";to.value=String(doc.numPages);
      range.hidden=false;
      await extract();
    }catch(e){
      if(turn!==seq)return;
      reading=false;
      status.textContent=e instanceof Error&&e.name==="PasswordException"?"암호가 없는 PDF를 선택하세요.":"파일을 읽지 못했어요. PDF를 확인하거나 원본을 AI에 직접 첨부하세요.";
    }
  }
  choose.onclick=()=>input.click();
  input.onchange=()=>{const f=input.files?.[0];input.value="";if(f)void open(f)};
  remove.onclick=reset;from.oninput=to.oninput=()=>void extract();
  panel.ondragover=e=>{e.preventDefault();panel.classList.add("drag")};
  panel.ondragleave=()=>panel.classList.remove("drag");
  panel.ondrop=e=>{e.preventDefault();panel.classList.remove("drag");const f=e.dataTransfer?.files[0];if(f)void open(f)};
  reset();
  return {panel,reset,read:()=>{
    if(reading){status.textContent="읽기가 끝나면 다시 복사해 주세요.";return null}
    if(doc&&!preview.value.trim()&&!confirm("읽은 글이 없어요. 원본을 AI 대화창에 직접 첨부하는 요청 문장만 복사할까요?"))return null;
    return preview.value.trim();
  }};
}
