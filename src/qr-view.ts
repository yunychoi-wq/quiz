// 학생 링크 QR 크게 보기(교실 TV·프로젝터용). QR은 브라우저에서 qrcode 패키지(MIT)로 만든다 — 외부 QR 서비스 없음.
// 학생 화면 묶음이 커지지 않게 qrcode는 누를 때만 불러온다.
import { DEFAULT_SHEET, ping } from "./results/sheet";
import { sfx } from "./fx";
import { h } from "./ui";

export interface QrInfo {
  attendance?: HTMLElement;
  url: string;
  title: string; // 퀴즈 제목
  badge: string; // 예: "📱 혼자 풀기"
  tone: "solo" | "escape";
  collecting: boolean; // 결과를 시트로 모으는 링크인지
}

export async function showQr(info: QrInfo) {
  const { default: QRCode } = await import("qrcode");
  // 화면에 띄우는 QR은 긁힐 일이 없어서, 링크가 길면(시트 주소 포함) 오류 정정을 낮춰 칸을 크게 → 교실 뒤에서도 찍히게
  const level = info.url.length > 100 ? "L" : "M";
  const svg = await QRCode.toString(info.url, { type: "svg", errorCorrectionLevel: level, margin: 4, color: { dark: "#000000", light: "#ffffff" } });

  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(info.url);
  const qrBox = h("div", { class: "qr-code", attrs: { role: "img", "aria-label": `${info.title} 학생 링크 QR 코드` } });
  // 패키지가 만든 SVG(링크 글자가 아니라 검은 칸 모양만 담김)
  qrBox.innerHTML = svg;

  const dlg = h("dialog", { class: `qr-dialog ${info.tone}` });
  const close = () => dlg.close();
  const copy = h("button", { class: "ghost-btn", text: "📋 링크 복사" });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(info.url);
      copy.textContent = "✅ 복사됨";
    } catch {
      copy.textContent = "복사하지 못했어요";
    }
    setTimeout(() => (copy.textContent = "📋 링크 복사"), 2000);
  });

  const filter = info.attendance ? "" : "#quiz=" + encodeURIComponent(info.title) + "&mode=" + info.tone;
  const sheet = info.attendance ? null : new URL(info.url, location.href).searchParams.get("s");
  const badge = h("div", { class: "qr-badge", text: info.badge, attrs: { "aria-live": "polite" } });
  if (!info.attendance) {
    badge.textContent += sheet ? " · 연결 확인 중…" : " · 결과 수집 꺼짐";
    if (sheet) void ping(sheet).then(r => {
      badge.textContent = info.badge + (r.ok ? " · 🟢 결과 수집 중" : " · ⚠ 수집 서버 확인 실패");
    });
  }
  const direct = "https://script.google.com/macros/s/AKfycbz81wlm9Qgab45DxHF5F7pD8gL-v-bGMtRTicrI9wM/dev?" + filter.slice(1);
  const scores = h("a", {class:"qr-scores",attrs:{href:sheet===DEFAULT_SHEET ? direct : "./rank.html?v=class3"+filter,target:"_blank",rel:"noopener noreferrer"}},
    h("span",{class:"qr-cup",text:"🏆"}),
    h("span",{},h("strong",{text:"수업 순위표 열기"}),h("small",{text:info.attendance?"구글 시트 기록 · 실시간 순위는 방에서 확인":"교사용 · 새 탭에서 열기"})),
    h("span",{text:"↗",attrs:{"aria-hidden":"true"}}));
  dlg.append(
    h("div", { class: "qr-side" },
      badge,
      h("h2", { class: "qr-title", text: info.title }),
      info.attendance,
      h("ol", { class: "qr-steps" },
        h("li", { text: "태블릿·휴대폰 카메라로 QR을 비춰요" }),
        h("li", { text: "뜨는 주소를 눌러 들어가요" }),
        h("li", { text: info.attendance ? "별명을 쓰고 참여하기를 눌러요" : info.collecting ? "번호와 별명을 쓰고 시작!" : "▶ 시작하기를 눌러요" }),
      ),
      local ? h("div", { class: "qr-local", text: "⚠ 지금 주소는 이 컴퓨터에서만 열려요. 학생 기기에서 쓰려면 먼저 인터넷에 올려야 해요." }) : null,
      h("div", { class: "qr-url", text: info.url }),
      scores,
      h("div", { class: "qr-actions" }, copy, h("button", { class: "big-btn", text: "닫기", on: { click: close } })),
    ),
    qrBox,
  );
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => {
    // 바깥(어두운 곳)을 누르면 닫기. 대화 상자 안쪽 여백을 눌렀을 때는 닫지 않는다
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) close();
  });
  dlg.showModal();
  sfx.reveal();
}
