// 선생님 시작 화면의 "결과를 구글 시트로 모으기" 연결 창
import scriptCode from "../../apps-script/Code.gs?raw";
import { sfx } from "../fx";
import { clear, h } from "../ui";
import { getTeacherSheetId, idFromUrl, MOCK_ID, ping, setTeacherSheetId, urlFromId } from "./sheet";

/** 학생 링크 상자 안에 넣는 한 줄: 지금 연결 상태 + [연결하기/바꾸기] */
export function sheetStatusRow(onChange: () => void): HTMLElement {
  const row = h("div", { class: "sheet-row" });
  const render = () => {
    clear(row);
    const id = getTeacherSheetId();
    row.append(
      h("span", { text: id ? "📊 결과를 구글 시트로 모아요" : "📊 결과 모으기: 꺼짐 (점수는 학생 기기에만)" }),
      h("button", { class: "ghost-btn", text: id ? "바꾸기" : "구글 시트 연결", on: { click: () => openSetup(() => (render(), onChange())) } }),
    );
  };
  render();
  return row;
}

function openSetup(onDone: () => void) {
  const dlg = h("dialog", { class: "sheet-dialog" });
  const close = () => {
    dlg.close();
    dlg.remove();
  };
  const copyBtn = h("button", { class: "ghost-btn", text: "📋 스크립트 코드 복사" });
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(scriptCode);
      copyBtn.textContent = "✅ 복사됨 — Apps Script에 붙여 넣으세요";
    } catch {
      code.style.display = "block";
      code.select();
      copyBtn.textContent = "아래 글을 Ctrl+C로 복사하세요";
    }
  });
  const code = h("textarea", { class: "sheet-code", attrs: { readonly: "", rows: "6" } });
  code.value = scriptCode;
  code.style.display = "none";

  const current = getTeacherSheetId();
  const input = h("input", { class: "link-input", attrs: { type: "url", placeholder: "https://script.google.com/macros/s/…/exec" } });
  input.value = current ? (urlFromId(current) ?? "") : "";
  const msg = h("div", { class: "sheet-msg" });
  const check = h("button", { class: "big-btn", text: "연결 확인 후 저장" });
  check.addEventListener("click", async () => {
    const raw = input.value.trim();
    const id = import.meta.env.DEV && raw === "mock" ? MOCK_ID : idFromUrl(raw);
    if (!id) {
      msg.className = "sheet-msg bad";
      msg.textContent = "웹 앱 주소(https://script.google.com/macros/s/…/exec)를 붙여 넣어 주세요.";
      return;
    }
    check.setAttribute("disabled", "");
    check.textContent = "확인하는 중…";
    check.classList.add("busy");
    const r = await ping(id);
    check.removeAttribute("disabled");
    check.classList.remove("busy");
    check.textContent = "연결 확인 후 저장";
    if (r.ok) {
      setTeacherSheetId(id);
      sfx.correct();
      msg.className = "sheet-msg good";
      msg.textContent = `✅ 연결됐어요: "${r.sheet}" 시트. 이제 학생 링크에 결과 보내기가 들어가요. 링크를 다시 복사해 주세요.`;
      onDone();
    } else {
      msg.className = "sheet-msg bad";
      msg.textContent = r.message;
    }
  });
  const off = h("button", { class: "ghost-btn", text: "연결 끊기" });
  off.addEventListener("click", () => {
    setTeacherSheetId(null);
    input.value = "";
    msg.className = "sheet-msg";
    msg.textContent = "연결을 끊었어요. 이미 나눠 준 링크의 학생 결과는 계속 그 시트로 가요(스크립트 배포를 '보관'하면 멈춰요).";
    onDone();
  });

  dlg.append(
    h("h2", { text: "📊 결과를 구글 시트로 모으기" }),
    h("p", { class: "muted", text: "무료예요. 선생님 구글 계정의 시트에 학생 한 명이 한 판 끝낼 때마다 한 줄씩 쌓여요." }),
    h("ol", { class: "sheet-steps" },
      h("li", {}, "구글 시트를 새로 만들고 ", h("b", { text: "[확장 프로그램] → [Apps Script]" }), "를 열어요."),
      h("li", {}, "원래 있던 코드를 지우고 아래 코드를 붙여 넣은 뒤 저장해요. ", copyBtn, code),
      h("li", {}, h("b", { text: "[배포] → [새 배포] → 웹 앱" }), " · 실행: ", h("b", { text: "나" }), " · 액세스 권한: ", h("b", { text: "모든 사용자" })),
      h("li", {}, "권한을 허용하고, 나온 ", h("b", { text: "웹 앱 URL" }), "을 아래에 붙여 넣어요."),
    ),
    input,
    h("div", { class: "sheet-actions" }, check, current ? off : null, h("button", { class: "ghost-btn", text: "닫기", on: { click: close } })),
    msg,
    h("p", { class: "muted small", text: "학생이 낸 번호·이름·점수·틀린 문제만 가요. 같은 결과가 두 번 가도 시트에는 한 줄만 남아요." }),
  );
  document.body.append(dlg);
  dlg.showModal();
  dlg.addEventListener("close", () => dlg.remove());
}
