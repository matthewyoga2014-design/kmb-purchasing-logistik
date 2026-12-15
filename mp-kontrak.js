/* Menu "Kontrak & Penilaian": kalender habis kontrak per bulan (12 bulan / per tahun), pengingat,
 * riwayat kontrak per orang (kontrak ke-berapa) + upload file penilaian kinerja.
 * Tanggal habis kontrak diambil dari kolom Akhir Kontrak di MP Aktif (tanpa input ulang).
 * Riwayat & penilaian = data pribadi (kta_mp_private, hanya Pemilik & Editor yang login); file penilaian ikut
 * tersalin ke Google Drive bersama Berkas Karyawan.
 * Pakai: <script src="../mp-kontrak.js"></script> SETELAH mp-private.js & mp-cols.js. */
(function () {
  'use strict';
  if (typeof PAGES === 'undefined' || typeof render !== 'function' || typeof pageDashboard !== 'function' || typeof DATA === 'undefined') return;
  const MN = typeof MONTHS_L !== 'undefined' ? MONTHS_L : ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const h = (s) => esc(String(s == null ? '' : s));
  const P = () => window.KMBPriv;
  const privOk = () => !!(P() && P().ok && P().ok());
  const canAct = () => typeof CAN_EDIT !== 'undefined' && CAN_EDIT === true && privOk();
  const isoD = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const ym = (d) => d.slice(0, 7);
  const addM = (y, m, n) => { const t = y * 12 + (m - 1) + n; return [Math.floor(t / 12), (t % 12) + 1]; };
  const ymOf = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const addMonths = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return d.toISOString().slice(0, 10); };
  const NILAI = [['', '— pilih —'], 'Sangat Baik', 'Baik', 'Cukup', 'Kurang'];
  const NOW = () => (typeof TODAY !== 'undefined' ? TODAY : new Date().toISOString().slice(0, 10));

  PAGES.splice(PAGES.findIndex((x) => x.id === 'karyawan') + 1, 0, {
    id: 'kontrak', label: 'Kontrak & Penilaian', grp: 'Monitoring',
    ic: '<rect x="4" y="5" width="16" height="16" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  });
  try { const t = (location.hash || '').slice(1) || sessionStorage.getItem('mp5-page') || (typeof store !== 'undefined' && store.get('mp5-page')); if (t === 'kontrak') ui.page = 'kontrak'; } catch (e) {}
  if (!ui.kyr) ui.kyr = 'next';
  try { ui.ktv = sessionStorage.getItem('kt-ktv') || 'habis'; } catch (e) { ui.ktv = 'habis'; }

  // ---------- data ----------
  function rows() {
    let list;
    if (PROJ.sites && typeof siteRows === 'function') list = siteRows('aktif');
    else list = (DATA.aktif || []).map((p, i) => ({ p, i, site: { id: WEB_ID, name: (PROJ.short || PROJ.name || '') } }));
    if (hasArea() && ui.afl !== 'all') list = list.filter((r) => areaOk(r.p.area));
    return list.map((r) => {
      const akhir = isoD(r.p.akhir) ? r.p.akhir : null;
      const pv = privOk() ? (P().row(r.site.id, r.p.nama) || {}) : null;
      const hist = pv && Array.isArray(pv.kontrak) ? pv.kontrak : [];
      const ke = pv ? (+pv.kontrakKe || (hist.length ? (+hist[hist.length - 1].ke || hist.length) + 1 : 1)) : null;
      const nPen = pv ? (+pv.penilaianAwal || 0) + hist.filter((x) => x.nilai || x.file).length : null;
      return { ...r, akhir, d: akhir ? diff(akhir, NOW()) : null, pv, hist, ke, nPen, pen: pv && pv.penilaianKini, stop: pv && pv.kontrakSelesai };
    });
  }
  function months() {
    const [y0, m0] = NOW().split('-').map(Number);
    if (ui.kyr === 'next') return Array.from({ length: 12 }, (_, i) => { const [y, m] = addM(y0, m0, i); return { y, m, k: ymOf(y, m) }; });
    return Array.from({ length: 12 }, (_, i) => ({ y: +ui.kyr, m: i + 1, k: ymOf(+ui.kyr, i + 1) }));
  }
  const masaKerja = (m) => { if (!isoD(m)) return ''; const a = new Date(m + 'T00:00:00Z'), b = new Date(NOW() + 'T00:00:00Z'); let mo = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth()); if (b.getUTCDate() < a.getUTCDate()) mo--; if (mo < 0) return ''; const y = Math.floor(mo / 12), r = mo % 12; return (y ? y + ' th ' : '') + r + ' bln'; };
  const mLabel = (k) => { const [y, m] = k.split('-').map(Number); return `${MN[m - 1]} ${y}`; };

  // ---------- filter jobsite (KMB: beberapa jobsite) untuk MP Aktif / MP Out / Kontrak ----------
  const MULTI = !!(PROJ.sites && typeof siteRows === 'function');
  const JSF_PAGES = ['karyawan', 'kontrak'];
  let rawSiteRows = null;
  if (MULTI) {
    try { ui.jsf = sessionStorage.getItem('kt-jsf') || 'all'; } catch (e) { ui.jsf = 'all'; }
    if (!PROJ.sites.some((x) => x.id === ui.jsf)) ui.jsf = 'all';
    rawSiteRows = siteRows;
    siteRows = function (kind) {
      const r = rawSiteRows.apply(this, arguments);
      return ui.jsf !== 'all' && JSF_PAGES.includes(ui.page) ? r.filter((x) => x.site.id === ui.jsf) : r;
    };
  }
  function jsfBar(kind) {
    if (!MULTI) return '';
    const all = rawSiteRows(kind || 'aktif');
    const n = (id) => all.filter((x) => x.site.id === id).length;
    const chip = (id, label, c) => `<button type="button" class="kt-js${ui.jsf === id ? ' on' : ''}" data-jsf="${id}"${id !== 'all' && typeof siteTone === 'function' && ui.jsf !== id ? ` style="${siteTone(id)}"` : ''}>${h(label)} <small>${c}</small></button>`;
    return `<div class="kt-jsbar"><span class="small">Jobsite:</span>${chip('all', 'Semua jobsite', all.length)}${PROJ.sites.map((x) => chip(x.id, x.name, n(x.id))).join('')}</div>`;
  }
  if (MULTI) {
    const _pk = pageKaryawan;
    pageKaryawan = function () {
      let out = _pk.apply(this, arguments);
      out = out.replace('Filter jobsite hanya berlaku di MPP.', 'Pilih jobsite di bawah untuk menampilkan semua atau satu jobsite saja.');
      return out.replace('<div class="card"><div class="toolbar">', '<div class="card">' + jsfBar(ui.kt === 'out' ? 'out' : 'aktif') + '<div class="toolbar">');
    };
  }

  // ---------- filter Lokasi Kerja (KTA-TRA: Hauling / Mining dalam satu data) ----------
  const hasArea = () => !MULTI && (DATA.positions || []).some((p) => p.area);
  try { ui.afl = sessionStorage.getItem('kt-afl') || 'all'; } catch (e) { ui.afl = 'all'; }
  const areaOk = (a) => ui.afl === 'all' || String(a || '') === ui.afl;
  function areaBar(kind) {
    if (!hasArea()) return '';
    const L = (kind === 'out' ? DATA.keluar : DATA.aktif) || [];
    const n = (a) => L.filter((x) => x.area === a).length, none = L.filter((x) => !x.area).length;
    const chip = (id, label, c, cls) => `<button type="button" class="kt-js${ui.afl === id ? ' on' : ''}${cls ? ' ' + cls : ''}" data-afl="${id}">${label} <small>${c}</small></button>`;
    return `<div class="kt-jsbar"><span class="small">Lokasi kerja:</span>${chip('all', 'Semua', L.length)}${chip('Hauling', 'Hauling', n('Hauling'), 'ah')}${chip('Mining', 'Mining', n('Mining'), 'am')}${none ? `<span class="small">· ${none} belum ada lokasi</span>` : ''}</div>`;
  }
  if (!MULTI) {
    const _pk2 = pageKaryawan;
    pageKaryawan = function () {
      const out = _pk2.apply(this, arguments);
      return hasArea() ? out.replace('<div class="card"><div class="toolbar">', '<div class="card">' + areaBar(ui.kt === 'out' ? 'out' : 'aktif') + '<div class="toolbar">') : out;
    };
  }
  window.KTKontrak = { jsfBar, areaBar };
  function areaHide() {
    if (MULTI || ui.page !== 'karyawan' || ui.afl === 'all' || !hasArea()) return;
    const t = document.querySelector('#view table.mpp'); if (!t || !t.tBodies[0]) return;
    const H = Array.from(t.tHead ? t.tHead.rows[0].cells : []).map((th) => (th.dataset.mpl || th.textContent).trim().toLowerCase());
    const col = H.indexOf('lokasi kerja');
    Array.from(t.tBodies[0].rows).forEach((tr) => {
      if (tr.querySelector('td.empty')) return;
      const b = tr.querySelector('[data-emp]');
      let a = null;
      if (b) { const [k, i] = b.dataset.emp.split(':'); const x = (k === 'out' ? DATA.keluar : DATA.aktif)[+i]; a = x ? x.area : null; }
      else if (col >= 0 && tr.cells[col]) a = tr.cells[col].textContent.trim();
      if (!areaOk(a)) tr.hidden = true;
    });
  }

  // ---------- halaman ----------
  // ---------- Riwayat Penilaian: siapa saja yang dinilai per bulan (dari riwayat kontrak, termasuk yang sudah MP Out) ----------
  const locD = (iso) => { const d = new Date(iso); if (isNaN(d)) return null; const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  function nilaiEvents() {
    if (!privOk()) return [];
    const src = (kind) => (PROJ.sites && typeof siteRows === 'function') ? siteRows(kind) : ((kind === 'out' ? DATA.keluar : DATA.aktif) || []).map((p, i) => ({ p, i, site: { id: WEB_ID, name: (PROJ.short || PROJ.name || '') } }));
    const ev = [], seen = new Set();
    [['aktif', false], ['out', true]].forEach(([kind, out]) => src(kind).forEach((r) => {
      if (hasArea() && ui.afl !== 'all' && !areaOk(r.p.area)) return;
      const k = r.site.id + '|' + String(r.p.nama || '').toLowerCase().trim(); if (seen.has(k)) return; seen.add(k);
      const pv = P().row(r.site.id, r.p.nama) || {};
      (Array.isArray(pv.kontrak) ? pv.kontrak : []).forEach((x) => { const d = x.at && locD(x.at); if (d) ev.push({ d, r, out, ke: x.ke, hasil: x.hasil, nilai: x.nilai, file: x.file, catatan: x.catatan }); });
      const pk = pv.penilaianKini; if (pk && pk.at && locD(pk.at)) ev.push({ d: locD(pk.at), r, out, ke: null, hasil: 'Dinilai · keputusan belum', nilai: pk.nilai, file: pk.file, catatan: pk.catatan });
    }));
    return ev.sort((a, b) => b.d.localeCompare(a.d) || String(a.r.p.nama).localeCompare(String(b.r.p.nama)));
  }
  function nilaiView() {
    const multi = !!PROJ.sites, showA = hasArea();
    if (!privOk()) return '<div class="card"><div class="empty">🔒 Riwayat penilaian adalah data pribadi: hanya terlihat oleh Pemilik & Editor (login atau link editor atas nama email terdaftar).</div></div>';
    const st = P().state(), E = nilaiEvents(), cur = ym(NOW());
    const ms = [...new Set(E.map((x) => ym(x.d)).concat([cur]))].sort().reverse();
    if (!ui.knm || !ms.includes(ui.knm)) ui.knm = cur;
    const L = E.filter((x) => ym(x.d) === ui.knm);
    const nP = L.filter((x) => x.hasil === 'Diperpanjang').length, nT = L.filter((x) => x.hasil === 'Tidak diperpanjang').length;
    const hb = (x) => x.hasil === 'Diperpanjang' ? '<span class="kt-b ok">Diperpanjang</span>' : x.hasil === 'Tidak diperpanjang' ? '<span class="kt-b no">Tidak diperpanjang</span>' : `<span class="kt-b wait">${h(x.hasil || '–')}</span>`;
    const tbl = L.length ? `<div class="tw"><table class="t kt-t"><thead><tr><th>No</th><th>Tgl Dinilai</th><th>Nama</th><th>Jabatan</th>${multi || showA ? '<th>Jobsite</th>' : ''}<th>Kontrak ke</th><th>Keputusan</th><th>Hasil Penilaian</th><th>File</th><th>Catatan</th></tr></thead><tbody>
      ${L.map((x, n) => `<tr><td>${n + 1}</td><td class="nw">${fmt(x.d)}</td><td class="b">${h(x.r.p.nama)}${x.out ? ' <span class="kt-b no" title="Sudah MP Out">Sudah keluar</span>' : ''}</td><td>${h(x.r.p.jabatan || '')}</td>${multi ? `<td><span class="hs" style="${typeof siteTone === 'function' ? siteTone(x.r.site.id) : ''}">${h(x.r.site.name)}</span></td>` : showA ? `<td>${x.r.p.area ? h(x.r.p.area) : '–'}</td>` : ''}<td>${x.ke ? 'ke-' + h(x.ke) : '–'}</td><td>${hb(x)}</td><td>${x.nilai ? h(x.nilai) : '<span class="small">–</span>'}</td><td>${fileLink(x.file)}</td><td class="small">${h(x.catatan || '')}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">${st && st.loading ? 'Memuat riwayat…' : 'Tidak ada karyawan yang dinilai di ' + mLabel(ui.knm) + '.'}</div>`;
    return `<div class="card"><div class="ch" style="align-items:center"><div><h2>Riwayat Penilaian · ${mLabel(ui.knm)}</h2><p>${L.length} dinilai · ${nP} diperpanjang · ${nT} tidak diperpanjang${L.length - nP - nT ? ` · ${L.length - nP - nT} keputusan belum` : ''}. Tanggal = saat penilaian / keputusan disimpan di tombol PROSES.</p></div>
      <div class="acts"><label class="kt-msel">Bulan: <select id="ktNm">${ms.map((k) => `<option value="${k}"${k === ui.knm ? ' selected' : ''}>${mLabel(k)}${k === cur ? ' (bulan ini)' : ''} · ${E.filter((x) => ym(x.d) === k).length}</option>`).join('')}</select></label>${(typeof IS_OWNER !== 'undefined' && IS_OWNER) || (typeof DL !== 'undefined' && DL) ? '<button type="button" class="btn btn-g" id="ktNmX">Download Excel</button>' : ''}</div></div>${tbl}</div>`;
  }
  async function nilaiExcel() {
    if (typeof loadXLSX === 'function') { try { await loadXLSX(); } catch (e) {} }
    if (typeof XLSX === 'undefined') { toast('Pembuat Excel belum termuat. Periksa koneksi lalu coba lagi.', true); return; }
    const E = nilaiEvents(), multi = !!PROJ.sites, showA = hasArea();
    const head = ['Bulan', 'Tgl Dinilai', 'Nama', 'Jabatan'].concat(multi || showA ? ['Jobsite'] : [], ['Kontrak ke', 'Keputusan', 'Hasil Penilaian', 'File', 'Catatan', 'Status']);
    const aoa = [head].concat(E.map((x) => [mLabel(ym(x.d)), x.d, x.r.p.nama, x.r.p.jabatan || ''].concat(multi ? [x.r.site.name] : showA ? [x.r.p.area || ''] : [], [x.ke ? 'ke-' + x.ke : '', x.hasil || '', x.nilai || '', x.file ? x.file.name : '', x.catatan || '', x.out ? 'Sudah keluar' : 'Aktif'])));
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = head.map((c) => ({ wch: c === 'Nama' || c === 'File' ? 32 : c === 'Catatan' ? 30 : 16 }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Riwayat Penilaian');
    XLSX.writeFile(wb, `Riwayat_Penilaian_${(PROJ.short || PROJ.name || 'Manpower').replace(/[^\w-]+/g, '_')}_${NOW()}.xlsx`);
  }
  const ktTabs = () => `<div class="kt-tabs"><button type="button" data-ktv="habis" class="${ui.ktv !== 'nilai' ? 'on' : ''}">Habis Kontrak</button><button type="button" data-ktv="nilai" class="${ui.ktv === 'nilai' ? 'on' : ''}">Riwayat Penilaian</button></div>`;
  function pageKontrak() {
    if (ui.ktv === 'nilai') {
      const multi = !!PROJ.sites;
      return `<div class="ph"><div><div class="eyebrow">Database</div><h1>Kontrak & Penilaian</h1><p>Riwayat penilaian per bulan${multi ? (ui.jsf && ui.jsf !== 'all' ? ' · jobsite ' + h((PROJ.sites.find((x) => x.id === ui.jsf) || {}).name || '') : ' · semua jobsite') : ''}: pilih bulan untuk melihat siapa saja yang dinilai, termasuk karyawan yang sudah keluar.</p></div></div>
        ${ktTabs()}${jsfBar('aktif')}${areaBar('aktif')}${nilaiView()}`;
    }
    const R = rows(), cur = ym(NOW()), [y0, m0] = NOW().split('-').map(Number), nxt = ymOf(...addM(y0, m0, 1));
    const withEnd = R.filter((r) => r.akhir), noEnd = R.filter((r) => !r.akhir);
    const lewat = withEnd.filter((r) => r.d <= 0 && !r.stop), d30 = withEnd.filter((r) => r.d > 0 && r.d <= 30);
    const M = months();
    if (!ui.ksel) ui.ksel = lewat.length ? 'lewat' : cur;
    const byM = {}; withEnd.forEach((r) => { (byM[ym(r.akhir)] = byM[ym(r.akhir)] || []).push(r); });
    const tile = (o) => {
      const L = byM[o.k] || [], cls = o.k === cur ? 'now' : o.k === nxt ? 'soon' : o.k < cur ? 'past' : '';
      const sudah = L.filter((r) => r.stop).length;
      return `<button type="button" class="kt-m ${cls}${ui.ksel === o.k ? ' on' : ''}${L.length ? '' : ' zero'}" data-ksel="${o.k}">
        <span class="kt-mn">${MN[o.m - 1]}<small>${o.y}</small></span><b>${L.length}</b><span class="kt-ms">${L.length ? 'orang habis kontrak' : 'tidak ada'}</span>
        ${o.k === cur ? '<i class="kt-tag">Bulan ini</i>' : o.k === nxt ? '<i class="kt-tag">Bulan depan</i>' : ''}${sudah ? `<span class="kt-ms">${sudah} sudah diproses</span>` : ''}</button>`;
    };
    const years = [y0 - 1, y0, y0 + 1, y0 + 2];
    let sel, selTitle, selNote = '';
    if (ui.ksel === 'lewat') { sel = lewat; selTitle = 'Sudah lewat, belum diproses'; selNote = 'Akhir kontrak sudah lewat tetapi belum diperpanjang / diputuskan. Perpanjang, atau tandai tidak diperpanjang (otomatis pindah ke MP Out).'; }
    else if (ui.ksel === 'd30') { sel = d30; selTitle = 'Habis dalam 30 hari ke depan'; }
    else if (ui.ksel === 'tanpa') { sel = noEnd; selTitle = 'Tanpa tanggal akhir kontrak'; selNote = 'Harian Lepas / karyawan tetap / tanggal akhir belum diisi. Tidak masuk kalender; isi Akhir Kontrak di MP Aktif bila perlu.'; }
    else { sel = byM[ui.ksel] || []; selTitle = 'Habis kontrak ' + mLabel(ui.ksel); }
    sel = sel.slice().sort((a, b) => (a.akhir || '9').localeCompare(b.akhir || '9') || String(a.p.nama).localeCompare(String(b.p.nama)));
    const st = privOk() ? P().state() : null;
    const multi = !!PROJ.sites, showA = hasArea();
    const sisa = (r) => r.akhir == null ? '<span class="small">–</span>' : r.stop ? '<span class="dd">Selesai</span>' : r.d <= 0 ? `<span class="dd crit">Lewat ${-r.d} hari</span>` : `<span class="dd ${r.d <= 30 ? 'warn' : 'good'}">${r.d} hari</span>`;
    const penB = (r) => !r.pv ? '<span class="small">🔒</span>' : (r.stop ? '<span class="kt-b no">Tidak diperpanjang</span>' : r.pen ? `<span class="kt-b ok" title="${h(r.pen.nilai || '')}">✓ Sudah dinilai${r.pen.nilai ? ' · ' + h(r.pen.nilai) : ''}</span>` : '<span class="kt-b wait">Belum dinilai</span>') + `<div class="small kt-np">${r.nPen ? r.nPen + '× dinilai sebelumnya' : 'belum pernah dinilai'}</div>`;
    const tbl = sel.length ? `<div class="tw"><table class="t kt-t"><thead><tr><th>No</th><th>Nama</th><th>Jabatan</th>${multi || showA ? '<th>Jobsite</th>' : ''}<th>Tgl Masuk</th><th>Status Kontrak</th><th>Akhir Kontrak</th><th>Sisa</th><th>Kontrak ke</th><th>Penilaian</th><th>Aksi</th></tr></thead><tbody>
      ${sel.map((r, n) => `<tr><td>${n + 1}</td><td class="b">${h(r.p.nama)}</td><td>${h(r.p.jabatan || '')}</td>${multi ? `<td><span class="hs" style="${typeof siteTone === 'function' ? siteTone(r.site.id) : ''}">${h(r.site.name)}</span></td>` : showA ? `<td>${r.p.area ? `<span class="abadge ${r.p.area === 'Mining' ? 'am' : 'ah'}">${h((PROJ.short || 'KTA - TRA') + ' ' + r.p.area)}</span>` : '<span class="small">–</span>'}</td>` : ''}
        <td class="nw">${r.p.masuk ? fmt(r.p.masuk) + `<div class="small">${masaKerja(r.p.masuk)}</div>` : '<span class="small">–</span>'}</td><td>${r.p.kontrak ? h(r.p.kontrak) : '<span class="kt-b wait" title="Isi Status Kontrak di MP Aktif">Belum diisi</span>'}</td><td class="nw">${r.akhir ? fmt(r.akhir) : '–'}</td><td class="nw">${sisa(r)}</td>
        <td>${r.pv ? `<b>ke-${r.ke}</b>${r.hist.length ? ` <span class="small">(${r.hist.length} riwayat)</span>` : ''}` : '<span class="small">🔒</span>'}</td><td>${penB(r)}</td>
        <td class="nw"><span class="acts"><button type="button" class="ab" data-kact="riwayat|${r.site.id}|${r.i}">${privOk() ? 'RIWAYAT' : 'DETAIL'}</button>${canAct() && r.akhir ? `<button type="button" class="ab kt-go" data-kact="proses|${r.site.id}|${r.i}">PROSES</button>` : ''}</span></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">Tidak ada karyawan di daftar ini.</div>';
    return `<div class="ph"><div><div class="eyebrow">Database</div><h1>Kontrak & Penilaian</h1><p>Pengingat habis kontrak per bulan dari kolom Akhir Kontrak di MP Aktif${multi ? (ui.jsf && ui.jsf !== 'all' ? ' · jobsite ' + h((PROJ.sites.find((x) => x.id === ui.jsf) || {}).name || '') : ' · semua jobsite') : ''}. Klik bulan untuk melihat siapa saja yang habis kontrak.</p></div>
      <div class="acts"><details class="rkm" id="ktRk"><summary class="btn btn-g" title="Rekap habis kontrak per bulan (No, Nama, Jabatan, Akhir Kontrak)">Rekap Habis Kontrak <span aria-hidden="true">▾</span></summary><div class="rkm-p"><button type="button" data-ktr="print">Print / PDF</button><button type="button" data-ktr="xlsx">Download Excel</button></div></details>${(typeof IS_OWNER !== 'undefined' && IS_OWNER) || (typeof DL !== 'undefined' && DL) ? '<button type="button" class="btn btn-g" id="ktXlsx">Download Excel (lengkap)</button>' : ''}${penBtn()}</div></div>
      ${ktTabs()}${jsfBar('aktif')}${ui.page === 'kontrak' ? areaBar('aktif') : ''}
      <div class="kt-sum">
        <button type="button" class="kt-c crit${ui.ksel === 'lewat' ? ' on' : ''}" data-ksel="lewat"><b>${lewat.length}</b><span>Sudah lewat, belum diproses</span></button>
        <button type="button" class="kt-c warn${ui.ksel === 'd30' ? ' on' : ''}" data-ksel="d30"><b>${d30.length}</b><span>Habis ≤ 30 hari</span></button>
        <button type="button" class="kt-c${ui.ksel === cur ? ' on' : ''}" data-ksel="${cur}"><b>${(byM[cur] || []).length}</b><span>Habis bulan ini (${MN[m0 - 1]})</span></button>
        <button type="button" class="kt-c mute${ui.ksel === 'tanpa' ? ' on' : ''}" data-ksel="tanpa"><b>${noEnd.length}</b><span>Tanpa tanggal akhir</span></button>
      </div>
      <div class="card"><div class="kt-yr"><span class="small">Tampilkan:</span><button type="button" class="kt-y${ui.kyr === 'next' ? ' on' : ''}" data-kyr="next">12 bulan ke depan</button>${years.map((y) => `<button type="button" class="kt-y${String(ui.kyr) === String(y) ? ' on' : ''}" data-kyr="${y}">${y}</button>`).join('')}</div>
        <div class="kt-grid">${M.map(tile).join('')}</div></div>
      <div class="card"><div class="ch"><div><h2>${h(selTitle)} <span class="small">· ${sel.length} orang</span></h2>${selNote ? `<p>${selNote}</p>` : ''}</div></div>
        ${privOk() ? (st && st.loading ? '<p class="small">Memuat riwayat kontrak…</p>' : '') : '<p class="small">🔒 Kontrak ke-berapa, riwayat dan file penilaian adalah data pribadi: hanya terlihat oleh Pemilik & Editor yang login dengan email terdaftar.</p>'}
        ${tbl}</div>`;
  }

  const _dash = pageDashboard;
  pageDashboard = function (D) {
    if (ui.page === 'kontrak') return pageKontrak(D);
    let out = _dash.apply(this, arguments);
    try {
      const R = rows().filter((r) => r.akhir), lw = R.filter((r) => r.d <= 0 && !r.stop).length, d30 = R.filter((r) => r.d > 0 && r.d <= 30).length;
      if ((lw || d30) && ui.dsub && ui.dsub !== 'ringkasan') {   // di Ringkasan sudah ada di kotak 'Perlu perhatian'
        const ban = `<button type="button" class="kt-rem" data-kgo="${lw ? 'lewat' : 'd30'}"><b>⏰ Pengingat kontrak</b><span>${lw ? `<b>${lw}</b> sudah lewat akhir kontrak` : ''}${lw && d30 ? ' · ' : ''}${d30 ? `<b>${d30}</b> habis dalam 30 hari` : ''}</span><u>Lihat Kontrak & Penilaian →</u></button>`;
        out = out.replace(/(<div class="ph">[\s\S]*?<\/div>\s*<\/div>)/, '$1' + ban);
        if (out.indexOf('kt-rem') < 0) out = ban + out;
      }
    } catch (e) {}
    return out;
  };
  const _render = render;
  render = function () {
    const r = _render.apply(this, arguments);
    try { areaHide(); } catch (e) {}
    if (ui.page === 'kontrak' && privOk()) { const s = P().state(); if (s.loading) { clearTimeout(render._kt); render._kt = setTimeout(() => { if (ui.page === 'kontrak') render(); }, 700); } }
    return r;
  };

  // ---------- riwayat ----------
  function findRow(sid, i) { return rows().find((r) => r.site.id === sid && String(r.i) === String(i)); }
  const fileLink = (f) => f && f.id ? `<button type="button" class="fchip2 kt-f" data-kfile="${h(f.id)}" data-kname="${h(f.name)}">📄 ${h(f.name)}</button>` : '<span class="small">–</span>';
  function openRiwayat(r) {
    FORM = null;
    const hist = r.hist.slice().reverse();
    document.getElementById('dialog').innerHTML = `<button type="button" class="x" id="mClose" aria-label="Tutup">×</button>
      <div class="eyebrow">Riwayat kontrak</div><h2 id="mTitle" style="font-size:19px;margin-bottom:4px">${h(r.p.nama)}</h2>
      <p class="small" style="margin:0 0 10px">${h(r.p.jabatan || '')} · ${h(r.site.name || '')} · ${h(r.p.kontrak || '')} · masuk ${r.p.masuk ? fmt(r.p.masuk) : '–'}</p>
      ${r.pv ? `<div class="kt-now"><div><span class="small">Kontrak saat ini</span><b>ke-${r.ke}</b></div><div><span class="small">Periode</span><b>${r.pv.kontrakMulai ? fmt(r.pv.kontrakMulai) : (r.p.masuk ? fmt(r.p.masuk) : '–')} – ${r.akhir ? fmt(r.akhir) : '–'}</b></div><div><span class="small">Penilaian</span><b>${r.nPen || 0}× dinilai</b>${r.pen && r.pen.file ? fileLink(r.pen.file) : ''}</div></div>
      <div class="kt-h"><b>Riwayat (${hist.length})</b></div>
      ${hist.length ? `<div class="tw"><table class="t"><thead><tr><th>Kontrak</th><th>Periode</th><th>Hasil</th><th>Penilaian</th><th>File</th><th>Catatan</th></tr></thead><tbody>${hist.map((x) => `<tr><td>ke-${h(x.ke)}</td><td class="nw">${x.mulai ? fmt(x.mulai) : '–'} – ${x.akhir ? fmt(x.akhir) : '–'}</td><td><span class="kt-b ${x.hasil === 'Diperpanjang' ? 'ok' : 'no'}">${h(x.hasil)}</span></td><td>${h(x.nilai || '–')}</td><td>${fileLink(x.file)}</td><td class="small">${h(x.catatan || '')}<br><span class="small">${x.by ? h(x.by) : ''}</span></td></tr>`).join('')}</tbody></table></div>` : '<p class="small">Belum ada riwayat. Riwayat bertambah otomatis setiap kontrak diproses (diperpanjang / tidak).</p>'}
      ${canAct() ? `<form id="ktKe" class="kt-ke"><div class="small" style="flex-basis:100%"><b>Penyesuaian data awal</b> · isi bila sebelum web ini karyawan sudah beberapa kali dikontrak / dinilai.</div><label>Kontrak ke- saat ini <input type="number" min="1" max="50" id="ktKeN" value="${r.ke}"></label><label>Sudah dinilai (sebelum web ini) <input type="number" min="0" max="50" id="ktPenN" value="${+(r.pv && r.pv.penilaianAwal) || 0}"> kali</label><button type="submit" class="btn btn-g btn-sm">Simpan</button></form>` : ''}`
      : '<p class="small">🔒 Riwayat kontrak & penilaian hanya terlihat oleh Pemilik & Editor yang login dengan email terdaftar.</p>'}
      <div class="factions"><span style="flex:1"></span><button type="button" class="btn btn-g" id="fCancel">Tutup</button>${canAct() && r.akhir ? `<button type="button" class="btn btn-p" data-kact="proses|${r.site.id}|${r.i}">Proses kontrak</button>` : ''}</div>`;
    document.getElementById('modal').hidden = false;
    const fk = document.getElementById('ktKe');
    if (fk) fk.onsubmit = async (e) => {
      e.preventDefault(); const n = Math.max(1, Math.min(50, Math.round(+document.getElementById('ktKeN').value || 1)));
      const np = Math.max(0, Math.min(50, Math.round(+document.getElementById('ktPenN').value || 0)));
      try { await P().patch(r.site.id, r.p.nama, (d) => { d.kontrakKe = n; d.penilaianAwal = np; return d; }); } catch (err) { toast('Gagal menyimpan: ' + (err.message || 'periksa koneksi'), true); return; }
      if (window.KTALog) KTALog.log(`Atur data kontrak ${r.p.nama}`, [`Kontrak ke-${n}`, `Penilaian sebelumnya: ${np} kali`]);
      toast(`${r.p.nama}: kontrak ke-${n}, ${np}× dinilai sebelumnya.`); openRiwayat(findRow(r.site.id, r.i) || r); render();
    };
  }

  // ---------- proses kontrak (perpanjang / tidak) + upload penilaian ----------
  async function uploadPen(r, file, ke) {
    if (!file) return null;
    if (file.size > 20 * 1024 * 1024) throw new Error('File lebih dari 20 MB');
    const up = await WEB_ASSETS.upload(file);
    const meta = { id: up.id, name: penName(r, ke, file.name), kind: 'Penilaian Kinerja', size: file.size, mime: file.type || '', at: new Date().toISOString(), by: (window.KMBWho ? KMBWho() : (WEB.user && WEB.user.email) || 'Editor link') };
    return meta;
  }
  async function openProses(sid, i) {
    if (!canAct()) { toast('Hanya Pemilik & Editor (login atau link editor atas nama email terdaftar) yang bisa memproses kontrak.', true); return; }
    if (sid !== WEB_ID && typeof switchSite === 'function') { await switchSite(sid); }
    const r = findRow(sid, i);
    if (!r) { toast('Data karyawan tidak ditemukan. Muat ulang halaman.', true); return; }
    const nextEnd = r.akhir ? addDays(addMonths(addDays(r.akhir, 1), 6), -1) : '';
    openForm({
      eyebrow: 'Proses kontrak · kontrak ke-' + r.ke, title: r.p.nama,
      intro: `${h(r.p.jabatan || '')} · akhir kontrak <b>${r.akhir ? fmt(r.akhir) : '–'}</b>. Penilaian dan keputusan disimpan di riwayat kontrak.`,
      values: { hasil: 'Diperpanjang', akhirBaru: nextEnd, keBaru: r.ke + 1, nilai: r.pen ? r.pen.nilai : '', catatan: '' },
      sections: [
        { title: 'Penilaian kinerja kontrak ke-' + r.ke, fields: [
          { k: 'nilai', label: 'Hasil penilaian', type: 'select', options: NILAI },
          { k: 'pen', label: 'File penilaian kinerja (PDF / JPG / PNG)', type: 'upload' },
          { k: 'catatan', label: 'Catatan', type: 'textarea', rows: 2, full: true },
        ] },
        { title: 'Keputusan', fields: [
          { k: 'hasil', label: 'Kontrak', type: 'select', options: ['Diperpanjang', 'Tidak diperpanjang'], req: true },
          { k: 'akhirBaru', label: 'Akhir kontrak baru', type: 'date', hint: 'Diisi bila diperpanjang. Akhir Kontrak di MP Aktif ikut berubah.' },
          { k: 'keBaru', label: 'Menjadi kontrak ke-', type: 'number' },
        ] },
      ],
      files: r.pen && r.pen.file ? { pen: { id: r.pen.file.id, name: r.pen.file.name } } : {},
      submit: 'Simpan',
      onSave: async (v) => {
        const er = document.getElementById('ferr');
        const fail = (m) => { er.textContent = m; er.hidden = false; return false; };
        const perp = v.hasil === 'Diperpanjang';
        if (perp && !isoD(v.akhirBaru)) return fail('Isi Akhir kontrak baru.');
        if (perp && r.akhir && v.akhirBaru <= r.akhir) return fail('Akhir kontrak baru harus setelah ' + fmt(r.akhir) + '.');
        if (FORM && FORM.uploading) return fail('Tunggu upload file selesai.');
        const up = FORM && FORM.files && FORM.files.pen;
        const isNew = up && up.id && !(r.pen && r.pen.file && r.pen.file.id === up.id);
        const meta = isNew ? { id: up.id, name: penName(r, r.ke, up.name || 'berkas'), kind: 'Penilaian Kinerja', mime: up.type || '', at: new Date().toISOString(), by: (window.KMBWho ? KMBWho() : (WEB.user && WEB.user.email) || 'Editor link') } : null;
        const penFile = meta || (up && up.id ? (r.pen && r.pen.file) : null) || null;
        const entry = { ke: r.ke, mulai: (r.pv && r.pv.kontrakMulai) || r.p.masuk || null, akhir: r.akhir, hasil: v.hasil, nilai: v.nilai || null, catatan: v.catatan || null, file: penFile, at: new Date().toISOString(), by: (window.KMBWho ? KMBWho() : (WEB.user && WEB.user.email) || 'Editor link') };
        try {
          await P().patch(r.site.id, r.p.nama, (d) => {
            d.kontrak = (Array.isArray(d.kontrak) ? d.kontrak : []).concat([entry]);
            if (meta) d.files = (Array.isArray(d.files) ? d.files : []).concat([meta]);
            delete d.penilaianKini;
            if (perp) { d.kontrakKe = Math.max(1, Math.round(+v.keBaru || r.ke + 1)); d.kontrakMulai = addDays(r.akhir, 1); delete d.kontrakSelesai; }
            else d.kontrakSelesai = true;
            return d;
          });
        } catch (err) { return fail('Gagal menyimpan riwayat: ' + (err.message || 'periksa koneksi')); }
        if (window.KTALog) KTALog.log(`${perp ? 'Perpanjang' : 'Tidak perpanjang'} kontrak ${r.p.nama}`, [`Kontrak ke-${r.ke}${perp ? ' → ke-' + (v.keBaru || r.ke + 1) + ', akhir ' + fmt(r.akhir) + ' → ' + fmt(v.akhirBaru) : ''}`].concat(v.nilai ? ['Penilaian: ' + v.nilai] : []).concat(meta ? ['File: ' + meta.name] : []));
        if (perp) {
          const nm = normName(r.p.nama);
          await commit((S) => { const x = (S.aktif || [])[r.i] && normName(S.aktif[r.i].nama) === nm ? S.aktif[r.i] : (S.aktif || []).find((a) => normName(a.nama) === nm); if (x) x.akhir = v.akhirBaru; }, `Kontrak ${r.p.nama} diperpanjang sampai ${fmt(v.akhirBaru)}.`);
        } else {
          if (typeof window.mpJadwalOut === 'function' && r.site.id === (typeof WEB_ID !== 'undefined' ? WEB_ID : r.site.id)) {
            const tg = r.akhir && r.akhir > TODAY ? r.akhir : TODAY;
            await window.mpJadwalOut(r.p.nama, tg, 'Habis Kontrak', tg > TODAY ? `${r.p.nama} tidak diperpanjang. Otomatis pindah ke MP Out pada ${fmt(tg)} (akhir kontrak).` : `${r.p.nama} tidak diperpanjang dan kontraknya sudah habis, dipindah ke MP Out.`);
          } else {
            toast(`${r.p.nama} ditandai tidak diperpanjang. Lanjutkan dengan tombol MP OUT di menu MP Aktif.`);
            setTimeout(render, 0);
          }
        }
        return true;
      },
    });
    const ferr = null;
    if (ferr) ferr.insertAdjacentHTML('beforebegin', `<div class="kt-up"><label class="b">File penilaian kinerja <span class="small">(PDF / foto, maks 20 MB)</span></label><input type="file" id="ktFile" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx">${r.pen && r.pen.file ? `<div class="small">Sudah ada: ${h(r.pen.file.name)}</div>` : ''}<div class="small">File tersimpan di riwayat kontrak dan ikut tersalin ke Google Drive (Berkas Karyawan).</div></div>`);
    const sel = document.getElementById('f_hasil'), ab = document.getElementById('f_akhirBaru'), kb = document.getElementById('f_keBaru');
    const sync = () => { const on = sel.value === 'Diperpanjang'; [ab, kb].forEach((x) => { if (!x) return; x.disabled = !on; const w = x.closest('.fld, label, div'); if (w) w.style.opacity = on ? '' : '.45'; }); };
    if (sel) { sel.addEventListener('change', sync); sync(); }
  }

  // ---------- Excel ----------
  async function excel() {
    if (typeof loadXLSX === 'function') { try { await loadXLSX(); } catch (e) {} }
    if (typeof XLSX === 'undefined') { toast('Komponen Excel belum termuat, coba lagi.', true); return; }
    const R = rows().filter((r) => r.akhir), M = months(), wb = XLSX.utils.book_new();
    const multi = !!PROJ.sites, showA = hasArea();
    const head = ['No', 'Nama', 'Jabatan'].concat(multi || showA ? ['Jobsite'] : []).concat(['Status Kontrak', 'Tanggal Masuk', 'Akhir Kontrak', 'Sisa Hari']).concat(privOk() ? ['Kontrak ke', 'Sudah dinilai (kali)', 'Penilaian', 'Riwayat'] : []);
    const line = (r, n) => [n + 1, r.p.nama, r.p.jabatan || ''].concat(multi ? [r.site.name] : showA ? [r.p.area ? (PROJ.short || 'KTA - TRA') + ' ' + r.p.area : ''] : []).concat([r.p.kontrak || '', r.p.masuk ? fmt(r.p.masuk) : '', fmt(r.akhir), r.d]).concat(privOk() ? [r.ke, r.nPen || 0, r.stop ? 'Tidak diperpanjang' : r.pen ? 'Sudah dinilai' + (r.pen.nilai ? ' (' + r.pen.nilai + ')' : '') : 'Belum', r.hist.map((x) => `ke-${x.ke} ${x.hasil}${x.nilai ? ' (' + x.nilai + ')' : ''}`).join('; ')] : []);
    const rek = [['Rekap Habis Kontrak · ' + (PROJ.name || '') + ' · ' + (ui.kyr === 'next' ? '12 bulan ke depan' : ui.kyr)], [], ['Bulan', 'Jumlah', 'Nama']];
    M.forEach((o) => { const L = R.filter((r) => ym(r.akhir) === o.k); rek.push([mLabel(o.k), L.length, L.map((r) => r.p.nama).join(', ')]); });
    const lw = R.filter((r) => r.d <= 0 && !r.stop); rek.push([], ['Sudah lewat, belum diproses', lw.length, lw.map((r) => r.p.nama).join(', ')]);
    const ws0 = XLSX.utils.aoa_to_sheet(rek); ws0['!cols'] = [{ wch: 26 }, { wch: 9 }, { wch: 90 }];
    XLSX.utils.book_append_sheet(wb, ws0, 'Rekap');
    M.forEach((o) => {
      const L = R.filter((r) => ym(r.akhir) === o.k).sort((a, b) => a.akhir.localeCompare(b.akhir));
      const ws = XLSX.utils.aoa_to_sheet([[`Habis kontrak ${mLabel(o.k)} · ${L.length} orang`], [], head].concat(L.map(line)));
      ws['!cols'] = head.map((x) => ({ wch: /Nama|Riwayat/.test(x) ? 28 : /Jabatan|Penilaian/.test(x) ? 22 : 14 }));
      XLSX.utils.book_append_sheet(wb, ws, `${MN[o.m - 1].slice(0, 3)} ${o.y}`);
    });
    XLSX.writeFile(wb, `Habis_Kontrak_${(PROJ.short || PROJ.name || 'Manpower').replace(/[^\w-]+/g, '_')}_${ui.kyr === 'next' ? NOW() : ui.kyr}.xlsx`);
  }

  const penName = (r, ke, orig) => { const ext = (/\.[a-z0-9]{2,5}$/i.exec(orig || '') || [''])[0]; const js = (r.site && r.site.name) || (PROJ.short || PROJ.name || ''); return `Penilaian Kinerja - ${String(r.p.nama || '').replace(/[\\/:*?"<>|]+/g, ' ').trim()} - ${js}${r.p.area ? ' ' + r.p.area : ''} - Kontrak ke-${ke}${ext}`; };
  // Folder "Berkas Karyawan" per jobsite di Google Drive (Monitoring Manpower/<jobsite>/Berkas Karyawan/<Nama Karyawan>/…).
  // Jobsite yang belum punya berkas karyawan → folder jobsite-nya (folder Berkas Karyawan dibuat otomatis saat berkas pertama masuk).
  const DRIVE_BK = {
    'main': '1CaYTTsRi5rRqVdU3W3nmjjNQQFPMCn2f',
    'kmb-slr-maintenance': '1hbZ5tnXXAO7rT-xBkzOrq3mYXc4JB-aL',
    'kmb-slr-rekondisi': '1vQt9s_l-X-oSrv2mtBcP8AizQxe_GS28',
    'kmb-workshop': '1dL2mRnH6snfbk_-fWgu85jolj1jsMxWY',
    'kmb-c4': '1-IJAb3aQiWgT-jpug7X87w908SSH7taO',
    'bupr': '1wzu2PPEjjbiTttzWexEba1Q5aEbjnAsL', 'bupr-ampah': '1wzu2PPEjjbiTttzWexEba1Q5aEbjnAsL',
    'mbj': '1_WCECLy6jT0eqX80d6p8XEyO0Y6Ttd9k',
  };
  const penSites = () => (MULTI ? (ui.jsf && ui.jsf !== 'all' ? PROJ.sites.filter((x) => x.id === ui.jsf) : PROJ.sites) : [{ id: (typeof WEB_ID !== 'undefined' ? WEB_ID : PROJ.id), name: PROJ.short || PROJ.name || 'Jobsite' }]).filter((x) => DRIVE_BK[x.id]);
  const penCount = (sid) => rows().filter((r) => !sid || r.site.id === sid).reduce((a, r) => a + ((r.pv && Array.isArray(r.pv.files)) ? r.pv.files.filter((f) => f.kind === 'Penilaian Kinerja').length : 0), 0);
  function penOpen(sid) {
    const id = DRIVE_BK[sid]; if (!id) return;
    const w = window.open('https://drive.google.com/drive/folders/' + id, '_blank');
    try { if (w) w.opener = null; } catch (e) {}
    if (!w) { toast('Pop-up diblokir browser. Izinkan pop-up untuk web ini lalu coba lagi.', true); return; }
    toast('Folder Berkas Karyawan dibuka di Google Drive: satu folder per karyawan. Untuk mengunduh semuanya, klik kanan folder "Berkas Karyawan" di bagian atas → Download (jadi 1 ZIP, tetap per folder karyawan).');
  }
  function penBtn() {
    if (!(typeof IS_OWNER !== 'undefined' && IS_OWNER)) return '';   // folder Drive hanya milik Pemilik (tidak dibagikan)
    const S = penSites(); if (!S.length) return '';
    if (S.length === 1) return `<button type="button" class="btn btn-g" data-penf="${h(S[0].id)}" title="Buka folder Berkas Karyawan ${h(S[0].name)} di Google Drive (per karyawan)">📁 Folder Penilaian (Drive)</button>`;
    return `<details class="rkm" id="ktPenM"><summary class="btn btn-g" title="Buka folder Berkas Karyawan per jobsite di Google Drive">📁 Folder Penilaian (Drive) <span aria-hidden="true">▾</span></summary><div class="rkm-p">${S.map((x) => `<button type="button" data-penf="${h(x.id)}">${h(x.name)} <span class="small">· ${penCount(x.id)} penilaian</span></button>`).join('')}</div></details>`;
  }

  // ---------- Rekap habis kontrak: satu tabel per bulan (No, Nama, Jabatan, Akhir Kontrak) → Print/PDF & Excel ----------
  const MS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const dShort = (d) => `${+d.slice(8, 10)} ${MS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
  function rekData() {
    const R = rows().filter((r) => r.akhir);
    const jsCol = (MULTI && (!ui.jsf || ui.jsf === 'all')) || (hasArea() && (!ui.afl || ui.afl === 'all'));
    const scope = MULTI ? (ui.jsf && ui.jsf !== 'all' ? (PROJ.sites.find((x) => x.id === ui.jsf) || {}).name || '' : 'Semua jobsite') : (PROJ.short || PROJ.name || '') + (hasArea() && ui.afl && ui.afl !== 'all' ? ' ' + ui.afl : '');
    const groups = months().map((o) => ({ title: `${MN[o.m - 1]} ${o.y}`, L: R.filter((r) => ym(r.akhir) === o.k).sort((a, b) => a.akhir.localeCompare(b.akhir) || String(a.p.nama).localeCompare(String(b.p.nama))) })).filter((g) => g.L.length);
    const jsOf = (r) => MULTI ? r.site.name : r.p.area ? (PROJ.short || 'KTA - TRA') + ' ' + r.p.area : '';
    return { groups, jsCol, jsOf, scope, period: ui.kyr === 'next' ? '12 bulan ke depan' : 'Tahun ' + ui.kyr };
  }
  function rekPrint() {
    const D = rekData();
    if (!D.groups.length) { toast('Tidak ada karyawan habis kontrak di periode ini.', true); return; }
    const tbl = (g) => `<div class="blk"><div class="mt">${h(g.title)}</div><table><colgroup><col style="width:9%"><col style="width:${D.jsCol ? 36 : 45}%">${D.jsCol ? '<col style="width:20%"><col style="width:17%">' : '<col style="width:24%">'}<col style="width:${D.jsCol ? 18 : 22}%"></colgroup>
      <thead><tr><th>No</th><th>Nama</th><th>Jabatan</th>${D.jsCol ? '<th>Jobsite</th>' : ''}<th>Akhir Kontrak</th></tr></thead>
      <tbody>${g.L.map((r, i) => `<tr><td class="c">${i + 1}</td><td>${h(r.p.nama)}</td><td>${h(r.p.jabatan || '')}</td>${D.jsCol ? `<td>${h(D.jsOf(r))}</td>` : ''}<td class="c">${dShort(r.akhir)}</td></tr>`).join('')}</tbody></table></div>`;
    const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Rekap Habis Kontrak ${h(D.scope)}</title><style>
      @page{margin:12mm}*{box-sizing:border-box}body{margin:0;font-family:Calibri,"Segoe UI",Arial,sans-serif;font-size:11pt;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      h1{font-size:14pt;margin:0 0 2px}.sub{font-size:9pt;color:#444;margin:0 0 12px}.blk{break-inside:avoid;margin:0 0 16px}.mt{font-size:11.5pt;margin:0 0 2px}
      table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #000;padding:2px 6px;vertical-align:middle}th{background:#D9D9D9;font-weight:400;text-align:center}td.c{text-align:center}
    </style></head><body><h1>Rekap Habis Kontrak · ${h(D.scope)}</h1><p class="sub">${h(D.period)} · dicetak ${dShort(NOW())}</p>${D.groups.map(tbl).join('')}</body></html>`;
    let fr = document.getElementById('ktPrintFr');
    if (!fr) { fr = document.createElement('iframe'); fr.id = 'ktPrintFr'; fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(fr); }
    const w = fr.contentWindow; w.document.open(); w.document.write(html); w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch (e) { const x = window.open('', '_blank'); if (x) { x.document.write(html); x.document.close(); x.print(); } } }, 300);
  }
  let zipP = null;
  const loadZip = () => window.JSZip ? Promise.resolve(window.JSZip) : (zipP = zipP || new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'; sc.onload = () => ok(window.JSZip); sc.onerror = () => { zipP = null; no(new Error('JSZip')); }; document.head.appendChild(sc); }));
  async function rekXlsx() {
    const D = rekData();
    if (!D.groups.length) { toast('Tidak ada karyawan habis kontrak di periode ini.', true); return; }
    let Z; try { Z = await loadZip(); } catch (e) { toast('Pembuat Excel belum termuat. Periksa koneksi lalu coba lagi.', true); return; }
    const X = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    const nc = D.jsCol ? 5 : 4, L = (c) => String.fromCharCode(64 + c), serial = (d) => Math.round(Date.parse(d + 'T00:00:00Z') / 864e5) + 25569;
    // gaya: 1 judul, 2 catatan, 3 judul bulan, 4 header abu, 5 isi kiri, 6 isi tengah, 7 tanggal tengah
    const rows = []; let r = 1;
    const cs = (c, s, t) => `<c r="${L(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${X(t)}</t></is></c>`, cn = (c, s, v) => `<c r="${L(c)}${r}" s="${s}"><v>${v}</v></c>`;
    rows.push(`<row r="${r}" ht="20" customHeight="1">${cs(1, 1, 'Rekap Habis Kontrak · ' + D.scope)}</row>`); r++;
    rows.push(`<row r="${r}">${cs(1, 2, D.period + ' · dicetak ' + dShort(NOW()))}</row>`); r += 2;
    D.groups.forEach((g) => {
      rows.push(`<row r="${r}" ht="18" customHeight="1">${cs(1, 3, g.title)}</row>`); r++;
      rows.push(`<row r="${r}" ht="18" customHeight="1">${['No', 'Nama', 'Jabatan'].concat(D.jsCol ? ['Jobsite'] : []).concat(['Akhir Kontrak']).map((x, i) => cs(i + 1, 4, x)).join('')}</row>`); r++;
      g.L.forEach((x, i) => {
        const cells = [cn(1, 6, i + 1), cs(2, 5, x.p.nama), cs(3, 5, x.p.jabatan || '')].concat(D.jsCol ? [cs(4, 5, D.jsOf(x))] : []).concat([cn(nc, 7, serial(x.akhir))]);
        rows.push(`<row r="${r}" ht="17" customHeight="1">${cells.join('')}</row>`); r++;
      });
      r++;
    });
    const B = '<border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>';
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="d mmm yyyy"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font><font><sz val="9"/><color rgb="FF444444"/><name val="Calibri"/><family val="2"/></font><font><sz val="12"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>${B}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const widths = D.jsCol ? [6, 32, 20, 22, 17] : [8, 34, 20, 20];
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData>
<pageMargins left="0.47" right="0.47" top="0.47" bottom="0.47" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>`;
    const z = new Z();
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
    z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    z.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Rekap Habis Kontrak" sheetId="1" r:id="rId1"/></sheets></workbook>');
    z.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    z.file('xl/styles.xml', styles); z.file('xl/worksheets/sheet1.xml', sheet);
    const blob = await z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `Rekap_Habis_Kontrak_${String(D.scope).replace(/[^\w-]+/g, '_')}_${ui.kyr === 'next' ? NOW() : ui.kyr}.xlsx`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  document.addEventListener('click', (e) => {
    const m = document.getElementById('ktRk');
    const b = e.target.closest && e.target.closest('[data-ktr]');
    if (b) { e.preventDefault(); if (m) m.open = false; if (b.dataset.ktr === 'print') rekPrint(); else rekXlsx(); return; }
    if (m && m.open && !(e.target.closest && e.target.closest('#ktRk'))) m.open = false;
    const pm = document.getElementById('ktPenM'); if (pm && pm.open && !(e.target.closest && e.target.closest('#ktPenM'))) pm.open = false;
  });

  // ---------- klik ----------
  document.addEventListener('click', (e) => {
    const t = e.target;
    const af = t.closest('[data-afl]'); if (af) { e.preventDefault(); e.stopPropagation(); ui.afl = af.dataset.afl; try { sessionStorage.setItem('kt-afl', ui.afl); } catch (er) {} render(); return; }
    const js = t.closest('[data-jsf]'); if (js && MULTI) { e.preventDefault(); e.stopPropagation(); ui.jsf = js.dataset.jsf; try { sessionStorage.setItem('kt-jsf', ui.jsf); } catch (er) {} render(); return; }
    const gk = t.closest('[data-kgo]'); if (gk) { ui.ksel = gk.dataset.kgo; go('kontrak'); return; }
    if (ui.page !== 'kontrak' && !t.closest('#modal')) return;
    const tv = t.closest('[data-ktv]'); if (tv) { ui.ktv = tv.dataset.ktv; try { sessionStorage.setItem('kt-ktv', ui.ktv); } catch (er) {} render(); return; }
    if (t.closest('#ktNmX')) { nilaiExcel(); return; }
    const s = t.closest('[data-ksel]'); if (s) { ui.ksel = s.dataset.ksel; render(); return; }
    const y = t.closest('[data-kyr]'); if (y) { ui.kyr = y.dataset.kyr === 'next' ? 'next' : +y.dataset.kyr; const M = months(); if (!['lewat', 'd30', 'tanpa'].includes(ui.ksel) && !M.some((o) => o.k === ui.ksel)) ui.ksel = M[0].k; render(); return; }
    const a = t.closest('[data-kact]');
    if (a) {
      e.preventDefault(); e.stopPropagation();
      const [act, sid, i] = a.dataset.kact.split('|');
      if (act === 'riwayat') { const r = findRow(sid, i); if (r) openRiwayat(r); }
      else if (act === 'proses') openProses(sid, i);
      return;
    }
    const f = t.closest('[data-kfile]'); if (f && typeof openFile === 'function') { e.preventDefault(); openFile(f.dataset.kfile, f.dataset.kname); return; }
    if (t.closest('#ktXlsx')) { excel(); }
    const pf = t.closest('[data-penf]'); if (pf) { const m = document.getElementById('ktPenM'); if (m) m.open = false; penOpen(pf.dataset.penf); return; }
  }, true);

  document.addEventListener('change', (e) => { if (e.target && e.target.id === 'ktNm') { ui.knm = e.target.value; render(); } });
  document.head.insertAdjacentHTML('beforeend', `<style id="kt-css">
.kt-tabs{display:inline-flex;gap:4px;padding:4px;margin:0 0 12px;background:var(--card,#fff);border:1px solid var(--line,#ECECED);border-radius:12px}.kt-tabs button{all:unset;cursor:pointer;padding:7px 16px;border-radius:9px;font-weight:700;font-size:13px;color:var(--ink-2,#56565A)}.kt-tabs button.on{background:var(--primary,#DC3737);color:#fff}
.kt-msel{font-size:13px;font-weight:600;display:inline-flex;gap:6px;align-items:center}.kt-msel select{font:inherit;font-weight:700;padding:6px 8px;border:1px solid var(--line,#ddd);border-radius:9px;background:var(--card,#fff)}
  .kt-jsbar{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:0 0 12px}
  .kt-js{border:1px solid var(--line,#e8e8ea);background:#fff;border-radius:999px;padding:5px 12px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
  .kt-js.ah:not(.on){background:#FEF3C7;color:#92400E;border-color:#FCD34D}.kt-js.am:not(.on){background:#DBEAFE;color:#1E40AF;border-color:#93C5FD}
  .kt-js small{font-weight:600;opacity:.75;margin-left:2px}.kt-js.on{background:var(--primary,#dc3737)!important;border-color:var(--primary,#dc3737)!important;color:#fff!important}
  .kt-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0 0 14px}
  .kt-c{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;border:1px solid var(--line,#e8e8ea);background:#fff;border-radius:16px;padding:14px 16px;cursor:pointer;font:inherit;color:inherit}
  .kt-c b{font-size:26px;line-height:1.1}.kt-c span{font-size:12.5px;color:var(--muted,#6b6b70)}
  .kt-c.crit b{color:#dc2626}.kt-c.warn b{color:#d97706}.kt-c.mute b{color:#71717a}
  .kt-c.on{border-color:var(--primary,#dc3737);box-shadow:0 0 0 3px rgba(220,55,55,.12)}
  .kt-yr{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
  .kt-y{border:1px solid var(--line,#e8e8ea);background:#fff;border-radius:999px;padding:5px 12px;font:inherit;font-size:12.5px;cursor:pointer}.kt-y.on{background:var(--primary,#dc3737);border-color:var(--primary,#dc3737);color:#fff;font-weight:700}
  .kt-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}
  .kt-m{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:2px;border:1px solid var(--line,#e8e8ea);background:#fff;border-radius:14px;padding:12px;cursor:pointer;font:inherit;color:inherit;text-align:left;min-height:104px}
  .kt-m .kt-mn{font-weight:800;font-size:13.5px}.kt-m .kt-mn small{font-weight:600;color:var(--muted,#6b6b70);margin-left:4px}
  .kt-m b{font-size:24px;line-height:1.15;margin-top:2px}.kt-m .kt-ms{font-size:11.5px;color:var(--muted,#6b6b70)}
  .kt-m.zero b{color:#c4c4c8}.kt-m.past{background:#fafafa}.kt-m.past b{color:#9a9aa0}
  .kt-m.now{border-color:#fca5a5;background:#fef2f2}.kt-m.now b{color:#dc2626}.kt-m.soon{border-color:#fcd34d;background:#fffbeb}.kt-m.soon b{color:#d97706}
  .kt-m.on{outline:2px solid var(--primary,#dc3737);outline-offset:1px}
  .kt-tag{margin-top:4px;font-style:normal;font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;background:#fff;border:1px solid currentColor}.kt-m.now .kt-tag{color:#dc2626}.kt-m.soon .kt-tag{color:#b45309}
  .kt-b{display:inline-block;font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px}.kt-b.ok{background:#dcfce7;color:#15803d}.kt-b.wait{background:#fef3c7;color:#b45309}.kt-b.no{background:#f1f5f9;color:#475569}
  .ab.kt-go{color:var(--primary,#dc3737);font-weight:800}
  .kt-rem{display:flex;align-items:center;gap:14px;flex-wrap:wrap;width:100%;text-align:left;border:1px solid #fcd34d;background:#fffbeb;border-radius:14px;padding:12px 16px;margin:0 0 14px;font:inherit;color:#78350f;cursor:pointer}
  .kt-rem u{margin-left:auto;font-weight:700;color:#b45309}
  .kt-now{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;border:1px solid var(--line,#e8e8ea);border-radius:12px;padding:10px 12px;margin-bottom:12px}.kt-now span{display:block}.kt-now b{display:block;margin-top:2px}
  .kt-h{margin:6px 0}.kt-ke{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px;padding-top:10px;border-top:1px solid var(--line,#eee)}.kt-ke input{width:70px;margin-left:6px;padding:5px 8px;border:1px solid var(--line,#ddd);border-radius:8px}
  .kt-np{margin-top:3px}
  .kt-up{margin:4px 0 10px;padding:10px 12px;border:2px dashed #f3c4c4;border-radius:12px;background:#fefafa;display:flex;flex-direction:column;gap:6px}
  .kt-f{border:0;background:none;color:var(--accent,#c43c3c);cursor:pointer;font:inherit;font-size:12.5px;text-decoration:underline;padding:0;text-align:left}
  @media (max-width:900px){.kt-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.kt-sum{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media (max-width:520px){.kt-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.kt-now{grid-template-columns:1fr}}
  </style>`);
  if (typeof WEB !== 'undefined' && WEB.ready) render();
})();
