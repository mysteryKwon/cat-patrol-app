/**
 * 길고양이 급식관리 프로그램 - Google Sheets 백엔드 (v8 · 앱 v2.8용)
 *
 * [처음 설치]
 * 1. sheets.google.com 에서 새 스프레드시트 생성 (이름 예: "고양이순찰일지 DB")
 * 2. 상단 메뉴 [확장 프로그램] > [Apps Script] 클릭
 * 3. 기본으로 열린 코드를 전부 지우고 이 파일 내용 전체를 붙여넣기
 * 4. 상단 함수 선택 드롭다운에서 setup 선택 후 ▶ 실행 (권한 승인: 고급 > 안전하지 않음으로 이동 > 허용)
 * 5. 우측 상단 [배포] > [새 배포] > 유형: 웹 앱 / 실행 계정: 나 / 액세스 권한: 전체(Anyone)
 * 6. 나온 "웹 앱 URL"을 앱에 연결
 *
 * [v2.3(백엔드 v4)로 업데이트 - 이미 운영 중인 시트]  ※ 아래 절차는 v2.2 때와 같습니다
 * 1. 이 코드를 전부 붙여넣고 저장
 * 2. setup 실행 (Cats 시트에 사망·가족관계 열이 자동으로 추가됩니다. 기존 데이터는 그대로 유지)
 * 3. [배포] > [배포 관리] > 연필 아이콘 > 버전: "새 버전" > 배포   ← 이걸 꼭 해야 반영됩니다
 *
 * 코드를 수정할 때마다 반드시 "새 버전으로 배포"를 해야 실제 서버에 반영됩니다.
 */

var BACKEND_VERSION = 8;

// TnrList 시트는 v2.1부터 사용하지 않습니다 (기존 시트는 삭제하지 않고 그대로 둡니다).
var SHEETS = ['Spots', 'Cats', 'Logs', 'Hospitals', 'Supplies', 'Notices', 'Feedback', 'Feedings', 'Managers', 'Regions'];

var HEADERS = {
  Spots:     ['id', 'name', 'zone', 'detail', 'manager', 'food', 'water', 'clean', 'fedToday', 'region'],
  Cats:      ['id', 'name', 'age', 'sex', 'tnr', 'spot', 'note', 'photo', 'tnrStatus', 'tnrDate', 'tnrHospital',
             'status', 'deathDate', 'deathNote', 'motherId', 'fatherId',
             'missingDate', 'missingNote', 'adoptDate', 'adoptNote', 'region'], // status='사망'→무지개다리, '행방불명'→행방불명 목록, '입양'→입양 목록, motherId/fatherId = 부모 고양이 id
  Logs:      ['id', 'date', 'spot', 'manager', 'fed', 'clean', 'note', 'region'],
  Hospitals: ['id', 'name', 'note'],
  Supplies:  ['id', 'name', 'qty', 'max', 'region'],
  Notices:   ['id', 'title', 'body', 'date', 'author', 'region'],
  Feedback:  ['id', 'who', 'body', 'date'],
  // 급식 기록: 날짜 + 급식소별로 1줄. (Spots의 fedToday/food/water/clean 은 v2.2부터 사용하지 않습니다)
  // 구역담당자·운영자 명단(이름 + 담당 구역): 앱에서 역할을 고르면 여기 등록된 이름 중에서 선택합니다.
  Managers:  ['id', 'name', 'role', 'zone', 'region'],
  // 지역(예: 대구 아파트, 광명 주택): 급식소·고양이·일지·물품·공지·명단이 지역별로 나뉘어 관리됩니다. region 이 비어 있으면 '지역 미지정/공통'.
  Regions:   ['id', 'name', 'note'],
  Feedings:  ['id', 'date', 'spotId', 'spot', 'fed', 'food', 'water', 'clean', 'by', 'time', 'photo', 'photo2', 'photo3'], // 급식 사진은 최대 3장 (photo, photo2, photo3)
};

var KEY_MAP = {
  Spots: 'spots', Cats: 'cats', Logs: 'logs',
  Hospitals: 'hospitals', Supplies: 'supplies', Notices: 'notices', Feedback: 'feedback',
  Feedings: 'feedings', Managers: 'managers', Regions: 'regions',
};

// 날짜·시각으로 자동변환되면 안 되는 열 (항상 일반 텍스트로 저장)
var DATE_HEADERS = ['date', 'tnrDate', 'deathDate', 'missingDate', 'adoptDate'];
var TEXT_HEADERS = ['date', 'tnrDate', 'deathDate', 'missingDate', 'adoptDate', 'time'];

// 구글시트 한 칸의 글자 수 제한은 50,000자입니다. 사진(base64)이 이를 넘지 않도록 막습니다.
var MAX_CELL_CHARS = 49000;

// 앱으로 내려보내는 급식 기록은 최근 18개월까지만 (시트에는 전부 남아 있습니다)
var FEEDINGS_KEEP_DAYS = 550;

// 급식 사진(base64)은 용량이 커서 오늘 것만 기본 응답에 담고, 그 이전 사진은 날짜를 눌렀을 때 따로 불러옵니다.
var FEED_PHOTO_KEEP_DAYS = 0;
var FEED_PHOTO_COLS = ['photo', 'photo2', 'photo3'];

/* ---------------- 웹 요청 진입점 ---------------- */

function doGet(e) {
  try {
    if (e && e.parameter && e.parameter.feedPhotos) {
      var day = String(e.parameter.feedPhotos);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('날짜 형식이 올바르지 않습니다.');
      return respond({ ok: true, data: { photos: getFeedPhotos(day) } });
    }
    return respond({ ok: true, data: getAllData() });
  } catch (err) {
    return respond({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000); // 여러 명이 동시에 저장해도 순서대로 처리
    var body = JSON.parse(e.postData.contents);
    if (body.action !== 'renameRegion' && !HEADERS[body.sheet]) throw new Error('알 수 없는 시트: ' + body.sheet);
    if (body.action === 'append') {
      appendRow(body.sheet, body.row || {});
    } else if (body.action === 'update') {
      updateRow(body.sheet, body.id, body.fields || {});
    } else if (body.action === 'delete') {
      deleteRow(body.sheet, body.id);
    } else if (body.action === 'renameRegion') {
      renameRegion(String(body.from || ''), String(body.to || ''));
    } else if (body.action === 'upsert') {
      upsertRow(body.sheet, body.keys || {}, body.fields || {});
    } else {
      throw new Error('알 수 없는 action: ' + body.action);
    }
    return respond({ ok: true, data: getAllData() });
  } catch (err) {
    return respond({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// 지역 이름 바꾸기: 지역 시트와 각 시트의 region 열을 한꺼번에 변경
function renameRegion(from, to) {
  if (!from || !to) throw new Error('지역 이름이 비어 있습니다.');
  ['Regions', 'Spots', 'Cats', 'Logs', 'Supplies', 'Notices', 'Managers'].forEach(function (name) {
    var sheet = getSheet(name);
    var headers = HEADERS[name];
    var col = headers.indexOf(name === 'Regions' ? 'name' : 'region');
    var last = sheet.getLastRow();
    if (col === -1 || last < 2) return;
    var vals = sheet.getRange(2, col + 1, last - 1, 1).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === from) sheet.getRange(i + 2, col + 1).setValue(to);
    }
  });
}

function respond(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- 시트 초기 설정 & 예시 데이터 ---------------- */

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  SHEETS.forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS[name]);
      sheet.setFrozenRows(1);
    }
    ensureHeaders(sheet, name);
  });
  var def = ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);

  forcePlainTextColumns();
  seedIfEmpty();
  Logger.log('설정 완료! 이제 [배포] > [배포 관리] > 새 버전으로 배포하세요.');
}

// 새 열이 코드(HEADERS)에는 있는데 시트 1행에는 없으면 맨 오른쪽에 추가합니다.
function ensureHeaders(sheet, name) {
  var want = HEADERS[name];
  if (!want) return;
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var have = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  for (var i = 0; i < want.length; i++) {
    if (have[i] === undefined || have[i] === '') {
      sheet.getRange(1, i + 1).setValue(want[i]);
      if (TEXT_HEADERS.indexOf(want[i]) !== -1) textFormatColumn(sheet, i + 1);
    }
  }
}

function textFormatColumn(sheet, col) {
  var rows = Math.max(sheet.getMaxRows(), 1000);
  if (rows < 2) return;
  sheet.getRange(2, col, rows - 1, 1).setNumberFormat('@');
}

function forcePlainTextColumns() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  SHEETS.forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) return;
    HEADERS[name].forEach(function (h, i) {
      if (TEXT_HEADERS.indexOf(h) !== -1) textFormatColumn(sheet, i + 1);
    });
  });
}

// 이미 날짜로 자동변환되어버린 값(예: 2026-08-19T15:00:00.000Z)을 보기 좋은 텍스트로 되돌립니다.
function fixCorruptedDates() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var fixedCount = 0;
  SHEETS.forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) return;
    var values = sheet.getDataRange().getValues();
    if (values.length < 2) return;
    var headerRow = values[0];
    DATE_HEADERS.forEach(function (h) {
      var col = headerRow.indexOf(h);
      if (col === -1) return;
      for (var r = 1; r < values.length; r++) {
        if (Object.prototype.toString.call(values[r][col]) === '[object Date]') {
          sheet.getRange(r + 1, col + 1).setNumberFormat('@').setValue(cellToText(values[r][col], h, name));
          fixedCount++;
        }
      }
    });
  });
  Logger.log('날짜 복구 완료: ' + fixedCount + '개 항목 수정됨');
}

// 옛 "TnrList" 시트의 일정을 각 고양이 프로필(Cats 시트)로 옮깁니다. (v2.1 업데이트 때 이미 했다면 필요 없음)
function migrateTnrToCats() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var old = ss.getSheetByName('TnrList');
  if (!old) { Logger.log('TnrList 시트가 없어서 옮길 데이터가 없습니다.'); return; }
  var values = old.getDataRange().getValues();
  if (values.length < 2) { Logger.log('TnrList에 옮길 일정이 없습니다.'); return; }

  var h = values[0];
  var iCat = h.indexOf('cat'), iStatus = h.indexOf('status'), iDate = h.indexOf('date'), iHosp = h.indexOf('hospital');
  if (iCat === -1) throw new Error('TnrList 시트에서 cat 열을 찾을 수 없습니다.');
  var tz = ss.getSpreadsheetTimeZone();
  var cats = getSheetData('Cats');

  var moved = 0, skipped = [];
  for (var r = 1; r < values.length; r++) {
    var name = String(values[r][iCat] || '');
    if (!name) continue;
    var cat = null;
    for (var k = 0; k < cats.length; k++) { if (String(cats[k].name) === name) { cat = cats[k]; break; } }
    if (!cat) { skipped.push(name); continue; }
    if (cat.tnrStatus) continue;

    var status = iStatus === -1 ? '' : String(values[r][iStatus] || '');
    var d = iDate === -1 ? '' : values[r][iDate];
    if (Object.prototype.toString.call(d) === '[object Date]') d = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
    d = String(d || '');
    if (d === '미정' || d === '-') d = '';
    var hosp = iHosp === -1 ? '' : String(values[r][iHosp] || '');
    if (hosp === '-') hosp = '';

    var fields = { tnrStatus: status, tnrDate: d, tnrHospital: hosp };
    if (status === '방사 완료') fields.tnr = true;
    updateRow('Cats', cat.id, fields);
    moved++;
  }
  Logger.log('TNR 일정 이동 완료: ' + moved + '건' + (skipped.length ? ' / 이름이 맞는 고양이가 없어 건너뜀: ' + skipped.join(', ') : ''));
}

function seedIfEmpty() {
  if (getSheetData('Spots').length > 0) return;

  appendRow('Spots', { name: '101동 뒤편 화단', zone: '101동 구역', detail: '101동과 102동 사이 향나무 뒤, 배수구 옆', manager: '김서연 (캣맘)', food: '', water: '', clean: false, fedToday: false });
  appendRow('Spots', { name: '놀이터 옆 창고', zone: '놀이터 구역', detail: '어린이놀이터 서쪽 자전거 보관소 뒤', manager: '박도현 (캣대디)', food: '', water: '', clean: false, fedToday: false });
  appendRow('Spots', { name: '경비실 뒷길', zone: '정문 구역', detail: '경비실 뒤편 화단 모퉁이, 가로등 아래', manager: '이하은', food: '', water: '', clean: false, fedToday: false });

  appendRow('Cats', { name: '보리', age: '2살 추정', sex: '수컷', tnr: true, spot: '101동 뒤편 화단', note: '귀 왼쪽 컷팅 완료, 사람을 잘 따름', photo: '', tnrStatus: '방사 완료', tnrDate: '2026-06-10', tnrHospital: '수원 행복동물병원' });
  appendRow('Cats', { name: '콩이', age: '1살 미만', sex: '암컷', tnr: false, spot: '놀이터 옆 창고', note: '경계심 많음, 임신 의심 관찰 필요', photo: '', tnrStatus: '포획 예정', tnrDate: '2026-08-02', tnrHospital: '수원 행복동물병원' });
  appendRow('Cats', { name: '까망이', age: '4살 추정', sex: '수컷', tnr: true, spot: '경비실 뒷길', note: '눈꼽/눈물 자국 관찰 중', photo: '', tnrStatus: '', tnrDate: '', tnrHospital: '' });

  appendRow('Logs', { date: '2026-07-24 18:30', spot: '101동 뒤편 화단', manager: '김서연', fed: true, clean: true, note: '보리 식욕 좋음. 물그릇 새로 채움.' });

  appendRow('Hospitals', { name: '수원 행복동물병원', note: '길고양이 중성화 할인 협약, 평일 접수' });
  appendRow('Hospitals', { name: '푸른동물의료센터', note: '응급 진료 가능, 야간 연락처 별도 공지' });

  appendRow('Supplies', { name: '건식사료 (10kg)', qty: 6, max: 10 });
  appendRow('Supplies', { name: '습식 캔', qty: 14, max: 30 });
  appendRow('Supplies', { name: '식수통', qty: 3, max: 6 });
  appendRow('Supplies', { name: '구충제', qty: 2, max: 8 });

  appendRow('Notices', { title: '여름철 물그릇 자주 확인해주세요', body: '더운 날씨에는 물이 빨리 오염됩니다. 순찰 시마다 교체 부탁드립니다.', date: '2026-07-22', author: '운영자' });
}

/* ---------------- 시트 읽기/쓰기 공용 함수 ---------------- */

function getSheet(name) {
  if (!HEADERS[name]) throw new Error('알 수 없는 시트: ' + name);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) { // setup 을 깜빡해도 새 시트(예: Feedings)가 자동으로 만들어지도록
    sheet = ss.insertSheet(name);
    sheet.appendRow(HEADERS[name]);
    sheet.setFrozenRows(1);
  }
  ensureHeaders(sheet, name);
  return sheet;
}

// 시트가 날짜로 바꿔버린 값을 다시 텍스트로
function cellToText(v, header, sheetName) {
  if (Object.prototype.toString.call(v) !== '[object Date]') return v;
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  if (header === 'time') return Utilities.formatDate(v, tz, 'HH:mm');
  if (header === 'date' && sheetName === 'Logs') return Utilities.formatDate(v, tz, 'yyyy-MM-dd HH:mm');
  return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
}

function getSheetData(name) {
  var sheet = getSheet(name);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0];
  return values.slice(1)
    .filter(function (row) { return row[0] !== '' && row[0] !== null; })
    .map(function (row) {
      var obj = {};
      headers.forEach(function (h, i) {
        obj[h] = (TEXT_HEADERS.indexOf(h) !== -1) ? cellToText(row[i], h, name) : row[i];
      });
      return obj;
    });
}

function getAllData() {
  var out = {};
  SHEETS.forEach(function (name) { out[KEY_MAP[name]] = getSheetData(name); });
  var cutoff = Utilities.formatDate(new Date(new Date().getTime() - FEEDINGS_KEEP_DAYS * 86400000),
    SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var photoFrom = Utilities.formatDate(new Date(new Date().getTime() - FEED_PHOTO_KEEP_DAYS * 86400000), tz, 'yyyy-MM-dd');
  out.feedings = out.feedings.filter(function (r) { return String(r.date) >= cutoff; }).map(function (r) {
    r.hasPhoto = FEED_PHOTO_COLS.some(function (k) { return !!r[k]; });
    if (String(r.date) < photoFrom) FEED_PHOTO_COLS.forEach(function (k) { r[k] = ''; });
    return r;
  });
  out.meta = { version: BACKEND_VERSION };
  return out;
}

// 특정 날짜의 급식 사진들 → { 급식소id: [사진1, 사진2, 사진3] }
function getFeedPhotos(day) {
  var out = {};
  getSheetData('Feedings').forEach(function (r) {
    if (String(r.date) !== String(day)) return;
    var list = FEED_PHOTO_COLS.map(function (k) { return r[k] || ''; });
    if (list.some(function (p) { return !!p; })) out[r.spotId] = list;
  });
  return out;
}

function nextIdFor(name) {
  var data = getSheetData(name);
  var max = 0;
  data.forEach(function (r) { if (r.id && Number(r.id) > max) max = Number(r.id); });
  return max + 1;
}

function checkCellSize(obj) {
  Object.keys(obj).forEach(function (k) {
    var v = obj[k];
    if (typeof v === 'string' && v.length > MAX_CELL_CHARS) {
      throw new Error('값이 너무 깁니다 (' + k + '). 사진이라면 더 작은 사진을 사용해주세요.');
    }
  });
}

function appendRow(name, row) {
  checkCellSize(row);
  var sheet = getSheet(name);
  var headers = HEADERS[name];
  if (headers.indexOf('id') !== -1 && !row.id) row.id = nextIdFor(name);
  var values = headers.map(function (h) { return row[h] !== undefined ? row[h] : ''; });
  sheet.appendRow(values);
  return row;
}

function updateRow(name, id, fields) {
  checkCellSize(fields);
  var sheet = getSheet(name);
  var headers = HEADERS[name];
  var idCol = headers.indexOf('id');
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][idCol]) === String(id)) {
      Object.keys(fields).forEach(function (key) {
        var col = headers.indexOf(key);
        if (col !== -1) sheet.getRange(r + 1, col + 1).setValue(fields[key]);
      });
      return true;
    }
  }
  throw new Error('id를 찾을 수 없음: ' + id + ' (시트: ' + name + ')');
}

// keys(예: 날짜+급식소)와 일치하는 줄이 있으면 fields 를 덮어쓰고, 없으면 새로 추가합니다.
function upsertRow(name, keys, fields) {
  checkCellSize(fields);
  var sheet = getSheet(name);
  var headers = HEADERS[name];
  var keyNames = Object.keys(keys);
  if (!keyNames.length) throw new Error('upsert 에는 keys 가 필요합니다.');
  var values = sheet.getDataRange().getValues();
  var found = -1;
  for (var r = values.length - 1; r >= 1; r--) { // 아래쪽(최신) 줄 우선
    var same = keyNames.every(function (k) {
      var col = headers.indexOf(k);
      return col !== -1 && String(cellToText(values[r][col], k, name)) === String(keys[k]);
    });
    if (same && values[r][0] !== '') { found = r; break; }
  }
  var merged = {};
  Object.keys(fields).forEach(function (k) { merged[k] = fields[k]; });
  keyNames.forEach(function (k) { merged[k] = keys[k]; });
  if (found === -1) return appendRow(name, merged);
  Object.keys(merged).forEach(function (key) {
    var col = headers.indexOf(key);
    if (col !== -1 && key !== 'id') sheet.getRange(found + 1, col + 1).setValue(merged[key]);
  });
  return true;
}

function deleteRow(name, id) {
  var sheet = getSheet(name);
  var headers = HEADERS[name];
  var idCol = headers.indexOf('id');
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][idCol]) === String(id)) {
      sheet.deleteRow(r + 1);
      return true;
    }
  }
  throw new Error('id를 찾을 수 없음: ' + id + ' (시트: ' + name + ')');
}
