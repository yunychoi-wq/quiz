// 선생님 화면(큰 화면) 모드들이 같이 쓰는 조각: 모둠 모양, 문제 화면, 해설 화면.
// 모드끼리는 서로 모르고 이 파일만 함께 쓴다.
import type { Question } from "../../engine/quiz-schema";
import { burstAt, celebrate, confettiRain, countUp, flash, sfx } from "../../fx";
import { clear, h, sleep } from "../../ui";

export const TEAM_ICONS = ["🦊", "🐯", "🐼", "🐸", "🐙", "🦄", "🐲", "🦈"];
export const TEAM_COLORS = ["#ff3d7f", "#ffb02e", "#3dffb5", "#3dc2ff", "#b26bff", "#ff6b3d", "#7dff3d", "#ff3df0"];

export interface Tag {
  text: string;
  kind: "revive" | "box";
}

export function answerText(q: Question): string {
  return q.type === "ox" ? (q.answer ? "O" : "X") : q.type === "choice" ? `${q.answer + 1}번 ${q.choices[q.answer]}` : q.answer.join(" / ");
}

/** 큰 화면 문제. showAnswer면 정답을 빛내고 나머지를 흐리게 */
export function questionView(q: Question, showAnswer: boolean, tags: Tag[] = []) {
  const box = h("div", { class: `sv-q type-${q.type}` });
  const tagRow = h("div", { class: "sv-tags" });
  for (const t of tags) tagRow.append(h("span", { class: `tag ${t.kind}`, text: t.text }));
  box.append(tagRow, h("div", { class: "sv-qtext", text: q.question }));
  if (q.type === "ox") {
    box.append(
      h("div", { class: "sv-ox" },
        h("div", { class: `ox o${showAnswer ? (q.answer ? " right" : " dim") : ""}`, text: "O" }),
        h("div", { class: `ox x${showAnswer ? (!q.answer ? " right" : " dim") : ""}`, text: "X" }),
      ),
    );
  } else if (q.type === "choice") {
    const list = h("div", { class: "sv-choices" });
    q.choices.forEach((c, i) =>
      list.append(
        h("div", { class: `choice c${i}${showAnswer ? (i === q.answer ? " right" : " dim") : ""}` },
          h("b", { text: String(i + 1) }),
          h("span", { text: c }),
        ),
      ),
    );
    box.append(list);
  } else {
    box.append(
      h("div", { class: `sv-short${showAnswer ? " right" : ""}`, text: showAnswer ? q.answer.join(" / ") : "✍ 모둠 보드에 답을 쓰세요" }),
    );
  }
  return box;
}

export interface PodiumEntry {
  name: string;
  icon: string;
  color: string;
  /** 숫자를 올리며 보여 줄 값(점수). 없으면 note만 보인다 */
  value?: number;
  note?: string;
  /** 등수. 같은 등수 허용 */
  place: number;
}

/** 1~3등 시상대 (꼴찌는 보여 주지 않는다). entries는 등수 순서 */
export async function showPodium(stage: HTMLElement, entries: PodiumEntry[], onExit: () => void) {
  const podium = h("div", { class: "podium" });
  const slots: HTMLElement[] = [];
  for (const pos of [1, 0, 2]) {
    const e = entries[pos];
    if (!e) continue;
    const slot = h("div", { class: `pd-slot p${pos + 1}` },
      h("div", { class: "pd-icon", text: e.icon }),
      h("div", { class: "pd-name", text: e.name }),
      h("div", { class: "pd-score", text: e.value !== undefined ? "0" : (e.note ?? "") }),
      h("div", { class: "pd-block", text: String(e.place) }),
    );
    slot.style.setProperty("--team", e.color);
    slots[pos] = slot;
    podium.append(slot);
  }
  clear(stage);
  stage.append(podium);
  for (const pos of [2, 1, 0]) {
    const slot = slots[pos];
    const e = entries[pos];
    if (!slot || !e) continue;
    await sleep(pos === 0 ? 900 : 600);
    slot.classList.add("show");
    if (e.value !== undefined) countUp(slot.querySelector<HTMLElement>(".pd-score")!, 0, e.value, 900);
    if (e.place === 1) {
      sfx.fanfare();
      flash("rgba(255,210,63,0.45)");
      celebrate(1.3);
      confettiRain(6);
    } else {
      sfx.correct();
      burstAt(slot, { count: 70 });
    }
  }
  await sleep(1200);
  stage.append(
    h("div", { class: "sv-end" },
      h("p", { text: "모든 모둠 수고했어요! 👏" }),
      h("button", { class: "big-btn", text: "처음으로", on: { click: onExit } }),
    ),
  );
}

/** 차분한 해설 화면 */
export function explainView(q: Question) {
  return h("div", { class: "sv-explain" },
    h("div", { class: "ex-label", text: "📖 정답 해설" }),
    h("div", { class: "ex-q", text: q.question }),
    h("div", { class: "ex-a", text: `정답: ${answerText(q)}` }),
    q.explanation ? h("div", { class: "ex-body", text: q.explanation }) : null,
    q.video_time ? h("div", { class: "ex-video", text: `🎬 영상 ${q.video_time} 장면에서 다시 볼 수 있어요` }) : null,
  );
}
