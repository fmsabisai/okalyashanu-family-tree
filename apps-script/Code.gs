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

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const user = verify_(req.idToken);
    switch (req.action) {
      case 'upload': return out_(upload_(user, req));
      case 'get':    return out_(get_(user, req));
      case 'delete': return out_(remove_(user, req));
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
  const admin = !!fsGet_(user, 'admins/' + encodeURIComponent(user.email)) || !!fsGet_(user, 'elders/' + encodeURIComponent(user.email));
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
