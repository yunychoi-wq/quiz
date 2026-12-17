# 퀴즈 배틀

중학교 수업용 게이미피케이션 퀴즈 웹앱. 정적 파일로 실행하며 동시 접속 규모는 학교 네트워크에서 미리 확인하세요.
문제(퀴즈 파일)와 게임 엔진이 분리되어 있어 퀴즈 파일만 바꿔 끼우면 어떤 과목에도 다시 쓸 수 있다.

> [수업 전 점검과 개인정보 안내](CLASSROOM.md)를 먼저 확인하세요.

## 게임 모드

| 모드 | 화면 | 요약 |
|---|---|---|
| ⚔ 서바이벌 | 선생님 화면(TV) | 모둠별 하트, 콤보·FEVER, 유령·부활, 보너스 상자 |
| 🏁 레이스 | 선생님 화면 | 탈락 없이 결승선까지, 부스터·순풍 |
| 🔔 골든벨 | 선생님 화면 | 개인전, 패자부활, 최후의 1인 골든벨 도전 |
| 📱 혼자 풀기 | 학생 기기(링크·QR) | 시간 보너스, 콤보, 보물 상자·보석 모으기 |
| 🔐 방탈출 | 학생 기기(링크·QR) | 방마다 자물쇠 번호 모으기, 제한 시간, 단서 |

그 밖에: ✍️ 문제 만들기 도우미(자료 → AI 요청 문장 → 답 붙여 넣기 → 검사·미리 보기 → 파일), 📊 결과를 구글 시트로 모으기(선택), 🔳 QR 크게 보기.

## 내 컴퓨터에서 실행

Node.js 20 이상이 필요하다.

```powershell
npm install
npm run dev
```

http://localhost:5173 을 연다. Windows PowerShell에서 `npm`이 막히면 `npm.cmd`를 쓴다.

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (고치면 바로 반영) |
| `npm run check` | TypeScript 형식 검사 |
| `npm run build` | 배포용 파일을 `dist/`에 만든다 |

## 기술

- Vite 6 + TypeScript 5 (strict). 화면 프레임워크 없이 DOM만 쓴다(`src/ui.ts`의 `h()`).
- 의존 패키지는 `qrcode`(MIT) 하나. 폭죽·효과음은 Canvas·Web Audio로 직접 만든다. 외부 CDN 없음.
- 문제 글 같은 내용은 언제나 `textContent`로 넣는다(`innerHTML` 금지, QR SVG만 예외).
- 태블릿 가로(1024×768, 1180×820)가 기본 대상. 누르는 곳은 44px 이상.

## 폴더

```
public/quizzes/            퀴즈 파일(JSON·CSV)과 목록 index.json
src/engine/                퀴즈 형식(quiz-schema.ts)과 불러오기(loader.ts)
src/modes/                 게임 모드 하나 = 파일 하나
src/fx/                    폭죽·흔들림·효과음
src/maker/                 문제 만들기 도우미
src/results/               결과를 구글 시트로 보내기
src/publish/               학생용으로 올리기(GitHub API·개발 서버 저장)
src/qr-view.ts             QR 크게 보기
src/main.ts                시작 화면과 학생 링크 화면
apps-script/Code.gs        결과 받는 구글 Apps Script
.github/workflows/deploy.yml  GitHub Pages 자동 배포
```

## 퀴즈 파일 형식 (CSV)

```text
# 물의 순환 영상 퀴즈
type,question,choice1,choice2,choice3,choice4,answer,explanation,video_time,difficulty
ox,물의 순환을 일으키는 에너지는 태양 에너지이다.,,,,,O,태양이 물을 증발시켜요.,00:45,1
choice,물이 기체로 바뀌는 현상은?,증발,응결,강수,침투,1,증발이라고 해요.,01:30,2
short,수증기가 물방울로 바뀌는 현상은?,,,,,응결|응결 현상,응결이라고 해요.,02:10,3
```

- `type`: `ox` / `choice` / `short`
- `answer`: ox는 `O`·`X`, choice는 정답 보기 번호(1부터), short는 정답(여러 개면 `|`)
- `explanation`, `video_time`(mm:ss), `difficulty`(1~3)는 선택
- UTF-8로 저장. JSON 형식은 `public/quizzes/sample-photosynthesis.json` 참고.

학생 링크로 쓰려면 파일을 `public/quizzes/`에 넣고 `index.json`에 한 줄을 더한다.

```json
{ "file": "물의_순환.csv", "title": "물의 순환 영상 퀴즈" }
```

## GitHub Pages에 올리기 (무료)

1. 원하는 계정으로 GitHub에 **공개(Public)** 저장소를 만든다(예: `quiz-battle`).
2. 이 폴더를 올린다(`node_modules`, `dist`는 올리지 않는다 — `.gitignore`에 있다).
   ```powershell
   git init
   git add .
   git commit -m "퀴즈 배틀 첫 올림"
   git branch -M main
   git remote add origin https://github.com/{계정}/quiz-battle.git
   git push -u origin main
   ```
3. 저장소 **Settings → Pages → Build and deployment → Source: GitHub Actions** 를 고른다.
4. **Actions** 탭에서 "GitHub Pages 배포"가 초록색으로 끝나면 `https://{계정}.github.io/quiz-battle/` 에서 열린다.
   처음 한 번은 Actions 탭에서 [Re-run]이 필요할 수 있다.
5. 그 뒤로는 `main`에 올릴 때마다 배포 작업이 끝나면 자동 반영된다.

**퀴즈 추가하기** (둘 중 하나):

- **앱에서 바로**(추천): 배포된 사이트 시작 화면에서 [📂 내 문제 파일 열기]나 ✍️ 문제 만들기 도우미로 퀴즈를 연 뒤 [☁ 학생용으로 올리기].
  기본 설정에서는 새 탭을 열 때마다 GitHub 토큰이 필요하다: GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
  → Repository access: **Only select repositories**(이 저장소) → Permissions: **Contents: Read and write** → 기한 1년 이하.
  올리면 1~2분 뒤 학생 링크·QR로 열린다(화면이 반영될 때까지 알려 준다).
- **GitHub 웹에서**: `public/quizzes` 폴더 → [Add file] → [Upload files]로 파일을 올리고, `index.json`을 연필 버튼으로 고쳐 한 줄을 더한 뒤 [Commit changes].

**결과 모으기**: 사이트 주소가 바뀌면 선생님 브라우저의 연결 정보도 새로 해야 한다. 배포된 사이트의 시작 화면에서 [구글 시트 연결]을 다시 한다.
교사용 구글 시트에 `apps-script/Code.gs`를 붙이고 웹 앱으로 배포(실행: 나, 액세스: 모든 사용자)한 주소를 넣는다.

**주의**: 퀴즈 파일은 공개 주소에 있어서, 학생이 파일 주소를 직접 열면 정답을 볼 수 있다. 연습·복습용으로 쓰고 성적 평가에는 쓰지 않는다.
