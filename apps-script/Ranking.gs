// 결과를 기록하는 시트에 연결된 Apps Script에서만 사용합니다.
function onOpen() {
  SpreadsheetApp.getUi().createMenu("퀴즈 배틀").addItem("수업 순위표", "openQuizRanking").addToUi();
}
function openQuizRanking() {
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutputFromFile("rank").setWidth(950).setHeight(720),"수업 순위표");
}
function quizRankingRows() {
  const book=SpreadsheetApp.getActiveSpreadsheet();
  const tab=book.getSheets().find(s=>s.getSheetId()===1580755019) || book.getSheetByName("결과");
  if(!tab)throw new Error("결과 탭이 없어요.");
  return tab.getRange(1,1,Math.max(1,tab.getLastRow()),8).getDisplayValues();
}
