// 결과 화면에 붙는 "선생님께 보내는 중 / 보냈어요 / 못 보냈어요" 표시
import { h } from "../ui";
import { flushPending, sendResult, type GameResult, type Student } from "./sheet";

export interface Reporter {
  sheetId: string;
  student: Student;
}

export function reportBadge(rep: Reporter, result: GameResult): HTMLElement {
  const badge = h("div", { class: "report sending", text: "📨 선생님께 결과를 보내는 중…" });
  void sendResult(rep.sheetId, rep.student, result, (s) => {
    if (s === "sending") return;
    if (s === "sent") {
      badge.className = "report sent";
      badge.textContent = `✅ ${rep.student.no} ${rep.student.name} — 선생님께 보냈어요`;
      return;
    }
    badge.className = "report failed";
    badge.textContent = "";
    const retry = h("button", { class: "ghost-btn", text: "다시 보내기" });
    retry.addEventListener("click", async () => {
      retry.setAttribute("disabled", "");
      retry.textContent = "보내는 중…";
      const sent = await flushPending();
      if (sent > 0) {
        badge.className = "report sent";
        badge.textContent = "✅ 다시 보냈어요";
      } else {
        retry.removeAttribute("disabled");
        retry.textContent = "다시 보내기";
      }
    });
    badge.append(h("span", { text: "⚠ 아직 못 보냈어요. 탭을 닫으면 기록이 사라질 수 있어요. 다시 보내 주세요." }), retry);
  });
  return badge;
}
