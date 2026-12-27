/**
 * Web Monitoring Rekondisi Vessel & Dolly — penyimpanan di Google Drive milik Pemilik.
 * (Turunan dari Code.gs Web Notulensi; pola sama.)
 *
 * Pasang:  script.google.com → Proyek baru → tempel file ini → Deploy → New deployment →
 *          Type: Web app · Execute as: Me · Who has access: Anyone → Deploy → salin URL /exec.
 *
 * Isi Drive (dibuat otomatis saat pertama dipakai):
 *   Web Monitoring Rekondisi/
 *     rekondisi-data.json             ← jobsite, unit, timeframe, update aktual, permasalahan, MOL
 *     rekondisi-logs.json             ← log aktivitas (dipisah supaya file data tetap kecil; ditarik saat dibuka)
 *     rekondisi-arsip.json            ← data harian unit selesai yang diarsipkan Pemilik (ditarik lagi saat 'Buka arsip')
 *     Dokumentasi/<Kode unit>/<Jenis>/… ← foto dokumentasi
 *     Dokumentasi/Arsip Upload Excel/   ← salinan file Excel yang diupload
 *
 * Keamanan: setiap permintaan membawa token login Supabase (akun yang sama dengan Portal Manpower).
 * Token diperiksa ke Supabase; email Pemilik selalu boleh semuanya, akun lain mengikuti daftar akses
 * yang diatur Pemilik dari web (Editor = ubah, Viewer = lihat). Akun lain ditolak.
 */

var OWNER = 'matthewyoga2014@gmail.com';
var SUPABASE_URL = 'https://yoviojbfyvgpllxisjvy.supabase.co';
var SUPABASE_KEY = 'sb_publishable_I26enb2Kz8iF4WFdH8vixA_8kek-kM9';
var ROOT_NAME = 'Web Monitoring Rekondisi';
var DATA_NAME = 'rekondisi-data.json';
var LOG_NAME = 'rekondisi-logs.json';
var ARCH_NAME = 'rekondisi-arsip.json';
var ARCH_COLS = ['updates', 'mols', 'issues'];
var FILES_NAME = 'Dokumentasi';
var COLS = ['jobsites', 'units', 'tf', 'updates', 'issues', 'mols', 'categories', 'roles', 'templates', 'settings', 'drive', 'logs'];
var MAX_BYTES = 20 * 1024 * 1024;

function doGet() {
  return out_({ ok: true, app: 'rekondisi', guestAccess: true, version: '20261227-arch1', time: new Date().toISOString() });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var guest = req.share ? guestRole_(req.share) : null;
    var who = guest ? {email: guest.role + '-link@monitoring.local',id:'shared-link'} : auth_(req.token);
    var role = guest ? (guest.role === 'editor' ? 'editor' : 'viewer') : roleOf_(who.email, req.token);
    if (role === 'none') return out_({ ok: false, code: 'forbidden', email: who.email, error: 'Akun ini belum didaftarkan Pemilik.' });
    var canWrite = role === 'owner' || role === 'editor';
    var op = req.op;
    // akses per project (jobsite) yang dicentang Pemilik di Pengaturan
    var scope = guest ? (guest.scope && guest.scope.length ? guest.scope.reduce(function (o, id) { o[id] = true; return o; }, {}) : null) : (role === 'owner' ? null : scope_(who.email, req.token));

    if (op === 'whoami') return out_({ ok: true, email: who.email, id: who.id, role: role });

    if (op === 'state') {
      // cepat: bila tidak ada perubahan sejak terakhir dimuat, jawab tanpa membaca file data
      var pr = Number(PropertiesService.getScriptProperties().getProperty('rev') || 0);
      if (req.rev && pr && Number(req.rev) === pr) return out_({ ok: true, rev: pr, same: true });
      var st = readState_();
      // log lama di file data dipindah sekali ke rekondisi-logs.json
      if (Object.keys(st.data.logs || {}).length) st = withLock_(function () { var s2 = readState_(); if (migrateLogs_(s2)) { s2.rev = s2.rev + 1; s2.data._meta = { rev: s2.rev, at: new Date().toISOString(), by: 'pindah-log' }; writeState_(s2); } return s2; });
      if (scope) return out_({ ok: true, rev: st.rev, data: filterState_(st.data, scope) });
      if (req.rev && Number(req.rev) === st.rev) return out_({ ok: true, rev: st.rev, same: true });
      return out_({ ok: true, rev: st.rev, data: st.data });
    }

    if (op === 'logs') {
      // log aktivitas: terbaru dulu, sebagian saja (limit), sisanya lewat 'before'
      var la = readLogs_();
      if (scope) la = filterLogs_(la, readState_().data, scope);
      la.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
      var total = la.length;
      if (req.before) la = la.filter(function (x) { return String(x.at || '') < String(req.before); });
      var lim = Math.max(1, Math.min(Number(req.limit) || 50, 3000));
      return out_({ ok: true, logs: la.slice(0, lim), more: la.length > lim, total: total });
    }

    if (op === 'download') {
      var f = DriveApp.getFileById(req.id);
      if (!isInside_(f)) throw new Error('Berkas bukan milik Web Monitoring Rekondisi');
      var blob = f.getBlob();
      return out_({ ok: true, name: f.getName(), mime: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) });
    }

    if (op === 'driveShare') {
      if (role !== 'owner') throw new Error('Hanya Pemilik');
      return out_(driveShare_(req.members || []));
    }

    if (op === 'folderOf') {
      var res = {};
      (req.ids || []).slice(0, 50).forEach(function (id) {
        try { var fl = DriveApp.getFileById(String(id)); if (!isInside_(fl)) return; var ps = fl.getParents(); if (ps.hasNext()) res[id] = ps.next().getId(); } catch (e) {}
      });
      return out_({ ok: true, folders: res });
    }

    if (op === 'roles') {
      if (role !== 'owner') throw new Error('Hanya Pemilik');
      return out_({ ok: true, roles: roles_() });
    }

    if (!canWrite) return out_({ ok: false, code: 'readonly', error: 'Mode lihat: hanya Pemilik/Editor yang bisa mengubah data.' });

    if (op === 'archive' || op === 'unarchive') {
      if (role !== 'owner') throw new Error('Hanya Pemilik yang bisa mengarsipkan unit');
      var uid = String(req.unitId || '');
      return withLock_(function () {
        var st = readState_();
        var u = (st.data.units || {})[uid];
        if (!u) throw new Error('Unit tidak ditemukan');
        var ar = readArch_();
        if (op === 'archive') {
          if (!u.doneVerified) throw new Error('Hanya unit yang sudah diverifikasi selesai (RFU) yang bisa diarsipkan');
          var box = ar[uid] || { data: {} }, n = {};
          ARCH_COLS.forEach(function (c) {
            var src = st.data[c] || {}, dst = box.data[c] || (box.data[c] = {}); n[c] = 0;
            Object.keys(src).forEach(function (id) { if ((src[id] || {}).unitId === uid) { dst[id] = src[id]; delete src[id]; } });
            n[c] = Object.keys(dst).length;
          });
          n.basts = Object.keys(box.data.mols || {}).filter(function (id) { return (box.data.mols[id] || {}).kind === 'bast'; }).length;
          box.at = new Date().toISOString(); box.by = who.email;
          ar[uid] = box; writeArch_(ar);
          u.arch = { at: box.at, by: who.email, n: n };
        } else {
          var bx = ar[uid];
          if (bx) {
            ARCH_COLS.forEach(function (c) { var d = (bx.data || {})[c] || {}, dst = st.data[c] || (st.data[c] = {}); Object.keys(d).forEach(function (id) { if (!dst[id]) dst[id] = d[id]; }); });
            delete ar[uid]; writeArch_(ar);
          }
          delete u.arch;
        }
        migrateLogs_(st);
        st.rev = st.rev + 1;
        st.data._meta = { rev: st.rev, at: new Date().toISOString(), by: who.email };
        writeState_(st);
        return out_({ ok: true, rev: st.rev });
      });
    }

    if (op === 'write') {
      // Editor hanya boleh mengubah susunan/jadwal timeframe bila Pemilik mencentang Timeframe → Ubah untuk editor.
      var tfOpen = role === 'owner' ? true : editorCan_('timeframe', 'e', req.token);
      var mOpen = role === 'owner' ? true : editorCan_('master', 'e', req.token);
      // req.ops = [{t:'put'|'del', col, id, data}]
      var allOps = req.ops || [];
      var logOps = allOps.filter(function (o) { return o && o.col === 'logs'; });
      var dataOps = allOps.filter(function (o) { return !(o && o.col === 'logs'); });
      return withLock_(function () {
        if (logOps.length) {
          var la = readLogs_();
          logOps.forEach(function (o) {
            if (o.t === 'put') { var x = o.data || {}; x.id = String(o.id); la = la.filter(function (y) { return y.id !== x.id; }); la.push(x); }
            else if (o.t === 'del') la = la.filter(function (y) { return y.id !== String(o.id); });
          });
          writeLogs_(la);
        }
        if (!dataOps.length) return out_({ ok: true, rev: Number(PropertiesService.getScriptProperties().getProperty('rev') || 0), logsOnly: true });
        var st = readState_();
        migrateLogs_(st);
        dataOps.forEach(function (o) {
          if (COLS.indexOf(o.col) < 0) throw new Error('Koleksi tidak dikenal: ' + o.col);
          if (scope) checkScope_(st.data, scope, o);
          if (role !== 'owner') checkTfLock_(st.data, o, tfOpen, mOpen);
          var c = st.data[o.col] || (st.data[o.col] = {});
          if (o.t === 'put') c[o.id] = o.data || {};
          else if (o.t === 'del') delete c[o.id];
        });
        st.rev = st.rev + 1;
        st.data._meta = { rev: st.rev, at: new Date().toISOString(), by: who.email };
        writeState_(st);
        return out_({ ok: true, rev: st.rev });
      });
    }

    if (op === 'upload') {
      var bytes = Utilities.base64Decode(req.b64 || '');
      if (bytes.length > MAX_BYTES) throw new Error('Berkas lebih dari 20 MB');
      var folder = LockService.getScriptLock().tryLock(20000) ? (function () { try { return pathFolder_(req.dirs || []); } finally { LockService.getScriptLock().releaseLock(); } })() : pathFolder_(req.dirs || []);
      try { shareUnitFolder_(String((req.dirs || [])[0] || '')); } catch (e) {}
      var file = folder.createFile(Utilities.newBlob(bytes, req.mime || 'application/octet-stream', req.name || 'berkas'));
      file.setDescription('Diunggah lewat Web Monitoring Rekondisi oleh ' + who.email);
      return out_({ ok: true, id: file.getId(), size: bytes.length, mime: file.getMimeType(), url: file.getUrl(), folder: folder.getId() });
    }

    if (op === 'trash') {
      var t = DriveApp.getFileById(req.id);
      if (!isInside_(t)) throw new Error('Berkas bukan milik Web Monitoring Rekondisi');
      t.setTrashed(true);
      return out_({ ok: true });
    }

    if (op === 'setRole') {
      if (role !== 'owner') throw new Error('Hanya Pemilik');
      var email = String(req.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Format email belum benar');
      if (email === OWNER) throw new Error('Pemilik tidak perlu didaftarkan');
      var r = roles_();
      if (req.role === 'editor' || req.role === 'viewer') r[email] = req.role; else delete r[email];
      PropertiesService.getScriptProperties().setProperty('roles', JSON.stringify(r));
      return out_({ ok: true, roles: r });
    }

    throw new Error('Perintah tidak dikenal: ' + op);
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

/* ---------- kunci timeframe untuk editor ---------- */
function permsJson_(token) {
  var cache = CacheService.getScriptCache();
  var key = 'pm_' + (token ? Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)) : 'anon');
  var hit = cache.get(key);
  if (hit !== null) return hit ? JSON.parse(hit) : null;
  var h = { apikey: SUPABASE_KEY };
  if (token) h.Authorization = 'Bearer ' + token;
  var v = null;
  try {
    var res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/kta_app_perms?app_id=eq.rekondisi&select=perms', { headers: h, muteHttpExceptions: true });
    if (res.getResponseCode() === 200) { var rows = JSON.parse(res.getContentText() || '[]'); v = (rows[0] && rows[0].perms) || null; }
  } catch (e) { v = null; }
  cache.put(key, v ? JSON.stringify(v) : '', 120);
  return v;
}
function editorCan_(menu, k, token) {
  var p = permsJson_(token);
  return !!(p && p.editor && p.editor[menu] && p.editor[menu][k] === true);
}
function canon_(x) {
  if (x === null || typeof x !== 'object') return JSON.stringify(x === undefined ? null : x);
  if (Object.prototype.toString.call(x) === '[object Array]') return '[' + x.map(canon_).join(',') + ']';
  return '{' + Object.keys(x).filter(function (k) { return x[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ':' + canon_(x[k]); }).join(',') + '}';
}
function checkTfLock_(data, o, tfOpen, mOpen) {
  var deny = function (m) { throw new Error(m || 'Timeframe dikunci: hanya Pemilik yang bisa mengubah tahapan, durasi dan tanggal mulai.'); };
  if (o.col === 'tf' && !tfOpen) {
    var cur = (data.tf || {})[o.id];
    if (o.t === 'del') deny();
    if (!cur) {
      // timeframe baru dari template saat unit ditugaskan: boleh, asal belum ada tanggal mulai
      if ((o.data || {}).start) deny();
      return;
    }
    // editor hanya boleh MENGAJUKAN revisi (field pending); susunan, durasi, tanggal mulai & riwayat tetap
    var a = JSON.parse(JSON.stringify(cur)), b = JSON.parse(JSON.stringify(o.data || {}));
    delete a.pending; delete b.pending;
    if (canon_(a) !== canon_(b)) deny();
    return;
  }
  if (o.col === 'units' && o.t === 'put' && !tfOpen) {
    var u = (data.units || {})[o.id];
    if (u && String(u.startDate || '') !== String((o.data || {}).startDate || '')) deny('Tanggal mulai unit hanya bisa diubah Pemilik.');
  }
  if ((o.col === 'jobsites' || o.col === 'templates') && !mOpen) {
    if (o.t === 'del' || canon_((data[o.col] || {})[o.id] || null) !== canon_(o.data || null)) deny('Master jobsite/template hanya bisa diubah Pemilik.');
  }
}

/* ---------- akses per project ---------- */
function scope_(email, token) {
  if (!token) return null;
  var cache = CacheService.getScriptCache();
  var key = 'sc_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token + '|' + email));
  var hit = cache.get(key);
  if (hit !== null) return hit ? JSON.parse(hit) : null;
  var v = null;
  var res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/kta_app_perms?app_id=eq.rekondisi&select=perms', {
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Gagal memeriksa akses project');
  var rows = JSON.parse(res.getContentText() || '[]');
  var sc = rows[0] && rows[0].perms && rows[0].perms.scope;
  if (sc && Object.prototype.toString.call(sc[email]) === '[object Array]') {
    v = {}; sc[email].forEach(function (id) { v[id] = true; });
  }
  cache.put(key, v ? JSON.stringify(v) : '', 120);
  return v;
}
function unitOk_(data, A, uid) { var u = (data.units || {})[uid]; return !!(u && A[u.jobsiteId]); }
function recOk_(data, A, col, id, d) {
  d = d || {};
  if (d.jobsiteId && A[d.jobsiteId]) return true;
  return unitOk_(data, A, d.unitId || (col === 'tf' ? id : ''));
}
function filterState_(data, A) {
  var out = {}, codes = [];
  Object.keys(data).forEach(function (c) {
    var src = data[c] || {};
    if (c === 'jobsites' || c === 'units' || c === 'tf' || c === 'updates' || c === 'issues' || c === 'mols') {
      var o = {};
      Object.keys(src).forEach(function (id) {
        var d = src[id] || {};
        var ok = c === 'jobsites' ? !!A[id] : c === 'units' ? !!A[d.jobsiteId] : recOk_(data, A, c, id, d);
        if (ok) o[id] = d;
      });
      out[c] = o;
    } else if (c === 'roles') out[c] = {};
    else out[c] = src;
  });
  Object.keys(out.units || {}).forEach(function (id) { if (out.units[id].code) codes.push(String(out.units[id].code)); });
  Object.keys(out.jobsites || {}).forEach(function (id) { if (out.jobsites[id].name) codes.push(String(out.jobsites[id].name)); });
  if (data.logs) {
    var lg = {};
    Object.keys(data.logs).forEach(function (id) {
      var x = data.logs[id] || {}, t = (x.ref || '') + ' ' + (x.detail || '');
      for (var i = 0; i < codes.length; i++) if (t.indexOf(codes[i]) >= 0) { lg[id] = x; break; }
    });
    out.logs = lg;
  }
  return out;
}
function filterLogs_(list, data, A) {
  var codes = [];
  Object.keys(data.units || {}).forEach(function (id) { var u = data.units[id] || {}; if (A[u.jobsiteId] && u.code) codes.push(String(u.code)); });
  Object.keys(data.jobsites || {}).forEach(function (id) { var j = data.jobsites[id] || {}; if (A[id] && j.name) codes.push(String(j.name)); });
  return list.filter(function (x) { var t = (x.ref || '') + ' ' + (x.detail || ''); for (var i = 0; i < codes.length; i++) if (t.indexOf(codes[i]) >= 0) return true; return false; });
}
function checkScope_(data, A, o) {
  var deny = function () { throw new Error('Akses Anda dibatasi ke project tertentu; perubahan ini tidak diizinkan.'); };
  if (o.col === 'logs' || o.col === 'categories') return;
  var cur = (data[o.col] || {})[o.id];
  if (o.col === 'units') {
    if (o.t !== 'put' || !cur || !A[cur.jobsiteId] || !A[(o.data || {}).jobsiteId]) deny();
    return;
  }
  if (o.col === 'tf' || o.col === 'updates' || o.col === 'issues' || o.col === 'mols') {
    if (cur && !recOk_(data, A, o.col, o.id, cur)) deny();
    if (o.t === 'put' && !recOk_(data, A, o.col, o.id, o.data)) deny();
    return;
  }
  deny();
}

/* Tautan Editor/Pelihat tanpa login. Server memeriksa Supabase SETIAP permintaan
   sehingga pencabutan dan kedaluwarsa langsung berlaku. */
function guestRole_(share) {
  if (!/^[a-f0-9]{48}$/.test(String(share||''))) throw new Error('Link berbagi tidak berlaku');
  var gc = CacheService.getScriptCache(), gk = 'gs_' + share, gh = gc.get(gk);
  if (gh) return JSON.parse(gh);
  var g = guestRoleFetch_(share);
  gc.put(gk, JSON.stringify(g), 120);
  return g;
}
function guestRoleFetch_(share) {
  var res=UrlFetchApp.fetch(SUPABASE_URL+'/rest/v1/rpc/monitoring_guest_scope',{
    method:'post',contentType:'application/json',
    headers:{apikey:SUPABASE_KEY},
    payload:JSON.stringify({p_token:share}),muteHttpExceptions:true
  });
  if (res.getResponseCode()!==200) throw new Error('Gagal memeriksa hak akses link');
  var rows=JSON.parse(res.getContentText()||'[]');
  for(var i=0;i<rows.length;i++)if(rows[i].app_id==='rekondisi')return {role:rows[i].access_role,scope:rows[i].scope||null};
  throw new Error('Link Monitoring Rekondisi dicabut, kedaluwarsa, atau tidak dikenal');
}

/* ---------- login: token Supabase (akun Portal Manpower) ---------- */
function auth_(token) {
  if (!token) throw new Error('Belum masuk');
  var cache = CacheService.getScriptCache();
  var key = 'tk_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var res = UrlFetchApp.fetch(SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('Sesi login tidak berlaku, silakan masuk lagi');
  var u = JSON.parse(res.getContentText());
  var who = { email: String(u.email || '').toLowerCase(), id: u.id };
  if (!who.email) throw new Error('Akun tanpa email');
  cache.put(key, JSON.stringify(who), 600);
  return who;
}
function roles_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('roles') || '{}'); } catch (e) { return {}; }
}
function roleOf_(email, token) {
  if (email === OWNER) return 'owner';
  // Web pribadi Pemilik: 1) undangan portal (app "rekondisi") bila kelak dipakai, 2) daftar akses di web ini
  var sb = sbRole_(token);
  if (sb === 'editor' || sb === 'viewer' || sb === 'owner') return sb;
  return roles_()[email] || 'none';
}
function sbRole_(token) {
  if (!token) return '';
  var cache = CacheService.getScriptCache();
  var key = 'rl_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var hit = cache.get(key); if (hit !== null) return hit;
  var v = '';
  try {
    var res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/kta_member_role', { method: 'post', contentType: 'application/json',
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token }, payload: JSON.stringify({ p_app: 'rekondisi' }), muteHttpExceptions: true });
    if (res.getResponseCode() === 200) v = String(JSON.parse(res.getContentText() || '""') || '');
  } catch (e) {}
  cache.put(key, v, 300);
  return v;
}

/* ---------- Bagikan foto ke Editor / Pelihat (lihat saja) ----------
   Anggota 'semua project' -> folder Dokumentasi; anggota per project -> folder unit di project-nya. */
function shareCfg_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('shareCfg') || '{}'); } catch (e) { return {}; } }
function unitJs_(code) {
  var st = readState_(), u = st.data.units || {};
  for (var k in u) if (String(u[k].code || '') === code) return u[k].jobsiteId || '';
  return '';
}
function addViewer_(f, email) { try { var v = f.getViewers().map(function (x) { return x.getEmail().toLowerCase(); }); if (v.indexOf(email) < 0) f.addViewer(email); return true; } catch (e) { return false; } }
function delViewer_(f, email) { try { f.removeViewer(email); } catch (e) {} }
function shareUnitFolder_(code) {
  if (!code) return;
  var cfg = shareCfg_(), js = null, any = false;
  for (var em in cfg) if (cfg[em] && cfg[em].length) { any = true; break; }
  if (!any) return;
  js = unitJs_(code);
  var f = child_(child_(root_(), FILES_NAME), code.replace(/[\\/]+/g, '-').slice(0, 120));
  for (var e2 in cfg) if (cfg[e2] && cfg[e2].indexOf(js) >= 0) addViewer_(f, e2);
}
function mergeDup_(parent) {
  var seen = {}, it = parent.getFolders(), n = 0;
  while (it.hasNext()) {
    var f = it.next(), k = f.getName();
    if (!seen[k]) { seen[k] = f; continue; }
    var keep = seen[k], fi = f.getFiles(); while (fi.hasNext()) { fi.next().moveTo(keep); n++; }
    var fo = f.getFolders(); while (fo.hasNext()) { fo.next().moveTo(keep); n++; }
    f.setTrashed(true);
  }
  for (var k2 in seen) n += mergeDup_(seen[k2]);
  return n;
}
function driveShare_(members) {
  var docs = child_(root_(), FILES_NAME), old = shareCfg_(), cfg = {}, out = { ok: true, shared: [], failed: [] };
  members.forEach(function (m) { var em = String(m.email || '').trim().toLowerCase(); if (em && em !== OWNER) cfg[em] = m.js && m.js.length ? m.js : null; });
  try { out.merged = mergeDup_(docs); } catch (e) { out.mergeError = String(e); }
  var units = readState_().data.units || {}, folders = {};
  var it = docs.getFolders(); while (it.hasNext()) { var f = it.next(); folders[f.getName()] = f; }
  var jsOf = {}; for (var k in units) jsOf[String(units[k].code || '')] = units[k].jobsiteId || '';
  // cabut yang dihapus / berubah
  for (var oe in old) {
    if (!(oe in cfg) || JSON.stringify(old[oe]) !== JSON.stringify(cfg[oe])) {
      if (old[oe] === null || !(oe in cfg) || cfg[oe] !== null) delViewer_(docs, oe);
      if (old[oe]) for (var n in folders) if (old[oe].indexOf(jsOf[n]) >= 0 && !(cfg[oe] && cfg[oe].indexOf(jsOf[n]) >= 0)) delViewer_(folders[n], oe);
    }
  }
  for (var em in cfg) {
    var ok = true;
    if (cfg[em] === null) ok = addViewer_(docs, em);
    else for (var n2 in folders) if (cfg[em].indexOf(jsOf[n2]) >= 0) ok = addViewer_(folders[n2], em) && ok;
    (ok ? out.shared : out.failed).push(em);
  }
  PropertiesService.getScriptProperties().setProperty('shareCfg', JSON.stringify(cfg));
  return out;
}

/* ---------- Drive ---------- */
function root_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('rootId');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var it = DriveApp.getFoldersByName(ROOT_NAME);
  var root = it.hasNext() ? it.next() : DriveApp.createFolder(ROOT_NAME);
  p.setProperty('rootId', root.getId());
  return root;
}
function child_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function pathFolder_(dirs) {
  var f = child_(root_(), FILES_NAME);
  dirs.forEach(function (d) {
    var n = String(d || '').replace(/[\\/]+/g, '-').trim();
    if (n) f = child_(f, n.slice(0, 120));
  });
  return f;
}
function isInside_(file) {
  var rootId = root_().getId();
  var seen = 0, q = [file.getParents()];
  while (q.length && seen < 40) {
    var it = q.shift();
    while (it.hasNext()) {
      var p = it.next(); seen++;
      if (p.getId() === rootId) return true;
      q.push(p.getParents());
    }
  }
  return false;
}
function dataFile_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('dataId');
  if (id) { try { var f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var root = root_();
  var it = root.getFilesByName(DATA_NAME);
  var file = it.hasNext() ? it.next()
    : root.createFile(DATA_NAME, JSON.stringify(COLS.reduce(function (o, c) { o[c] = {}; return o; }, { _meta: { rev: 1 } })), 'application/json');
  p.setProperty('dataId', file.getId());
  return file;
}
function readState_() {
  var data;
  try { data = JSON.parse(dataFile_().getBlob().getDataAsString('UTF-8') || '{}'); } catch (e) { data = {}; }
  COLS.forEach(function (c) { if (!data[c]) data[c] = {}; });
  var rev = Number((data._meta && data._meta.rev) || PropertiesService.getScriptProperties().getProperty('rev') || 1);
  return { data: data, rev: rev };
}
function writeState_(st) {
  dataFile_().setContent(JSON.stringify(st.data));
  PropertiesService.getScriptProperties().setProperty('rev', String(st.rev));
}
/* ---------- log aktivitas di file terpisah ---------- */
function logFile_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('logId');
  if (id) { try { var f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var root = root_();
  var it = root.getFilesByName(LOG_NAME);
  var file = it.hasNext() ? it.next() : root.createFile(LOG_NAME, '[]', 'application/json');
  p.setProperty('logId', file.getId());
  return file;
}
function readLogs_() {
  try { var a = JSON.parse(logFile_().getBlob().getDataAsString('UTF-8') || '[]'); return Object.prototype.toString.call(a) === '[object Array]' ? a : []; } catch (e) { return []; }
}
function writeLogs_(a) { logFile_().setContent(JSON.stringify(a)); }
/** Pindahkan log yang masih ada di file data ke file log. Dipanggil di dalam kunci. */
function migrateLogs_(st) {
  var L = st.data.logs || {}, ks = Object.keys(L);
  if (!ks.length) return false;
  var a = readLogs_(), have = {};
  a.forEach(function (x) { have[x.id] = true; });
  ks.forEach(function (k) { if (!have[k]) { var x = L[k] || {}; x.id = k; a.push(x); } });
  a.sort(function (x, y) { return String(x.at || '').localeCompare(String(y.at || '')); });
  writeLogs_(a);
  st.data.logs = {};
  return true;
}
/* ---------- arsip unit selesai ---------- */
function archFile_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('archId');
  if (id) { try { var f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var root = root_();
  var it = root.getFilesByName(ARCH_NAME);
  var file = it.hasNext() ? it.next() : root.createFile(ARCH_NAME, '{}', 'application/json');
  p.setProperty('archId', file.getId());
  return file;
}
function readArch_() { try { var o = JSON.parse(archFile_().getBlob().getDataAsString('UTF-8') || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function writeArch_(o) { archFile_().setContent(JSON.stringify(o)); }
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { return fn(); } finally { lock.releaseLock(); }
}
function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Jalankan sekali dari editor Apps Script untuk memberi izin Drive & membuat folder "Web Monitoring Rekondisi". */
function setup() {
  var f = dataFile_();
  logFile_();
  Logger.log('Folder: ' + root_().getUrl());
  Logger.log('Data: ' + f.getUrl());
}
