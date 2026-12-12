/**
 * Staff Payroll — Google Sheets backend.
 *
 * Paste this file into Extensions → Apps Script of the payroll Google Sheet,
 * run `setup` once, then Deploy → New deployment → Web app
 * (Execute as: Me, Who has access: Anyone). See README.md.
 *
 * Each tab holds one kind of record, one row per record, keyed by `id`.
 * Writes are upserts: a row is replaced only by a newer version (by
 * `updatedAt`), and nothing is ever cleared, so two phones editing at once
 * can't wipe each other's work. Deletions are a `deleted` = TRUE flag.
 */

var TABS = {
  employees: { title: 'Employees', cols: [['id','t'],['name','t'],['phone','t'],['role','t'],['salary','n'],['joined','t'],['left','t'],['upi','t'],['notes','t']] },
  attendance: { title: 'Attendance', cols: [['id','t'],['employeeId','t'],['date','t'],['status','t'],['reason','t']] },
  advances: { title: 'Advances', cols: [['id','t'],['employeeId','t'],['date','t'],['kind','t'],['amount','n'],['note','t'],['month','t']] },
  adjustments: { title: 'Adjustments', cols: [['id','t'],['employeeId','t'],['month','t'],['kind','t'],['label','t'],['amount','n']] },
  payrolls: { title: 'Payroll', cols: [['id','t'],['month','t'],['employeeId','t'],['status','t'],['recovery','n'],['salary','n'],['daily','n'],['daysInMonth','n'],['employedDays','n'],['unpaidDays','n'],['earned','n'],['additions','n'],['deductions','n'],['net','n'],['paidOn','t'],['paidVia','t'],['paidAt','t'],['held','n']] },
  salaryPayments: { title: 'Salary Payments', cols: [['id','t'],['employeeId','t'],['date','t'],['amount','n'],['via','t'],['note','t']] },
  settings: { title: 'Settings', cols: [['id','t'],['value','t']] }
};
var TAIL = [['updatedAt','t'],['deleted','b']];
var MAX_TEXT = 1000;

function doGet() {
  return json_({ ok: true, service: 'Staff Payroll API' });
}

function doPost(e) {
  var lock;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!validToken_(body.token)) return json_({ ok: false, error: 'Wrong access token' });
    lock = LockService.getScriptLock();
    lock.waitLock(20000);
    if (body.action === 'load') return json_({ ok: true, data: readAll_(), serverTime: new Date().toISOString() });
    if (body.action === 'push') {
      var applied = applyChanges_(body.changes || {});
      return json_({ ok: true, applied: applied, data: readAll_(), serverTime: new Date().toISOString() });
    }
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}

/** Run once from the editor: creates the tabs and prints the access token. */
function setup() {
  Object.keys(TABS).forEach(function (key) { sheet_(key); });
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('STAFF_API_TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('STAFF_API_TOKEN', token);
  }
  Logger.log('Access token (enter it in the app Settings): ' + token);
}

/** Run once from the editor when the project was pushed with clasp: Google
 *  asks you to allow access, and the tabs are created. The token comes from
 *  Config.gs, so no setup token is made. */
function authorize() {
  Object.keys(TABS).forEach(function (key) { sheet_(key); });
  Logger.log('Done. The Staff Payroll app can now use this sheet.');
}

/** Run from the editor if the token leaks: every phone must re-enter the new one. */
function rotateToken() {
  PropertiesService.getScriptProperties().deleteProperty('STAFF_API_TOKEN');
  setup();
}

function columns_(key) { return TABS[key].cols.concat(TAIL); }

function sheet_(key) {
  var ss = SpreadsheetApp.getActive();
  var cols = columns_(key);
  var s = ss.getSheetByName(TABS[key].title);
  if (!s) s = ss.insertSheet(TABS[key].title);
  if (s.getLastRow() === 0) {
    s.getRange(1, 1, 1, cols.length).setValues([cols.map(function (c) { return c[0]; })]);
    s.setFrozenRows(1);
    s.getRange(1, 1, 1, cols.length).setFontWeight('bold').setBackground('#0f766e').setFontColor('#ffffff');
    // Text columns stay text, so dates like 2026-12-01 aren't turned into Date cells.
    cols.forEach(function (c, i) {
      s.getRange(1, i + 1, s.getMaxRows(), 1).setNumberFormat(c[1] === 'n' ? '0.##' : '@');
    });
  }
  return s;
}

function headers_(s) {
  var width = s.getLastColumn();
  return width ? s.getRange(1, 1, 1, width).getValues()[0].map(String) : [];
}

function readTab_(key) {
  var s = sheet_(key);
  var heads = headers_(s);
  var cols = columns_(key);
  var last = s.getLastRow();
  if (last < 2) return [];
  var rows = s.getRange(2, 1, last - 1, heads.length).getValues();
  var out = [];
  rows.forEach(function (row) {
    var rec = {};
    cols.forEach(function (c) {
      var i = heads.indexOf(c[0]);
      rec[c[0]] = fromCell_(i < 0 ? '' : row[i], c[1]);
    });
    if (rec.id) out.push(rec);
  });
  return out;
}

function readAll_() {
  var data = {};
  Object.keys(TABS).forEach(function (key) { data[key] = readTab_(key); });
  return data;
}

function applyChanges_(changes) {
  var applied = 0;
  Object.keys(changes).forEach(function (key) {
    if (!TABS[key]) throw new Error('Unknown collection: ' + key);
    var records = changes[key];
    if (!Array.isArray(records)) throw new Error(key + ' must be a list');
    records.forEach(function (r) { validate_(key, r); });
    if (records.length) applied += upsert_(key, records);
  });
  return applied;
}

function validate_(key, r) {
  if (!r || typeof r.id !== 'string' || !r.id || r.id.length > 200) throw new Error('Bad record id in ' + key);
  if (typeof r.updatedAt !== 'string' || isNaN(Date.parse(r.updatedAt))) throw new Error('Bad updatedAt in ' + key);
  TABS[key].cols.forEach(function (c) {
    var v = r[c[0]];
    if (v === undefined || v === null) return;
    if (c[1] === 'n' && (typeof v !== 'number' || !isFinite(v))) throw new Error(key + '.' + c[0] + ' must be a number');
    if (c[1] === 't' && (typeof v !== 'string' || v.length > MAX_TEXT)) throw new Error(key + '.' + c[0] + ' must be text');
  });
}

function upsert_(key, records) {
  var s = sheet_(key);
  var cols = columns_(key);
  var heads = headers_(s);
  // A column added in a newer version goes on the end; existing columns stay put.
  var missing = cols.filter(function (c) { return heads.indexOf(c[0]) < 0; });
  if (missing.length) {
    s.getRange(1, heads.length + 1, 1, missing.length).setValues([missing.map(function (c) { return c[0]; })]);
    missing.forEach(function (c, i) {
      s.getRange(1, heads.length + 1 + i, s.getMaxRows(), 1).setNumberFormat(c[1] === 'n' ? '0.##' : '@');
    });
    heads = heads.concat(missing.map(function (c) { return c[0]; }));
  }
  var idCol = heads.indexOf('id');
  var updCol = heads.indexOf('updatedAt');
  var last = s.getLastRow();
  var existing = last > 1 ? s.getRange(2, 1, last - 1, heads.length).getValues() : [];
  var index = {};
  existing.forEach(function (row, i) { if (row[idCol]) index[String(row[idCol])] = i; });

  var original = existing.length;
  var appended = [];
  var count = 0;
  records.forEach(function (r) {
    var row = heads.map(function (h) {
      var c = cols.filter(function (x) { return x[0] === h; })[0];
      return c ? toCell_(r[h], c[1]) : '';
    });
    if (Object.prototype.hasOwnProperty.call(index, r.id)) {
      var i = index[r.id];
      var current = existing[i];
      if (String(current[updCol]) > r.updatedAt) return; // sheet already has a newer edit
      // Keep values in columns this app doesn't know about (owner's own notes).
      heads.forEach(function (h, j) { if (!cols.some(function (c) { return c[0] === h; })) row[j] = current[j]; });
      existing[i] = row;
      if (i < original) s.getRange(i + 2, 1, 1, heads.length).setValues([row]);
      else appended[i - original] = row; // same id twice in one batch
    } else {
      index[r.id] = existing.length;
      existing.push(row);
      appended.push(row);
    }
    count++;
  });
  if (appended.length) s.getRange(last + 1, 1, appended.length, heads.length).setValues(appended);
  return count;
}

function toCell_(v, type) {
  if (type === 'b') return v === true;
  if (type === 'n') return typeof v === 'number' ? v : 0;
  if (v === undefined || v === null) return '';
  var t = String(v);
  return /^[=+\-@]/.test(t) ? "'" + t : t; // never let text become a formula
}

function fromCell_(v, type) {
  if (type === 'b') return v === true || String(v).toUpperCase() === 'TRUE';
  if (type === 'n') return Number(v) || 0;
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  var t = v === undefined || v === null ? '' : String(v);
  return t.charAt(0) === "'" ? t.slice(1) : t;
}

function validToken_(token) {
  // The token set by `setup`, or, for a project pushed with clasp, the one in
  // its Config.gs (`var STAFF_API_TOKEN_CONFIG = '…'`, never committed).
  var expected = PropertiesService.getScriptProperties().getProperty('STAFF_API_TOKEN') ||
    (typeof STAFF_API_TOKEN_CONFIG === 'string' && STAFF_API_TOKEN_CONFIG.length >= 24 ? STAFF_API_TOKEN_CONFIG : '');
  return Boolean(expected) && typeof token === 'string' && token === expected;
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
