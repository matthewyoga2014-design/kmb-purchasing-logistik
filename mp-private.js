/* Data lengkap karyawan (MP Aktif & MP Out) + Aktifkan kembali.
 * Data pribadi (NIK, KK, NPWP, HP, rekening, BPJS, alamat, keluarga, kontak darurat, mess) disimpan di tabel
 * Supabase terpisah `kta_mp_private` yang hanya bisa dibaca/diubah Pemilik & Editor yang login (RLS).
 * Data operasional tetap di kta_web_state seperti sebelumnya; Pelihat & link tanpa login tidak menerima data pribadi.
 */
(function () {
  if (typeof WEB === 'undefined' || typeof pageKaryawan === 'undefined' || typeof MP_COLS === 'undefined') return;
  const T = 'kta_mp_private';
  const PV = { rows: {}, sig: '', loading: false, err: null, pending: null };
  // Editor lewat link: boleh bila link sudah diklaim email yang terdaftar sebagai Editor (dicek di server: mp_priv_guest_holder)
  const GUEST = () => !!(typeof SHARE_KEY !== 'undefined' && SHARE_KEY && typeof GUEST_ROLE !== 'undefined' && GUEST_ROLE === 'editor');
  const GH = { v: undefined, busy: false };
  function guestCheck() {
    if (!GUEST() || GH.v !== undefined || GH.busy || !WEB.sb) return;
    GH.busy = true;
    WEB.sb.rpc('mp_priv_guest_holder', { p_token: SHARE_KEY, p_site: WEB_ID }).then((r) => { GH.busy = false; GH.v = (r && !r.error && r.data) || null; if (GH.v) render(); }, () => { GH.busy = false; GH.v = null; });
  }
  const ok = () => !!(WEB.sb && ((WEB.user && !SHARE_KEY && (WEB.role === 'owner' || WEB.role === 'editor')) || (GUEST() && GH.v)));
  const who = () => (WEB.user && !SHARE_KEY ? WEB.user.email : GH.v || 'Editor link');
  window.KMBWho = who;
  const siteIds = () => PROJ.sites ? PROJ.sites.map((s) => s.id) : [WEB_ID];
  const key = (n) => normName(n);
  const isoD = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

  // ---------- daftar kolom (urutan mengikuti file database HR) ----------
  const SEC = {
    id: 'Identitas', kt: 'Kontak & Alamat', rk: 'Rekening & BPJS', ot: 'Orang Tua', sd: 'Saudara Kandung', em: 'Kontak Darurat (Emergency Call)', ms: 'Mess',
  };
  const PF = [
    ['nip', 'NIP (Karyawan)', '', 'id'], ['nik', 'NIK KTP', '', 'id'], ['kk', 'No. KK', '', 'id'], ['npwp', 'No. NPWP', '', 'id'],
    ['agama', 'Agama', 'agama', 'id'], ['status', 'Status Perkawinan', 'kawin', 'id'], ['tmpLahir', 'Tempat Lahir', '', 'id'], ['tglLahir', 'Tanggal Lahir', 'date', 'id'],
    ['hp', 'Nomor HP', '', 'kt'], ['wa', 'WhatsApp', '', 'kt'], ['tempatKerja', 'Tempat Bekerja', '', 'kt'],
    ['alamatDom', 'Alamat Domisili', 'long', 'kt'], ['alamat', 'Alamat Lengkap (KTP)', 'long', 'kt'],
    ['rek', 'No. Rekening', '', 'rk'], ['bank', 'Nama Bank', '', 'rk'], ['rekNama', 'Nama Pemilik Rekening', '', 'rk'],
    ['bpjsKes', 'No. BPJS Kesehatan', '', 'rk'], ['bpjsTk', 'No. BPJS Ketenagakerjaan', '', 'rk'],
    ['ibu', 'Nama Ibu', '', 'ot'], ['ibuPend', 'Pendidikan Terakhir Ibu', '', 'ot'], ['ibuKerja', 'Pekerjaan Ibu', '', 'ot'],
    ['ayah', 'Nama Ayah', '', 'ot'], ['ayahPend', 'Pendidikan Terakhir Ayah', '', 'ot'], ['ayahKerja', 'Pekerjaan Ayah', '', 'ot'],
  ];
  for (let n = 1; n <= 4; n++) PF.push([`sdr${n}`, `Saudara Kandung (${n})`, '', 'sd'], [`sdr${n}Jk`, `Jenis Kelamin (${n})`, 'jk', 'sd'], [`sdr${n}Tgl`, `Tanggal Lahir (${n})`, 'date', 'sd']);
  PF.push(['emNama', 'Nama', '', 'em'], ['emHub', 'Hubungan', '', 'em'], ['emHp', 'Nomor Telepon', '', 'em'], ['emWa', 'WhatsApp', '', 'em'],
    ['kamar', 'Blok Kamar', '', 'ms'], ['ketMess', 'Keterangan', 'long', 'ms']);
  const DATE_K = new Set(PF.filter((f) => f[2] === 'date').map((f) => f[0]));
  const PHONE_K = new Set(['hp', 'wa', 'emHp', 'emWa']);

  const umur = (d) => {
    if (!isoD(d)) return '';
    const b = new Date(d + 'T00:00:00Z'), t = new Date(TODAY + 'T00:00:00Z');
    let y = t.getUTCFullYear() - b.getUTCFullYear();
    if (t.getUTCMonth() < b.getUTCMonth() || (t.getUTCMonth() === b.getUTCMonth() && t.getUTCDate() < b.getUTCDate())) y--;
    return y >= 0 && y < 120 ? y + ' th' : '';
  };
  const showV = (k, v) => v == null || v === '' ? '' : DATE_K.has(k) && isoD(v) ? fmt(v) : String(v);

  // ---------- data pribadi per orang ----------
  function getP(p, site) {
    const k = key(p && p.nama); if (!k) return null;
    if (site && PV.rows[site] && PV.rows[site][k]) return PV.rows[site][k];
    if (PV.rows[WEB_ID] && PV.rows[WEB_ID][k]) return PV.rows[WEB_ID][k];
    for (const s of Object.keys(PV.rows)) if (PV.rows[s][k]) return PV.rows[s][k];
    return null;
  }
  // dipakai tombol cetak Form Data Karyawan (hanya terisi untuk Pemilik & Editor yang login)
  window.KMBPriv = { get: (p, site) => (ok() ? getP(p, site) : null), ok: () => ok() };
  function siteOf(p) {
    const k = key(p && p.nama);
    if (PV.rows[WEB_ID] && PV.rows[WEB_ID][k]) return WEB_ID;
    for (const s of Object.keys(PV.rows)) if (PV.rows[s][k]) return s;
    return null;
  }
  async function load() {
    guestCheck();
    const sig = ok() ? `${who()}|${WEB.role}|${siteIds().join(',')}` : '';
    if (sig === PV.sig || PV.loading) return;
    PV.sig = sig; PV.rows = {}; PV.err = null;
    if (!sig) return;
    PV.loading = true;
    try {
      for (let from = 0; from < 20000; from += 1000) {
        const gq = GUEST() ? WEB.sb.rpc('mp_priv_guest_read', { p_token: SHARE_KEY, p_sites: siteIds() }) : null;
        const r = gq ? await (typeof gq.range === 'function' ? gq.range(from, from + 999) : gq) : await WEB.sb.from(T).select('site_id,pkey,data').in('site_id', siteIds()).range(from, from + 999);
        if (r.error) throw r.error;
        r.data.forEach((x) => { (PV.rows[x.site_id] = PV.rows[x.site_id] || {})[x.pkey] = x.data || {}; });
        if (r.data.length < 1000) break;
      }
    } catch (e) { PV.err = (e && e.message) || 'gagal memuat'; }
    PV.loading = false;
    if (ui.page === 'karyawan' && document.getElementById('modal').hidden) render();
  }
  async function upsertRows(rows) {
    for (let i = 0; i < rows.length; i += 300) {
      const part = rows.slice(i, i + 300);
      const r = GUEST() ? await WEB.sb.rpc('mp_priv_guest_upsert', { p_token: SHARE_KEY, p_rows: part.map((x) => ({ site_id: x.site_id, pkey: x.pkey, data: x.data })) }) : await WEB.sb.from(T).upsert(part, { onConflict: 'site_id,pkey' });
      if (r.error) throw r.error;
    }
    rows.forEach((x) => { (PV.rows[x.site_id] = PV.rows[x.site_id] || {})[x.pkey] = x.data; });
  }

  // ---------- baca kolom pribadi dari Excel saat "Sinkronkan Excel" ----------
  const norm = (v) => String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim();
  const OPS = [/^no\.?$/, /^nama$/, /^jabatan/, /^departemen/, /^level/, /^status kontrak/, /^akhir kontrak/, /^poh$/, /^sisa hari/, /^reminder/,
    /^(tanggal|tgl).{0,3}masuk/, /^masa kerja/, /^jenis kelamin/, /^umur/, /^usia/, /^keterangan/, /^site$/, /^(tanggal|tgl).{0,3}keluar/];
  const RULES = [
    ['nip', /^nip\b|^nip|induk karyawan/], ['nik', /^nik/], ['kk', /^no\.? ?kk|^nomor kk|kartu keluarga/], ['npwp', /npwp/],
    ['ibuPend', /pendidikan.*ibu/], ['ibuKerja', /pekerjaan.*ibu/], ['ibu', /ibu/],
    ['ayahPend', /pendidikan.*ayah/], ['ayahKerja', /pekerjaan.*ayah/], ['ayah', /ayah/],
    ['_pend', /^pendidikan/], ['_alasan', /alasan/],
    ['wa', /^wh?ats|^wa$/], ['hp', /^(nomor|no\.?) ?(hp|handphone|telp|telf|telep)|^hp$|^telepon|^telfon/],
    ['agama', /^agama/], ['tmpLahir', /^tempat lahir/], ['tglLahir', /lahir/],
    ['alamatDom', /domisili/], ['alamat', /^alamat/], ['tempatKerja', /^tempat.*bekerja/],
    ['rekNama', /pemilik/], ['bank', /bank/], ['rek', /rek/],
    ['bpjsTk', /bpjs.*(tk|ketenaga|tenaga kerja)/], ['bpjsKes', /bpjs/],
    ['status', /^status( perkawinan| pernikahan| nikah| kawin| ptkp)?$|perkawinan|^ptkp/], ['ketMess', /keterangan.*(mess|kamar)/], ['kamar', /kamar/],
  ];
  function headerMap(H, G, raw) {
    const map = [], used = new Set(); let sdr = 0, em = false;
    H.forEach((h, c) => {
      if (!h) return;
      if ((G[c] && /emergency|darurat/.test(G[c])) || /emergency|darurat/.test(h)) em = true;
      let k = /^(tanggal|tgl).{0,3}keluar/.test(h) ? '-' : /alasan/.test(h) ? '_alasan' : null;
      if (k) { /* sudah dikenali */ }
      else if (em) {
        if (/hubungan/.test(h)) k = 'emHub'; else if (/wh?ats/.test(h)) k = 'emWa';
        else if (/telp|telf|telep|hp|nomor|no\./.test(h)) k = 'emHp'; else if (/nama/.test(h)) k = 'emNama';
        else if (/^status( perkawinan| pernikahan| nikah| kawin| ptkp)?$|perkawinan|^ptkp/.test(h)) k = 'status'; else if (/keterangan.*(mess|kamar)/.test(h)) k = 'ketMess'; else if (/kamar/.test(h)) k = 'kamar';
      } else if (/saudara/.test(h)) { const m = h.match(/(\d)/); sdr = m ? +m[1] : sdr + 1; k = 'sdr' + sdr; }
      else if (sdr && /kelamin/.test(h)) { const m = h.match(/(\d)/); k = `sdr${m ? +m[1] : sdr}Jk`; }
      else if (sdr && /lahir/.test(h)) { const m = h.match(/(\d)/); k = `sdr${m ? +m[1] : sdr}Tgl`; }
      else if (sdr && h === 'nama') { em = true; k = 'emNama'; }
      else if (OPS.some((re) => re.test(h))) k = '-';
      else { const r = RULES.find(([kk, re]) => !used.has(kk) && re.test(h)); k = r ? r[0] : 'x:' + String(raw[c]).replace(/\s+/g, ' ').trim(); }
      if (!k) k = 'x:' + String(raw[c]).replace(/\s+/g, ' ').trim();
      if (k !== '-' && !used.has(k)) { used.add(k); map.push([c, k]); }
    });
    return map;
  }
  function val(k, v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') {
      if (DATE_K.has(k) && v > 1000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
      if (v === 0) return null;
      let s = v.toLocaleString('fullwide', { useGrouping: false, maximumFractionDigits: 0 });
      if (PHONE_K.has(k) && !/^(0|62)/.test(s)) s = '0' + s;
      return s;
    }
    let s = String(v).trim();
    if (!s || s === '-' || s === '0') return null;
    if (DATE_K.has(k)) { const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/); if (m) s = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    return s;
  }
  function extract(sheets, cfg) {
    const names = Object.keys(sheets || {}), find = (re) => names.find((n) => re.test(n));
    const res = {};
    [[find(/aktif/i), 'aktif'], [find(/out|keluar/i), 'out']].forEach(([nm, kind]) => {
      if (!nm) return;
      const rows = sheets[nm] || [];
      let hr = -1;
      for (let i = 0; i < Math.min(rows.length, 12) && hr < 0; i++) { const r = (rows[i] || []).map(norm); if (r.includes('nama') && r.includes('jabatan')) hr = i; }
      if (hr < 0) return;
      const raw = rows[hr] || [], H = raw.map(norm);
      const G = []; let g = ''; (rows[hr - 1] || []).forEach((x, c) => { const n = norm(x); if (n) g = n; G[c] = /emergency|darurat/.test(g) ? g : n; });
      const map = headerMap(H, G, raw);
      const cN = H.indexOf('nama'), cT = H.findIndex((h) => h.startsWith('tempat') && h.includes('bekerja'));
      for (let i = hr + 1; i < rows.length; i++) {
        const r = rows[i] || [];
        if (typeof r[0] !== 'number') continue;
        const nama = r[cN]; if (typeof nama !== 'string' || !nama.trim()) continue;
        if (cfg && cfg.site && !cfg.site.test(cT >= 0 && r[cT] != null ? String(r[cT]) : '')) continue;
        const data = {}, x = {};
        map.forEach(([c, k]) => { const v = val(k, r[c]); if (v == null) return; if (k.startsWith('x:')) x[k.slice(2)] = v; else data[k] = v; });
        if (Object.keys(x).length) data._x = x;
        res[key(nama)] = { nama: nama.trim(), kind, data };
      }
    });
    return res;
  }
  const _parse = parseSheets;
  parseSheets = function (sheets, cfg) {
    const out = _parse.apply(this, arguments);
    try {
      const cap = extract(sheets, cfg || (typeof PARSE_CFG !== 'undefined' ? PARSE_CFG : null));
      const fill = (p) => { const c = cap[key(p.nama)]; if (!c) return; if (!p.pendidikan && c.data._pend) p.pendidikan = c.data._pend; if (!p.alasan && c.data._alasan) p.alasan = c.data._alasan; };
      (out.aktif || []).forEach(fill); (out.keluar || []).forEach(fill);
      Object.values(cap).forEach((c) => { delete c.data._pend; delete c.data._alasan; });
      PV.pending = { site: WEB_ID, t: Date.now(), map: cap };
    } catch (e) { console.warn('mp-private: kolom pribadi tidak terbaca', e); }
    return out;
  };
  const _commit = commit;
  commit = async function (mutate, okMsg) {
    const r = await _commit.apply(this, arguments);
    const p = PV.pending;
    if (r !== false && okMsg === 'Data disinkronkan dari Excel.' && p && p.site === WEB_ID && Date.now() - p.t < 30 * 60e3) {
      PV.pending = null;
      const list = Object.entries(p.map).filter(([, o]) => Object.keys(o.data).length);
      if (!list.length) return r;
      if (!ok()) { toast('Data pribadi dari Excel tidak disimpan: masuk dengan akun Pemilik/Editor untuk menyimpannya.', true); return r; }
      if (!PV.rows[p.site] && PV.loading) await new Promise((res) => setTimeout(res, 1500));
      const now = new Date().toISOString();
      const rows = list.map(([k, o]) => ({ site_id: p.site, pkey: k, data: { ...((PV.rows[p.site] || {})[k] || {}), ...o.data, _nama: o.nama }, updated_at: now, updated_by: who() }));
      try { await upsertRows(rows); if (window.KTALog) KTALog.log(`Simpan data pribadi ${rows.length} karyawan dari Excel`, []); toast(`Data disinkronkan dari Excel. Data lengkap ${rows.length} karyawan tersimpan (khusus Pemilik & Editor).`); render(); }
      catch (e) { toast('Data operasional tersimpan, tetapi data pribadi gagal disimpan: ' + ((e && e.message) || 'periksa koneksi'), true); }
    }
    return r;
  };

  // ---------- form data lengkap per karyawan ----------
  const AGAMA = [['', '—'], 'Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu'];
  const JK = [['', '—'], 'Laki - Laki', 'Perempuan'];
  // Status perkawinan (kode PTKP): TK = Belum Kawin, K = Kawin, angka = jumlah anak/tanggungan.
  const KAWIN = [['', '—']].concat([0, 1, 2, 3].map((n) => [`TK/${n}`, `TK/${n} · Belum Kawin · ${n} tanggungan`]), [0, 1, 2, 3, 4, 5].map((n) => [`K/${n}`, `K/${n} · Kawin · ${n} tanggungan`]));
  const inOpt = (L, v) => L.some((o) => (Array.isArray(o) ? o[0] : o) === v);
  function privParts(cur) {
    const fld = (f) => ({ k: f[0], label: f[1], type: f[2] === 'date' ? 'date' : f[2] === 'long' ? 'textarea' : (f[2] === 'agama' || f[2] === 'jk' || f[2] === 'kawin') ? 'select' : undefined,
      options: f[2] === 'agama' ? AGAMA.concat(cur[f[0]] && !AGAMA.includes(cur[f[0]]) ? [cur[f[0]]] : []) : f[2] === 'jk' ? JK.concat(cur[f[0]] && !JK.includes(cur[f[0]]) ? [cur[f[0]]] : []) : f[2] === 'kawin' ? KAWIN.concat(cur[f[0]] && !inOpt(KAWIN, cur[f[0]]) ? [cur[f[0]]] : []) : undefined,
      rows: 2, full: f[2] === 'long', freeText: true, hint: f[0] === 'tglLahir' && umur(cur.tglLahir) ? 'Umur ' + umur(cur.tglLahir) : undefined });
    const sections = Object.keys(SEC).map((s) => ({ title: SEC[s], fields: PF.filter((f) => f[3] === s).map(fld) }));
    const x = cur._x || {}, xs = Object.keys(x);
    if (xs.length) sections.push({ title: 'Kolom lain dari Excel', fields: xs.map((h, i) => ({ k: '_x' + i, label: esc(h), freeText: true })) });
    const vals = {}; PF.forEach((f) => { if (cur[f[0]] != null) vals[f[0]] = cur[f[0]]; }); xs.forEach((h, i) => { vals['_x' + i] = x[h]; });
    const collect = (v) => {
      const data = {};
      PF.forEach((f) => { const t = v[f[0]]; if (t !== null && t !== undefined && String(t).trim() !== '') data[f[0]] = String(t).trim(); });
      if (xs.length) { data._x = {}; xs.forEach((h, i) => { const t = v['_x' + i]; if (t != null && String(t).trim() !== '') data._x[h] = String(t).trim(); }); }
      return data;
    };
    return { sections, vals, collect };
  }
  // simpan data pribadi; pindahkan baris bila nama karyawan diganti
  async function savePriv(site, oldName, newName, data, cur) {
    const clean = (o) => { const c = { ...(o || {}) }; delete c._nama; return c; };
    const changed = PF.filter((f) => (cur || {})[f[0]] !== data[f[0]] && !((cur || {})[f[0]] == null && data[f[0]] == null)).map((f) => f[1]);
    const renamed = oldName && key(oldName) !== key(newName);
    const noFiles = (o) => { const c = clean(o); delete c.files; return c; };
    if (!renamed && JSON.stringify(noFiles(cur)) === JSON.stringify(noFiles(data))) return false;
    data._nama = newName;
    const latest = (PV.rows[site] || {})[key(oldName || newName)] || (PV.rows[site] || {})[key(newName)];
    if (latest && Array.isArray(latest.files) && latest.files.length) data.files = latest.files;
    await upsertRows([{ site_id: site, pkey: key(newName), data, updated_at: new Date().toISOString(), updated_by: who() }]);
    if (renamed) {
      const r = GUEST() ? await WEB.sb.rpc('mp_priv_guest_delete', { p_token: SHARE_KEY, p_site: site, p_pkey: key(oldName) }) : await WEB.sb.from(T).delete().eq('site_id', site).eq('pkey', key(oldName));
      if (!r.error && PV.rows[site]) delete PV.rows[site][key(oldName)];
    }
    if (window.KTALog) KTALog.log(`Ubah data pribadi ${newName}`, (renamed ? [`Nama: ${oldName} → ${newName}`] : []).concat(changed.length ? ['Kolom diubah: ' + changed.join(', ')] : []));
    return true;
  }

  // ---------- Berkas karyawan (KTP, KK, ijazah, …) → storage privat → disalin ke Google Drive ----------
  // Metadata disimpan di data pribadi (files[]); objek di bucket kta-web-docs. Sinkron Drive Pemilik
  // (±10 menit) menyalinnya ke "Monitoring Manpower › <jobsite> › Berkas Karyawan › <Nama>".
  const KINDS = ['KTP', 'Kartu Keluarga', 'NPWP', 'Ijazah', 'Transkrip Nilai', 'Sertifikat / SIO', 'SIM', 'Kartu BPJS', 'Buku Rekening', 'Pas Foto', 'CV', 'Kontrak Kerja', 'Surat Keterangan', 'Lainnya'];
  const MAXB = 20 * 1024 * 1024;
  const guessKind = (n) => {
    const t = String(n || '').toLowerCase();
    return /ktp|e-?ktp/.test(t) ? 'KTP' : /\bkk\b|kartu.?keluarga/.test(t) ? 'Kartu Keluarga' : /npwp/.test(t) ? 'NPWP' : /ijazah|ijasah/.test(t) ? 'Ijazah'
      : /transkrip/.test(t) ? 'Transkrip Nilai' : /sertif|sio|simper|\bk3\b/.test(t) ? 'Sertifikat / SIO' : /\bsim\b/.test(t) ? 'SIM' : /bpjs/.test(t) ? 'Kartu BPJS'
      : /rek|tabungan|buku.?bank/.test(t) ? 'Buku Rekening' : /foto|photo|pas/.test(t) ? 'Pas Foto' : /\bcv\b|resume|riwayat/.test(t) ? 'CV'
      : /kontrak|pkwt|perjanjian/.test(t) ? 'Kontrak Kerja' : /surat|skck|keterangan/.test(t) ? 'Surat Keterangan' : 'Lainnya';
  };
  const fsize = (n) => !n ? '' : n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const rowOf = (site, nama) => (PV.rows[site] || {})[key(nama)] || null;
  function filesHtml(site, nama) {
    const L = ((rowOf(site, nama) || {}).files || []);
    return `<div class="fsec">Berkas Karyawan <span class="small" style="font-weight:600;text-transform:none;letter-spacing:0;color:var(--muted,#757579)">· ${L.length} berkas · tersimpan juga di Google Drive</span></div>
      <div class="kfiles">${L.length ? L.map((f) => `<div class="kfile"><span class="kk">${esc(f.kind || 'Berkas')}</span><a class="fchip2" href="${fileUrl(f)}" title="${esc(f.name)}">${esc(f.name)}</a><span class="small">${fsize(f.size)}</span><button type="button" class="upx" data-kfdel="${esc(f.id)}" aria-label="Hapus ${esc(f.name)}" title="Hapus berkas">×</button></div>`).join('') : '<p class="small" style="margin:0">Belum ada berkas.</p>'}</div>
      <div class="fgrid"><div class="fld"><label>Upload Berkas Karyawan</label><div class="upw" id="kUpw"><button type="button" class="btn btn-g btn-sm upbtn" id="kPick"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 15V4M7 9l5-5 5 5M4 20h16" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>Upload</button><small>atau seret berkas ke sini · bisa beberapa file · maks 20 MB per file</small></div></div>
        <div class="fld"><label for="kKind">Jenis berkas</label><select id="kKind">${['Otomatis dari nama file'].concat(KINDS).map((k, i) => `<option value="${i ? esc(k) : ''}">${esc(k)}</option>`).join('')}</select></div></div>
      <div id="kProg"></div><input type="file" id="kIn" multiple hidden>`;
  }
  function mountFiles(site, nama) {
    const frm = document.getElementById('frm'), er = document.getElementById('ferr');
    if (!frm || !er) return;
    let box = document.getElementById('kBox');
    if (!box) { box = document.createElement('div'); box.id = 'kBox'; frm.insertBefore(box, er); }
    if (!nama) { box.innerHTML = '<div class="fsec">Berkas Karyawan</div><p class="small" style="margin:0 0 6px">Simpan data karyawan ini dulu, lalu buka lagi untuk upload berkas.</p>'; return; }
    box.innerHTML = filesHtml(site, nama);
    const inp = document.getElementById('kIn'), drop = document.getElementById('kUpw');
    const go = (fs) => { closePicker(); if (fs.length) uploadFiles(site, nama, fs); };
    document.getElementById('kPick').onclick = (e) => { e.preventDefault(); e.stopPropagation(); openPicker(inp, go); };
    inp.onchange = () => { const fs = [...inp.files]; inp.value = ''; go(fs); };
    // kotak upload di form: terima beberapa file sekaligus (event tidak diteruskan ke pengunggah 1-file milik form pelamar)
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; drop.classList.add('drag'); }));
    drop.addEventListener('dragleave', (e) => { e.stopPropagation(); if (!drop.contains(e.relatedTarget)) drop.classList.remove('drag'); });
    drop.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('drag'); go([...((e.dataTransfer && e.dataTransfer.files) || [])]); });
    drop.addEventListener('click', (e) => { if (e.target === drop || e.target.tagName === 'SMALL') { e.stopPropagation(); openPicker(inp, go); } });
    box.onclick = async (e) => {
      const b = e.target.closest('[data-kfdel]'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const row = rowOf(site, nama) || {}, f = (row.files || []).find((x) => x.id === b.dataset.kfdel); if (!f) return;
      if (!confirm(`Hapus berkas "${f.name}"? Berkas ikut terhapus dari Google Drive saat sinkron berikutnya.`)) return;
      try {
        await saveFiles(site, nama, (row.files || []).filter((x) => x.id !== f.id));
        if (!GUEST()) { try { await WEB.sb.storage.from(WEB_BUCKET).remove([f.id]); } catch (er) {} }
        if (window.KTALog) KTALog.log(`Hapus berkas karyawan ${nama}`, [`${f.kind}: ${f.name}`]);
        toast('Berkas dihapus.'); mountFiles(site, nama);
      } catch (err) { toast('Gagal menghapus berkas: ' + ((err && err.message) || 'periksa koneksi'), true); }
    };
  }
  // panel "Sisipkan file" yang sama dengan upload berkas pelamar (dibuat oleh halaman); versi banyak file
  const PK_MULTI = 'Upload satu atau beberapa file sekaligus: PDF, JPG, PNG, atau dokumen. Maks 20 MB per file.';
  let PK_GO = null;
  function openPicker(inp, go) {
    let pk = document.getElementById('upPick');
    if (!pk) {   // minta halaman membuat panelnya sekali lewat tombol upload tersembunyi
      const tmp = document.createElement('div'); tmp.className = 'upw'; tmp.style.display = 'none';
      tmp.innerHTML = '<div class="fld"><label>Berkas</label><button type="button" data-uppick="_k"></button><input type="file" data-upfile="_k" hidden></div>';
      document.body.appendChild(tmp); tmp.querySelector('button').click(); tmp.remove();
      pk = document.getElementById('upPick');
    }
    if (!pk) { inp.click(); return; }
    const info = pk.querySelector('.upk-i span');
    if (info && !pk._orig) pk._orig = info.textContent;
    if (info) info.textContent = PK_MULTI;
    pk._inp = inp; PK_GO = go;
    document.getElementById('upPkT').textContent = 'Berkas Karyawan';
    if (!pk._kmulti) {
      pk._kmulti = true;
      const z = document.getElementById('upPkZ');
      z.addEventListener('drop', (e) => {   // banyak file sekaligus saat panel dibuka dari Berkas Karyawan
        if (!PK_GO || pk._inp !== document.getElementById('kIn')) return;
        e.preventDefault(); e.stopImmediatePropagation(); z.classList.remove('on');
        const fs = [...((e.dataTransfer && e.dataTransfer.files) || [])]; const g = PK_GO; g(fs);
      }, true);
      new MutationObserver(() => { if (pk.hidden) { const sp = pk.querySelector('.upk-i span'); if (sp && pk._orig) sp.textContent = pk._orig; PK_GO = null; } }).observe(pk, { attributes: true, attributeFilter: ['hidden'] });
    }
    pk.hidden = false;
    setTimeout(() => { const b = document.getElementById('upPkB'); if (b) b.focus(); }, 30);
  }
  function closePicker() { const pk = document.getElementById('upPick'); if (pk && !pk.hidden) pk.hidden = true; }
  async function saveFiles(site, nama, files) {
    const cur = rowOf(site, nama) || {};
    await upsertRows([{ site_id: site, pkey: key(nama), data: { ...cur, _nama: cur._nama || nama, files }, updated_at: new Date().toISOString(), updated_by: who() }]);
  }
  async function uploadFiles(site, nama, list) {
    if (!ok()) { toast('Masuk dengan akun Pemilik/Editor untuk upload berkas.', true); return; }
    const big = list.filter((f) => f.size > MAXB); list = list.filter((f) => f.size <= MAXB);
    if (big.length) toast(`${big.length} file dilewati karena lebih dari 20 MB: ${big.map((f) => f.name).join(', ')}`, true);
    if (!list.length) return;
    const pick = (document.getElementById('kKind') || {}).value || '';
    const prog = () => document.getElementById('kProg');
    let done = 0, fail = 0; const added = [];
    const show = () => { const el = prog(); if (el) el.innerHTML = `<div class="small" style="margin-top:8px">Mengunggah ${done + fail}/${list.length}…</div><div class="kbar"><i style="width:${(done + fail) / list.length * 100}%"></i></div>`; };
    show();
    const used = new Set(((rowOf(site, nama) || {}).files || []).map((f) => f.name.toLowerCase()));
    for (const f of list) {
      try {
        const r = await WEB_ASSETS.upload(f);
        const kind = pick || guessKind(f.name);
        let name = f.name.toLowerCase().startsWith(kind.toLowerCase()) ? f.name : `${kind} - ${f.name}`, n = 2;
        const base = name.replace(/(\.[^.]+)?$/, ''), ext = (name.match(/\.[^.]+$/) || [''])[0];
        while (used.has(name.toLowerCase())) name = `${base} (${n++})${ext}`;
        used.add(name.toLowerCase());
        added.push({ id: r.id, name, kind, size: f.size, mime: f.type || '', at: new Date().toISOString(), by: who() });
        done++;
      } catch (err) { fail++; toast(`Gagal upload ${f.name}: ${err.code === 'too_large' ? 'file terlalu besar' : (err.message || 'periksa koneksi')}`, true); }
      show();
    }
    if (added.length) {
      try { await saveFiles(site, nama, (((rowOf(site, nama) || {}).files) || []).concat(added)); }
      catch (err) { toast('Berkas terunggah tetapi gagal dicatat: ' + ((err && err.message) || 'periksa koneksi'), true); }
      if (window.KTALog) KTALog.log(`Upload berkas karyawan ${nama}`, added.map((x) => `${x.kind}: ${x.name}`));
    }
    if (document.getElementById('kBox')) mountFiles(site, nama);
    if (added.length) toast(`${added.length} berkas tersimpan${fail ? `, ${fail} gagal` : ''}. Tersalin ke Google Drive dalam ±10 menit.`, !!fail);
  }
  function pvForm(site, p) {
    const cur = getP(p, site) || {};
    const s0 = siteOf(p) || site || WEB_ID;
    const P = privParts(cur);
    openForm({
      eyebrow: 'Data Lengkap · khusus Pemilik & Editor', title: p.nama,
      intro: `${esc(p.jabatan || '')}${p.jabatan ? ' · ' : ''}Data pribadi disimpan terpisah dan tidak terlihat oleh Pelihat atau link tanpa login.`,
      values: P.vals, sections: P.sections, submit: 'Simpan',
      onSave: async (v) => {
        if (!ok()) { toast('Masuk dengan akun Pemilik/Editor untuk menyimpan.', true); return false; }
        try { await savePriv(s0, null, p.nama, P.collect(v), cur); }
        catch (e) { toast('Gagal menyimpan data lengkap: ' + ((e && e.message) || 'periksa koneksi'), true); return false; }
        toast('Data lengkap ' + p.nama + ' tersimpan.'); setTimeout(render, 0); return true;
      },
    });
    mountFiles(s0, p.nama);
  }
  // Form Edit / Tambah MP Aktif & MP Out: tambahkan semua kolom data pribadi untuk Pemilik & Editor
  const _mpForm = mpForm;
  mpForm = function (kind, idx) {
    _mpForm.apply(this, arguments);
    if (!ok() || !FORM) return;
    const list = kind === 'out' ? DATA.keluar : DATA.aktif, p = idx == null ? null : list[idx];
    const site = (p && siteOf(p)) || WEB_ID, cur = p ? (getP(p, site) || {}) : {};
    const F = FORM, dangerFn = F.dangerFn, save = F.onSave, P = privParts(cur);
    F.sections = (F.sections || [{ fields: F.fields }]).map((g, i) => ({ title: g.title || (i ? '' : 'Data Kepegawaian'), fields: g.fields })).concat(P.sections);
    F.values = { ...P.vals, ...F.values };
    F.intro = (F.intro ? F.intro + ' ' : '') + 'Bagian data pribadi hanya terlihat oleh Pemilik & Editor.';
    F.onSave = async (v) => {
      const r = await save(v);
      if (r === false) return false;
      const nama = v.nama || (p && p.nama);
      if (nama) {
        try { await savePriv(site, p ? p.nama : null, nama, P.collect(v), cur); }
        catch (e) { toast('Data kepegawaian tersimpan, tetapi data pribadi gagal disimpan: ' + ((e && e.message) || 'periksa koneksi'), true); }
        setTimeout(render, 0);
      }
      return r;
    };
    openForm(F);
    if (dangerFn) FORM.dangerFn = dangerFn;
    mountFiles(site, p && p.nama);
  };

  // ---------- MP Out → MP Aktif ----------
  const jk2 = (j) => (typeof jabKey === 'function' ? jabKey(j) : normName(j));
  function restoreForm(idx) {
    const p = DATA.keluar[idx]; if (!p) return;
    const vac = DATA.positions.map((x, i) => [x, i]).filter(([x]) => isVacant(x));
    const same = vac.filter(([x]) => jk2(x.jabatan) === jk2(p.jabatan)), rest = vac.filter(([x]) => jk2(x.jabatan) !== jk2(p.jabatan));
    const opt = ([x, i]) => [String(i), `No. ${x.no} · ${x.jabatan || '-'} · ${x.group || x.section || '-'}`];
    openForm({
      eyebrow: 'MP Out → MP Aktif', title: `Aktifkan kembali ${p.nama}`, submit: 'Aktifkan kembali',
      intro: `Data dipindah lagi ke MP Aktif lengkap dengan datanya${ok() ? ' (termasuk data pribadi)' : ''}. Tanggal keluar sebelumnya dicatat di Catatan Kepegawaian.`,
      values: { masuk: p.masuk || TODAY, akhir: p.akhir || '', fill: same.length ? String(same[0][1]) : rest.length ? String(rest[0][1]) : IS_OWNER ? 'new' : '' },
      fields: [
        { k: 'masuk', label: 'Tanggal Masuk', type: 'date', req: true, hint: 'Ganti bila masuk kembali dengan tanggal baru.' },
        { k: 'akhir', label: 'Akhir Kontrak', type: 'date' },
        { k: 'fill', label: 'Posisi di MPP', type: 'select', full: true, req: true,
          options: (vac.length || IS_OWNER ? [] : [['', 'Tidak ada posisi Vacant']]).concat(same.map(opt), rest.map(opt), IS_OWNER ? [['new', `Tambah posisi baru: ${p.jabatan || '-'}`]] : []),
          hint: 'MP Aktif mengikuti MPP, jadi karyawan perlu menempati satu posisi. ' + (vac.length ? (same.length ? 'Posisi Vacant dengan jabatan yang sama ditampilkan paling atas.' : 'Tidak ada Vacant dengan jabatan yang sama.') : IS_OWNER ? 'Tidak ada posisi Vacant, posisi baru akan ditambahkan.' : 'Tidak ada posisi Vacant: minta Pemilik menambah posisi dulu.') },
      ],
      onSave: (v) => commit((S) => {
        let j = S.keluar[idx] && normName(S.keluar[idx].nama) === normName(p.nama) ? idx : S.keluar.findIndex((x) => normName(x.nama) === normName(p.nama));
        if (j < 0) return;
        let pos = null;
        if (v.fill === 'new' && IS_OWNER) {
          const like = S.positions.find((x) => jk2(x.jabatan) === jk2(p.jabatan)) || {};
          pos = { uid: typeof newUid === 'function' ? newUid() : 'p' + Date.now().toString(36), no: S.positions.length + 1, section: like.section || null, group: like.group || null, nama: 'Vacant', jabatan: p.jabatan || null,
            ket: null, pic: null, ptk: null, aju: null, stages: [null, null, null, null, null, null, null], due: null, status: null, close: null, cands: [] };
          S.positions.push(pos);
        } else if (v.fill !== null && v.fill !== undefined && v.fill !== '') pos = S.positions[+v.fill];
        if (!pos || !isVacant(pos)) return;
        const [rec] = S.keluar.splice(j, 1);
        const note = `Pernah keluar ${rec.keluar ? fmt(rec.keluar) : ''}${rec.alasan ? ' (' + rec.alasan + ')' : ''}, aktif kembali ${fmt(v.masuk)}`.replace('keluar ,', 'keluar,');
        delete rec.keluar; delete rec.alasan;
        rec.masuk = v.masuk; rec.akhir = v.akhir || null;
        rec.catatanHR = rec.catatanHR ? rec.catatanHR + '; ' + note : note;
        S.aktif.push(rec);
        pos.nama = rec.nama;
      }, `${p.nama} aktif kembali di MP Aktif.`),
    });
  }

  // ---------- tampilan MP Aktif / MP Out ----------
  const PCOLS = [];
  PF.forEach((f) => {
    const sub = f[3] === 'sd' ? '' : f[3] === 'em' ? 'Emergency · ' : f[0] === 'ketMess' ? 'Mess · ' : '';
    PCOLS.push(['pv_' + f[0], sub + f[1], (p) => esc(showV(f[0], (getP(p) || {})[f[0]])), true]);
    if (f[0] === 'tglLahir') PCOLS.push(['pv_umur', 'Umur', (p) => umur((getP(p) || {}).tglLahir), true]);
  });
  // Berkas karyawan (termasuk Penilaian Kinerja dari Kontrak & Penilaian): klik → langsung dibuka dari Google Drive
  const fShort = (f) => { const m = /Kontrak ke-(\d+)/.exec(f.name || ''); return f.kind === 'Penilaian Kinerja' ? 'Penilaian' + (m ? ' ke-' + m[1] : '') : (f.kind || 'Berkas'); };
  PCOLS.unshift(['berkas', 'Berkas', (p) => {
    const L = ((getP(p) || {}).files || []).slice().sort((a, b) => (b.kind === 'Penilaian Kinerja') - (a.kind === 'Penilaian Kinerja') || String(b.at || '').localeCompare(String(a.at || '')));
    if (!L.length) return '<span class="small" style="color:var(--muted,#8E8E93)">–</span>';
    return `<span class="pvfs">${L.slice(0, 3).map((f) => `<a class="fchip2 pvf${f.kind === 'Penilaian Kinerja' ? ' pen' : ''}" href="/_blob/${esc(f.id)}" title="${esc(f.name)} · buka di Google Drive">${esc(fShort(f))}</a>`).join('')}${L.length > 3 ? `<span class="small">+${L.length - 3}</span>` : ''}</span>`;
  }, true]);
  window.KMBPriv.pcols = PCOLS;
  // dipakai menu Kontrak & Penilaian (mp-kontrak.js): baca & ubah data pribadi satu karyawan
  window.KMBPriv.row = (site, nama) => (ok() ? getP({ nama }, site) : null);
  window.KMBPriv.state = () => ({ loading: PV.loading, err: PV.err, ready: !!PV.sig && !PV.loading });
  window.KMBPriv.patch = async (site, nama, fn) => {
    if (!ok()) throw new Error('Masuk dengan akun Pemilik/Editor.');
    const s0 = siteOf({ nama }) || site || WEB_ID;
    const cur = JSON.parse(JSON.stringify(rowOf(s0, nama) || {}));
    const data = fn(cur) || cur; data._nama = data._nama || nama;
    await upsertRows([{ site_id: s0, pkey: key(nama), data, updated_at: new Date().toISOString(), updated_by: who() }]);
    return data;
  };
  window.KMBPriv.reload = () => { PV.sig = ''; return load(); };
  const _page = pageKaryawan;
  pageKaryawan = function (D) {
    const full = ok() && ui.allCols;
    if (full) MP_COLS.push(...PCOLS);
    let h;
    try { h = _page.apply(this, arguments); } finally { if (full) MP_COLS.splice(MP_COLS.length - PCOLS.length, PCOLS.length); }
    const out = ui.kt === 'out';
    if (CAN_EDIT) {
      h = h.replace(/<span class="acts">([\s\S]*?)<\/span><\/td>/g, (m, inner) => {
        let site = WEB_ID, kind, i;
        const a = inner.match(/data-empx="([^"|]+)\|(aktif|out)\|(\d+)"/), b = inner.match(/data-emp="(aktif|out):(\d+)"/);
        if (a) { site = a[1]; kind = a[2]; i = a[3]; } else if (b) { kind = b[1]; i = b[2]; } else return m;
        let add = '';
        if (ok()) add += `<button type="button" class="ab pvb" data-pv="${site}|${kind}|${i}" title="Data lengkap (pribadi)">DATA</button>`;
        if (kind === 'out') add += `<button type="button" class="ab inb" data-mpin="${site}|${i}" title="Aktifkan kembali ke MP Aktif">AKTIFKAN</button>`;
        return `<span class="acts">${inner}${add}</span></td>`;
      });
    }
    const note = ok()
      ? `Data pribadi lengkap (NIK, KK, NPWP, HP, rekening, BPJS, alamat, keluarga, kontak darurat) tersimpan terpisah dan hanya bisa dibuka Pemilik & Editor yang login: tampilkan lewat <b>Atur Kolom</b> (kolom bertanda 🔒) atau tombol <b>DATA</b> untuk mengubah per karyawan.${out ? ' Tombol <b>AKTIFKAN</b> memindahkan karyawan kembali ke MP Aktif.' : ''}`
      : `Data pribadi (NIK, KK, NPWP, nomor HP, rekening, BPJS, alamat, data keluarga) hanya bisa dilihat Pemilik & Editor yang login.${out && CAN_EDIT ? ' Tombol <b>AKTIFKAN</b> memindahkan karyawan kembali ke MP Aktif.' : ''}`;
    h = h.replace(/Data pribadi \([^)]*\) tidak disimpan di web ini\.?/, note);
    if (ok()) {
      const n = Object.values(PV.rows).reduce((a, r) => a + Object.keys(r).length, 0);
      const st = PV.loading ? 'memuat data pribadi…' : PV.err ? 'data pribadi gagal dimuat: ' + esc(PV.err) : `data pribadi ${n} karyawan`;
      h = h.replace(/(<div class="small" style="margin:-4px 0 10px">)([\s\S]*?)(<\/div>)/, (m, a, b, c) => `${a}${b} · <span title="Bisa dilihat dan diubah Pemilik & Editor">${st}</span>${DL ? ' · <button type="button" class="lnk" id="pvXlsx">Download Excel Lengkap</button>' : ''}${c}`);
    }
    return h;
  };
  const _render = render;
  render = function () { const r = _render.apply(this, arguments); load(); return r; };

  // ---------- Excel lengkap (format database HR) ----------
  function exportFull() {
    if (typeof XLSX === 'undefined') { toast('Pembuat Excel belum termuat. Coba lagi sebentar.', true); return; }
    const rowsOf = (kind) => PROJ.sites && typeof siteRows === 'function' ? siteRows(kind) : (kind === 'out' ? DATA.keluar : DATA.aktif).map((p, i) => ({ p, i, site: null }));
    const dt = (v) => isoD(v) ? new Date(v + 'T00:00:00Z') : (v || '');
    const sheet = (kind) => {
      const head = ['No.', 'NIP (Karyawan)', 'NIK KTP', 'No. KK', 'Nama', 'No. NPWP', 'Nomor HP', 'WhatsApp', 'Jabatan', 'Departemen', 'Level', 'Status Kontrak PKWT/PKWTT', 'Akhir Kontrak', 'POH',
        'Tanggal Masuk', 'Masa Kerja', 'Jenis Kelamin', 'Agama', 'Tempat Lahir', 'Tgl Lahir', 'Umur', 'Pendidikan Terakhir', 'Alamat Domisili', 'Alamat Lengkap', 'Keterangan', 'Tempat Bekerja', 'Site',
        'No Rekening', 'Nama Bank', 'Nama Pemilik Rekening', 'Nomor BPJS Kesehatan', 'Nomor BPJS Ketenagakerjaan', 'Nama Ibu', 'Pendidikan Terakhir Ibu', 'Pekerjaan Ibu', 'Nama Ayah', 'Pendidikan Terakhir Ayah', 'Pekerjaan Ayah'];
      for (let n = 1; n <= 4; n++) head.push(`Saudara Kandung (${n})`, `Jenis Kelamin (${n})`, `Tanggal Lahir (${n})`);
      head.push('Emergency - Nama', 'Emergency - Hubungan', 'Emergency - Nomor Telepon', 'Emergency - WhatsApp', 'Status Perkawinan', 'Blok Kamar', 'Keterangan Mess', 'Verifikasi Data', 'Catatan Kepegawaian');
      if (PROJ.sites) head.push('Jobsite');
      if (kind === 'out') head.push('Tanggal Keluar', 'Alasan Keluar');
      const aoa = [head];
      rowsOf(kind).forEach((r, k) => {
        const p = r.p, d = getP(p, r.site && r.site.id) || {};
        const row = [k + 1, d.nip || '', d.nik || '', d.kk || '', p.nama, d.npwp || '', d.hp || '', d.wa || '', p.jabatan || '', p.dept || '', p.level || '', p.kontrak || '', dt(p.akhir), p.poh || '',
          dt(p.masuk), p.masuk ? masaKerja(p.masuk, p.keluar) : '', p.jk || '', d.agama || '', d.tmpLahir || '', dt(d.tglLahir), umur(d.tglLahir), p.pendidikan || '', d.alamatDom || '', d.alamat || '', p.kategori || '', d.tempatKerja || '', p.site || '',
          d.rek || '', d.bank || '', d.rekNama || '', d.bpjsKes || '', d.bpjsTk || '', d.ibu || '', d.ibuPend || '', d.ibuKerja || '', d.ayah || '', d.ayahPend || '', d.ayahKerja || ''];
        for (let n = 1; n <= 4; n++) row.push(d[`sdr${n}`] || '', d[`sdr${n}Jk`] || '', dt(d[`sdr${n}Tgl`]));
        row.push(d.emNama || '', d.emHub || '', d.emHp || '', d.emWa || '', d.status || '', d.kamar || '', d.ketMess || '', p.statusData || '', p.catatanHR || '');
        if (PROJ.sites) row.push(r.site ? r.site.name : '');
        if (kind === 'out') row.push(dt(p.keluar), p.alasan || '');
        aoa.push(row);
      });
      const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true, dateNF: 'dd/mm/yyyy' });
      ws['!cols'] = head.map((h) => ({ wch: Math.max(10, Math.min(28, h.length + 2)) }));
      ws['!freeze'] = { xSplit: 5, ySplit: 1 };
      return ws;
    };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet('aktif'), 'MP Aktif');
    XLSX.utils.book_append_sheet(wb, sheet('out'), 'MP Out');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellDates: true });
    save(`Data_Lengkap_${(PROJ.title || 'Manpower').replace(/^Monitoring\s+/i, '').replace(/[^\w-]+/g, '_')}_${TODAY}.xlsx`,
      new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  }

  // ---------- klik ----------
  document.addEventListener('click', async (e) => {
    const pv = e.target.closest('[data-pv]'), mi = e.target.closest('[data-mpin]'), xl = e.target.closest('#pvXlsx');
    if (!pv && !mi && !xl) return;
    e.stopPropagation(); e.preventDefault();
    if (xl) { if (ok()) exportFull(); return; }
    if (pv) {
      if (!ok()) return;
      const [sid, kind, i] = pv.dataset.pv.split('|');
      const src = sid === WEB_ID ? DATA : (typeof SITE_DATA !== 'undefined' && SITE_DATA[sid]) || (window.SITE_SEEDS && SITE_SEEDS[sid]) || {};
      const p = ((kind === 'out' ? src.keluar : src.aktif) || [])[+i];
      if (p) pvForm(sid, p);
      return;
    }
    if (!CAN_EDIT) return;
    const [sid, i] = mi.dataset.mpin.split('|');
    if (sid !== WEB_ID && typeof switchSite === 'function') await switchSite(sid);
    restoreForm(+i);
  }, true);

  const css = document.createElement('style');
  css.textContent = '.kfiles{display:flex;flex-direction:column;gap:6px;margin:4px 0 10px}.kfile{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border:1px solid var(--line,#e8e8ea);border-radius:10px;padding:6px 8px}.kfile .kk{font-size:11px;font-weight:800;color:var(--muted,#757579);min-width:96px}.kfile .fchip2{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kfile .small{margin-left:auto}.kdrop{border:2px dashed #f3c4c4;border-radius:12px;background:#fefafa;padding:12px;margin-bottom:10px}.kdrop.over{border-color:var(--primary,#dc3737);background:#fceded}.kdrop .row2{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.kbar{height:7px;border-radius:4px;background:#efeff0;overflow:hidden;margin-top:4px}.kbar i{display:block;height:100%;background:linear-gradient(90deg,#e55353,#ef9696)}.ab.inb{color:var(--good,#15803d)}.ab.pvb{color:var(--primary-ink)}.pvfs{display:inline-flex;gap:4px;flex-wrap:wrap;align-items:center;max-width:260px}a.fchip2.pvf{font-size:11px;padding:2px 8px;white-space:nowrap}a.fchip2.pvf.pen{background:#DCFCE7;color:#15803D}.lnk{background:none;border:0;padding:0;color:var(--accent,#d94e4e);font:inherit;text-decoration:underline;cursor:pointer}';
  document.head.appendChild(css);
  if (WEB.ready) render();
})();
