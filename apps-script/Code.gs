/**
 * Okalyashanu Family Tree – photo gateway (Google Apps Script web app).
 * Deploy: Execute as = Me (the admin), Who has access = Anyone.
 *
 * Photos are stored privately in the admin's Google Drive folder below.
 * Every request carries the caller's Firebase ID token; the script verifies it with
 * Google, then checks the caller's rights in Firestore *as that user* (so the same
 * security rules apply). Nobody gets direct access to the Drive folder.
 */
const FOLDER_ID = '1lK6j1m7ChdTbdz2qyFMDuOt5xYMWEPFf';
const PROJECT   = 'okalyashanu-family-tree';
const API_KEY   = 'AIzaSyBeu1kpzs00jU-noNPb7fvQXFA0cC1UgV4';
const FS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/';
const MAX_BYTES = 3 * 1024 * 1024;
const APP_URL   = 'https://okalyashanu-family-tree.web.app/';
const APP_NAME  = 'Okalyashanu Family Tree';

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const user = verify_(req.idToken);
    switch (req.action) {
      case 'upload': return out_(upload_(user, req));
      case 'get':    return out_(get_(user, req));
      case 'delete': return out_(remove_(user, req));
      case 'notify': return out_(notify_(user, req));
      default:       return out_({ error: 'Unknown action' });
    }
  } catch (err) {
    return out_({ error: String(err && err.message || err) });
  }
}

function doGet() { return out_({ ok: true, service: 'okalyashanu-photos' }); }

/* ---------- auth ---------- */
function verify_(idToken) {
  if (!idToken) throw new Error('Please sign in first.');
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true });
  const j = JSON.parse(r.getContentText());
  const u = j.users && j.users[0];
  if (!u) throw new Error('Your sign-in has expired. Please sign in again.');
  // Relatives without Google sign in on their device (Firebase anonymous auth): id 'device:<uid>'.
  if (!u.email && !(u.providerUserInfo && u.providerUserInfo.length)) return { email: 'device:' + u.localId, token: idToken };
  if (!u.email || !u.emailVerified) throw new Error('Your sign-in has expired. Please sign in again.');
  return { email: u.email.toLowerCase(), token: idToken };
}
function fsGet_(user, path) {
  const r = UrlFetchApp.fetch(FS + path, { headers: { Authorization: 'Bearer ' + user.token }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  return JSON.parse(r.getContentText()).fields || {};
}
function access_(user) {
  if (user._acc) return user._acc;
  // Admins and approved Onkungulu Yezimo may manage photos of anyone.
  // ...and helpers the overall admin gave "Edit the whole family tree".
  const st = fsGet_(user, 'staff/' + encodeURIComponent(user.email));
  const tree = !!(st && st.perms && st.perms.arrayValue && (st.perms.arrayValue.values || []).some(function (v) { return v.stringValue === 'tree'; }));
  const admin = tree || !!fsGet_(user, 'admins/' + encodeURIComponent(user.email)) || !!fsGet_(user, 'elders/' + encodeURIComponent(user.email));
  const link = fsGet_(user, 'owners/' + encodeURIComponent(user.email));
  const helps = link && link.helps && link.helps.arrayValue && link.helps.arrayValue.values
    ? link.helps.arrayValue.values.map(function (v) { return v.stringValue; }) : [];
  user._acc = { admin: admin, member: !!link, personId: link && link.personId ? link.personId.stringValue : null, helps: helps };
  return user._acc;
}
function manages_(a, id) { return !!id && (a.personId === id || a.helps.indexOf(id) >= 0); }
function canPhoto_(user, pid) {
  const a = access_(user);
  if (a.admin || manages_(a, pid)) return true;
  const p = fsGet_(user, 'persons/' + encodeURIComponent(pid));
  return !!(p && p.parentId && p.parentId.stringValue && manages_(a, p.parentId.stringValue));
}

/* ---------- Drive ---------- */
function folder_() { return DriveApp.getFolderById(FOLDER_ID); }
function find_(pid) {
  const it = folder_().searchFiles("title contains '" + pid.replace(/'/g, '') + "' and trashed = false");
  const files = [];
  while (it.hasNext()) files.push(it.next());
  return files;
}
function upload_(user, req) {
  const pid = String(req.personId || '');
  if (!/^[\w-]{1,64}$/.test(pid)) throw new Error('Bad person id');
  if (!canPhoto_(user, pid)) throw new Error('You can only add photos for yourself and your children.');
  const bytes = Utilities.base64Decode(String(req.data || ''));
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('Photo is too large.');
  const name = String(req.personName || 'Person').replace(/[\\/:*?"<>|]/g, '').slice(0, 80);
  find_(pid).forEach(function (f) { f.setTrashed(true); });
  const file = folder_().createFile(Utilities.newBlob(bytes, 'image/jpeg', name + ' - ' + pid + '.jpg'));
  file.setDescription('Uploaded by ' + user.email + ' on ' + new Date().toISOString());
  return { ok: true, fileId: file.getId() };
}
function get_(user, req) {
  const a = access_(user);
  if (!a.admin && !a.member) throw new Error('Photos are shared with verified family members only.');
  const files = find_(String(req.personId || ''));
  if (!files.length) return { ok: true, data: null };
  return { ok: true, data: Utilities.base64Encode(files[0].getBlob().getBytes()), mime: 'image/jpeg' };
}
function remove_(user, req) {
  const pid = String(req.personId || '');
  if (!canPhoto_(user, pid)) throw new Error('Not allowed.');
  find_(pid).forEach(function (f) { f.setTrashed(true); });
  return { ok: true };
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- push notifications ----------
 * The app calls {action:'notify', kind, id} right after someone creates a request or an announcement.
 * The script checks that the record exists, was made by the caller and is fresh, then sends a
 * notification through Firebase Cloud Messaging to the right devices (pushTokens/{token}).
 * It reads Firestore and calls FCM as the admin who deployed it (ScriptApp.getOAuthToken), which is
 * why appsscript.json asks for the datastore and firebase.messaging scopes. Free on the Spark plan.
 */
function ownerHeaders_() { return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT }; }
function ownerGet_(path) {
  const r = UrlFetchApp.fetch(FS + path, { headers: ownerHeaders_(), muteHttpExceptions: true });
  return r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : null;
}
function ownerList_(col) {
  const out = []; let page = '';
  do {
    const j = ownerGet_(col + '?pageSize=300' + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
    if (!j) break; (j.documents || []).forEach(function (d) { out.push(d); }); page = j.nextPageToken || '';
  } while (page);
  return out;
}
function idOf_(d) { return decodeURIComponent(d.name.split('/').pop()); }
function str_(f, k) { return f && f[k] && f[k].stringValue !== undefined ? f[k].stringValue : ''; }
function fresh_(f) { const t = f && f.createdAt && f.createdAt.timestampValue; return !!t && Date.now() - new Date(t).getTime() < 15 * 60 * 1000; }
function cut_(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function admins_() { return ownerList_('admins').map(idOf_); }
function staffWith_(k) {
  return ownerList_('staff').filter(function (d) {
    const v = (d.fields && d.fields.perms && d.fields.perms.arrayValue && d.fields.perms.arrayValue.values) || [];
    return v.some(function (x) { return x.stringValue === k; });
  }).map(idOf_);
}
function overall_() { return ownerList_('admins').filter(function (d) { return !(d.fields && d.fields.grantedBy); }).map(idOf_); }
function allowed_(email, k) { return admins_().indexOf(email) >= 0 || staffWith_(k).indexOf(email) >= 0; }
function family_() { return admins_().concat(ownerList_('owners').map(idOf_)); }

function notify_(user, req) {
  const cache = CacheService.getScriptCache(), rk = 'n:' + user.email, n = Number(cache.get(rk) || 0);
  if (n >= 20) throw new Error('Too many notifications. Please wait a while.');
  cache.put(rk, String(n + 1), 3600);
  const kind = String(req.kind || ''), id = String(req.id || '');
  if (!/^[\w@.:+-]{1,200}$/.test(id)) throw new Error('Bad id');
  const mine = id === user.email || id.indexOf(user.email + '__') === 0;
  let to = [], title = '', body = '', link = APP_URL + '#view=admin', tag = kind;
  if (kind === 'approved') return approved_(user, id);
  if (kind === 'granted') return granted_(user, id);
  const d = ownerGet_({ claim: 'claims/', help: 'helpRequests/', report: 'reports/', nomination: 'elderNominations/', announcement: 'announcements/', broadcast: 'broadcasts/', rolereq: 'roleRequests/' }[kind] + encodeURIComponent(id));
  const f = d && d.fields;
  if (!f || !fresh_(f)) return { ok: true, sent: 0, note: 'nothing new' };
  if (kind === 'claim' && mine) {
    to = admins_().concat(staffWith_('requests')); title = 'New request to join';
    body = (str_(f, 'displayName') || 'A relative') + (str_(f, 'personName') ? ' says “this is me”: ' + str_(f, 'personName') + '.'
      : str_(f, 'parentName') ? ' asks to be added to the tree as a child of ' + str_(f, 'parentName') + '.'
      : ' asks for access' + (str_(f, 'motherName') ? ' (mother: ' + str_(f, 'motherName') + ')' : '') + '.') + ' Please verify.';
  } else if (kind === 'help' && mine) {
    to = admins_().concat(staffWith_('requests')); title = 'New offer to help';
    body = (str_(f, 'helperName') || 'A relative') + ' wants to help ' + str_(f, 'personName') + '.';
  } else if (kind === 'report' && str_(f, 'createdByEmail') === user.email) {
    to = admins_().concat(staffWith_('news')); title = 'Family news for the admin';
    body = (str_(f, 'createdByName') || 'A relative') + (str_(f, 'personName') ? ' about ' + str_(f, 'personName') : '') + ': ' + cut_(str_(f, 'message'), 120);
  } else if (kind === 'nomination' && mine) {
    to = admins_().concat(staffWith_('roles')); title = 'New role recommendation';
    body = (str_(f, 'byName') || 'A relative') + ' recommends ' + str_(f, 'personName') + '.';
  } else if (kind === 'announcement' && str_(f, 'createdByEmail') === user.email) {
    const all = f.audienceAll && f.audienceAll.booleanValue;
    to = all ? family_() : ((f.audienceEmails && f.audienceEmails.arrayValue.values) || []).map(function (v) { return v.stringValue; }).concat(admins_());
    title = '📅 ' + cut_(str_(f, 'title'), 60);
    body = [str_(f, 'date'), str_(f, 'time'), str_(f, 'location')].filter(String).join(' · ') + (str_(f, 'createdByName') ? ' — from ' + str_(f, 'createdByName') : '');
    link = APP_URL + '#view=news'; tag = 'ann-' + id;
  } else if (kind === 'broadcast' && str_(f, 'createdByEmail') === user.email && allowed_(user.email, 'broadcast')) {
    to = ownerList_('pushTokens').map(function (t) { return str_(t.fields, 'email'); });
    title = '📣 ' + cut_(str_(f, 'title') || appName_(), 60); body = cut_(str_(f, 'body'), 220);
    link = APP_URL; tag = 'bc-' + id;
  } else if (kind === 'rolereq' && mine) {
    to = overall_(); title = 'Request for an admin role';
    body = (str_(f, 'displayName') || 'A relative') + ' asks for ' + (f.full && f.full.booleanValue ? 'full admin access' : 'some admin services') + '.';
  } else {
    throw new Error('Not allowed');
  }
  return push_(to, user.email, title, body, link, tag);
}

// The admin accepted someone: tell that person (on every device they turned notifications on).
function approved_(user, id) {
  if (!allowed_(user.email, 'requests')) throw new Error('Not allowed');
  const o = ownerGet_('owners/' + encodeURIComponent(id)), f = o && o.fields;
  const t = f && f.assignedAt && f.assignedAt.timestampValue;
  if (!t || Date.now() - new Date(t).getTime() > 15 * 60 * 1000) return { ok: true, sent: 0, note: 'nothing new' };
  return push_([id], '', '🎉 You are accepted!', 'The admin confirmed you as ' + (str_(f, 'personName') || 'a family member') + '. Open the ' + appName_() + ' app: you can now use it on this device.', APP_URL, 'approved');
}

// The app's name as the admin set it in Settings (falls back to APP_NAME).
function appName_() {
  const d = ownerGet_('settings/app'), n = d && d.fields ? str_(d.fields, 'appName') : '';
  return n ? (/family|tree/i.test(n) ? n : n + ' Family Tree') : APP_NAME;
}

// An overall admin gave someone a role: tell them.
function granted_(user, id) {
  if (overall_().indexOf(user.email) < 0) throw new Error('Not allowed');
  const s = ownerGet_('staff/' + encodeURIComponent(id)), a = ownerGet_('admins/' + encodeURIComponent(id));
  const f = (s && s.fields) || (a && a.fields), t = f && f.grantedAt && f.grantedAt.timestampValue;
  if (!t || Date.now() - new Date(t).getTime() > 15 * 60 * 1000) return { ok: true, sent: 0, note: 'nothing new' };
  return push_([id], '', '🛡️ You have a new role', s && s.fields ? 'You can now help run the ' + appName_() + ' app. Open the Admin desk.' : 'You now have full admin access in the ' + appName_() + ' app.', APP_URL + '#view=admin', 'granted');
}

function push_(to, exclude, title, body, link, tag) {
  const want = {}; to.forEach(function (e) { if (e && e !== exclude) want[e] = true; });
  const tokens = ownerList_('pushTokens').filter(function (t) { return want[str_(t.fields, 'email')]; }).map(idOf_);
  if (!tokens.length) return { ok: true, sent: 0 };
  const url = 'https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send', h = ownerHeaders_();
  const res = UrlFetchApp.fetchAll(tokens.map(function (t) {
    return { url: url, method: 'post', contentType: 'application/json', headers: h, muteHttpExceptions: true,
      payload: JSON.stringify({ message: { token: t, data: { title: cut_(title, 100), body: cut_(body, 220), link: link, tag: tag, app: APP_NAME },
        webpush: { headers: { Urgency: 'high', TTL: '86400' }, fcm_options: { link: link } } } }) };
  }));
  let sent = 0;
  res.forEach(function (r, i) {
    const c = r.getResponseCode();
    if (c === 200) sent++;
    else if (c === 404 || /UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT/.test(r.getContentText()))
      UrlFetchApp.fetch(FS + 'pushTokens/' + encodeURIComponent(tokens[i]), { method: 'delete', headers: h, muteHttpExceptions: true });
    else console.warn('FCM ' + c + ' ' + r.getContentText().slice(0, 300));
  });
  return { ok: true, sent: sent };
}

// Run once from the editor (Run ▶ testSetup) after deploying: checks Firestore and FCM access.
function testSetup() {
  console.log('admins: ' + admins_().length + ', devices with notifications: ' + ownerList_('pushTokens').length);
  const r = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send', { method: 'post', contentType: 'application/json', headers: ownerHeaders_(), muteHttpExceptions: true,
    payload: JSON.stringify({ validate_only: true, message: { topic: 'setup-check', data: { t: '1' } } }) });
  console.log('FCM check: ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
}

// Run from the editor (Run ▶ sendTestNotification): sends one test notification to every device
// that has notifications turned on, and logs how many were delivered.
// Run from the editor: sends a test notification only to the devices of the photo folder's owner.
function sendTestToMe() {
  const me = folder_().getOwner().getEmail().toLowerCase();   // the owner of the photo folder (you)
  const mine = ownerList_('pushTokens').filter(function (t) { return str_(t.fields, 'email') === me; });
  console.log('your devices with notifications on: ' + mine.length);
  console.log('all devices with notifications on (any account): ' + ownerList_('pushTokens').length);
  if (!mine.length) return;
  const r = push_([me], '', '🔔 Test notification', 'Hello from the ' + appName_() + ' app. Notifications are working on this device.', APP_URL, 'test-me');
  console.log('sent: ' + r.sent);
}
function sendTestNotification() {
  const tokens = ownerList_('pushTokens').map(idOf_);
  console.log('devices with notifications: ' + tokens.length);
  if (!tokens.length) return;
  const url = 'https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send', h = ownerHeaders_();
  const res = UrlFetchApp.fetchAll(tokens.map(function (t) {
    return { url: url, method: 'post', contentType: 'application/json', headers: h, muteHttpExceptions: true,
      payload: JSON.stringify({ message: { token: t, data: { title: '🔔 Test notification', body: 'Notifications from the ' + APP_NAME + ' are working. You can ignore this message.', link: APP_URL, tag: 'test' },
        webpush: { headers: { Urgency: 'high', TTL: '3600' } } } }) };
  }));
  res.forEach(function (r) { console.log(r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); });
}

// Diagnostic (read-only): shows what the gateway sees when it lists devices and admins.
function diagnosePush() {
  ['pushTokens', 'admins', 'owners'].forEach(function (col) {
    const r = UrlFetchApp.fetch(FS + col + '?pageSize=5', { headers: ownerHeaders_(), muteHttpExceptions: true });
    const t = r.getContentText(); let n = 0; try { n = (JSON.parse(t).documents || []).length; } catch (e) {}
    console.log(col + ': HTTP ' + r.getResponseCode() + ', docs in first page: ' + n + (r.getResponseCode() !== 200 ? ' :: ' + t.slice(0, 300) : ''));
  });
}
