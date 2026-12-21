import { h } from "../ui";
import type { QuizListEntry } from "../engine/loader";
import { GhError, guessRepoFromLocation, loadConfig, removable, removeQuiz } from "./github";

export function manageQuiz(entry: QuizListEntry, done:()=>void) {
  if (!removable(entry.file)) return;
  const repo = guessRepoFromLocation();
  if (!repo) return alert("삭제는 배포된 GitHub Pages 사이트에서만 가능합니다.");
  const target = repo.owner + "/" + repo.repo;
  const stored = loadConfig();
  const saved = stored && (stored.owner+"/"+stored.repo).toLowerCase()===target.toLowerCase() ? stored.token : "";
  const dlg = h("dialog",{class:"sheet-dialog remove-dialog"});
  const token = h("input",{class:"link-input",attrs:{
    type:"password",autocomplete:"off","aria-label":"GitHub 토큰",
    placeholder:saved?"저장된 토큰 사용 · 교체할 때만 입력":"github_pat_…"
  }});
  const cancel = h("button",{class:"ghost-btn",text:"취소",on:{click:()=>dlg.close()}});
  const confirm = h("button",{class:"danger-action",text:"GitHub에서 삭제"});
  const msg = h("p",{class:"sheet-msg",attrs:{role:"status"}});
  dlg.append(h("h2",{text:"이 퀴즈를 삭제할까요?"}),
    h("div",{class:"delete-target"},h("strong",{text:entry.title}),h("code",{text:entry.file})),
    h("p",{text:target+"의 문제 파일과 목록에서 삭제합니다. 배포가 끝나면 기존 학생 링크와 QR이 작동하지 않아요. 구글 시트의 결과는 그대로 남습니다."}),
    h("label",{},saved?"GitHub 토큰 연결됨":"GitHub 토큰 · 이 저장소의 Contents 쓰기 권한 필요",token),
    h("small",{text:"여기에 입력한 토큰은 따로 저장하지 않아요."}),msg,
    h("div",{class:"sheet-actions"},cancel,confirm));
  dlg.oncancel=e=>{if(confirm.disabled)e.preventDefault()};
  dlg.onclose=()=>{token.value="";dlg.remove()};
  confirm.onclick=async()=>{
    const key=token.value.trim()||saved;
    if(!key){msg.textContent="교사용 GitHub 토큰을 입력하세요.";token.focus();return}
    confirm.disabled=cancel.disabled=token.disabled=true;
    msg.textContent="저장소와 게시된 파일을 확인하고 있어요…";
    try {
      const res=await fetch(import.meta.env.BASE_URL+"quizzes/"+encodeURIComponent(entry.file),{cache:"no-store"});
      if(!res.ok)throw new GhError("게시된 파일을 찾을 수 없어요. 새로고침해 주세요.");
      await removeQuiz({...repo,branch:"main",token:key},entry.file,entry.title,await res.text());
      dlg.close();
      done();
    } catch(error) {
      msg.textContent=error instanceof GhError?error.message:"처리 결과를 확인하지 못했어요. GitHub에서 목록을 확인하세요.";
      confirm.disabled=cancel.disabled=token.disabled=false;
    }
  };
  document.body.append(dlg);
  dlg.showModal();
  if(saved)cancel.focus();else token.focus();
}

