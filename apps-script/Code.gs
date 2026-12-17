/**
 * 퀴즈 배틀 결과 모으기 — 구글 시트 Apps Script (무료)
 *
 * 설치 (선생님 계정에서 한 번만):
 *  1. 구글 시트를 새로 만들고 [확장 프로그램] → [Apps Script]를 연다.
 *  2. 이 코드를 모두 붙여 넣고 저장한다.
 *  3. [배포] → [새 배포] → 유형 "웹 앱"
 *       - 다음 사용자 인증 정보로 실행: "나"
 *       - 액세스 권한이 있는 사용자: "모든 사용자"(학생이 로그인하지 않아도 보낼 수 있게)
 *  4. 권한을 허용하고, 나온 "웹 앱 URL"(…/exec)을 퀴즈 배틀 시작 화면에 붙여 넣는다.
 *
 * 받는 것: 학생 한 명이 한 판을 끝낼 때 한 줄. 같은 결과가 두 번 와도(다시 보내기) 한 줄만 남긴다.
 * 이 스크립트는 이 시트에 줄을 더하는 일만 한다. 시트 내용을 밖으로 보내지 않는다(연결 확인 때 시트 이름만 알려 준다).
 */

var SHEET_NAME = '결과';
var HEADERS = ['보낸 시각', '퀴즈', '방식', '번호', '이름', '점수', '맞힌 수', '문제 수', '실수', '별', '걸린 시간(초)', '틀린 문제', '기록 ID'];
var ID_COL = HEADERS.length; // 기록 ID 열(마지막)
var MAX_TEXT = 200;

function doGet(e) {
  // 연결 확인용: ?ping=1
  return json_({ ok: true, app: 'quiz-battle', sheet: '결과' });
}

function doPost(e) {
  var data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'BAD_JSON' });
  }
  if (!data || data.app !== 'quiz-battle' || typeof data.id !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9_-]{7,63}$/.test(String(data.id || ''))) {
    return json_({ ok: false, error: 'BAD_REQUEST' });
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000); // 여러 학생이 동시에 보내도 줄이 섞이지 않게
  } catch (err) {
    return json_({ ok: false, error: 'BUSY' }); // 화면이 잠시 뒤 다시 보낸다
  }
  try {
    var sheet = sheet_();
    // 같은 기록 ID가 최근 1000줄 안에 있으면 다시 쓰지 않는다
    var last = sheet.getLastRow();
    if (last > 1) {
      var from = Math.max(2, last - 999);
      var ids = sheet.getRange(from, ID_COL, last - from + 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (ids[i][0] === data.id) return json_({ ok: true, duplicate: true });
      }
    }
    sheet.appendRow([
      new Date(),
      text_(data.quiz),
      text_(data.mode === 'escape' ? '방탈출' : '혼자 풀기'),
      text_(data.no),
      text_(data.name),
      num_(data.score),
      num_(data.correct),
      num_(data.total),
      num_(data.mistakes),
      num_(data.stars),
      num_(data.seconds),
      text_(data.wrong),
      data.id,
    ]);
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

// 시트 수식 주입 막기: = + - @ 로 시작하면 앞에 ' 를 붙인다
function text_(v) {
  var s = String(v == null ? '' : v).slice(0, MAX_TEXT);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function num_(v) {
  var n = Number(v);
  return isFinite(n) ? n : '';
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
