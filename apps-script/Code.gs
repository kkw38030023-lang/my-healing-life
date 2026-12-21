const COMMENTS_TAB = '한 줄 댓글';
const COMMENTS_HEADER = ['댓글 번호', '등록 시각 (UTC)', '댓글'];
const COMMENTS_LIMIT = 30;
const COMMENT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// 구글 시트에서 확장 프로그램 → Apps Script를 연 뒤, 편집기에서 한 번 실행해요.
function setupComments() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('구글 시트에서 연결된 Apps Script로 열어 주세요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const sheet = spreadsheet.getSheetByName(COMMENTS_TAB) || spreadsheet.insertSheet(COMMENTS_TAB);
    if (!sheet.getLastRow()) {
      sheet.getRange(1, 1, 1, 3).setValues([COMMENTS_HEADER]).setFontWeight('bold');
      sheet.setFrozenRows(1);
      sheet.setColumnWidth(3, 400);
    }
    if (!hasCommentHeader_(sheet)) throw new Error('기존 탭의 제목 행이 달라 데이터를 수정하지 않았어요.');
    SpreadsheetApp.flush();
    PropertiesService.getScriptProperties().setProperty('COMMENTS_SHEET_ID', spreadsheet.getId());
  } finally { lock.releaseLock(); }
}

function doPost(e) {
  const raw = e && e.postData && e.postData.contents;
  if (typeof raw !== 'string' || raw.length > 2048) return commentError_('bad_comment');
  let request;
  try { request = JSON.parse(raw); } catch (_) { return commentError_('bad_comment'); }
  if (!request || typeof request !== 'object') return commentError_('bad_comment');

  const properties = PropertiesService.getScriptProperties();
  const token = properties.getProperty('GAS_SHARED_TOKEN');
  if (!token || !/^[\x21-\x7E]{32,256}$/.test(token) || !equalCommentToken_(request.token, token)) return commentError_('unauthorized');
  if (request.action !== 'list' && request.action !== 'create') return commentError_('bad_comment');
  const text = typeof request.text === 'string' ? request.text.trim() : '';
  if (request.action === 'create' && (!text || text.length > 120 || /[\r\n\u2028\u2029]/.test(text) || typeof request.requestId !== 'string' || !COMMENT_UUID.test(request.requestId))) return commentError_('bad_comment');

  const id = properties.getProperty('COMMENTS_SHEET_ID');
  if (!id) return commentError_('not_configured');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return commentError_('busy');
  try {
    const sheet = SpreadsheetApp.openById(id).getSheetByName(COMMENTS_TAB);
    if (!sheet || !hasCommentHeader_(sheet)) return commentError_('not_configured');
    const rows = recentCommentRows_(sheet);
    if (request.action === 'list') return commentJson_({ ok: true, comments: publicCommentRows_(rows) });

    const last = sheet.getLastRow();
    const existing = last > 1 && sheet.getRange(2, 1, last - 1, 1).createTextFinder(request.requestId).matchEntireCell(true).findNext();
    if (existing) {
      if (sheet.getRange(existing.getRow(), 3).getDisplayValue() !== text) return commentError_('bad_comment');
      return commentJson_({ ok: true, savedId: request.requestId, comments: publicCommentRows_(rows) });
    }

    const now = Date.now();
    if (rows.filter(row => Date.parse(row[1]) >= now - 60000).length >= 12) return commentError_('rate_limited');
    if (last >= sheet.getMaxRows()) sheet.insertRowsAfter(last, 100);
    const item = [request.requestId, new Date(now).toISOString(), text];
    // Write plain text cells as one operation, even when a comment starts with '='.
    const plainCells = item.map(value => SpreadsheetApp.newRichTextValue().setText(value).build());
    sheet.getRange(last + 1, 1, 1, 3).setRichTextValues([plainCells]);
    SpreadsheetApp.flush();
    rows.push(item);
    return commentJson_({ ok: true, savedId: request.requestId, comments: publicCommentRows_(rows) });
  } catch (_) {
    return commentError_('unavailable');
  } finally { lock.releaseLock(); }
}

function hasCommentHeader_(sheet) {
  const header = sheet.getRange(1, 1, 1, 3).getDisplayValues()[0];
  return COMMENTS_HEADER.every((title, column) => header[column] === title);
}

function recentCommentRows_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const count = Math.min(last - 1, 90);
  return sheet.getRange(last - count + 1, 1, count, 3).getDisplayValues().filter(row =>
    COMMENT_UUID.test(row[0]) && row[2].trim() && row[2].length <= 120 && !/[\r\n\u2028\u2029]/.test(row[2]));
}

function publicCommentRows_(rows) {
  return rows.slice(-COMMENTS_LIMIT).map(row => ({ text: row[2] }));
}

function equalCommentToken_(actual, expected) {
  if (typeof actual !== 'string' || actual.length > 256) return false;
  let difference = actual.length ^ expected.length;
  for (let i = 0; i < 256; i++) difference |= (actual.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return difference === 0;
}

function commentError_(code) { return commentJson_({ ok: false, error: code }); }
function commentJson_(body) { return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON); }
