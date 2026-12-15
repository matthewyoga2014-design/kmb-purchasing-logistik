/* Jadwal keluar otomatis (resign per tanggal X, habis kontrak, dll).
 * - Tombol MP OUT (MP Aktif / MPP): bila Tanggal Keluar diisi tanggal KE DEPAN, karyawan tidak langsung dipindah,
 *   tetapi dijadwalkan (aktif.rencanaOut = {tgl, alasan}). Tanda "⏳ Keluar dd/mm/yyyy · alasan" muncul di MP Aktif & MPP.
 * - Kontrak "Tidak diperpanjang" -> otomatis dijadwalkan keluar pada Akhir Kontrak (alasan Habis Kontrak).
 * - Replacement dengan "Rencana tanggal keluar" -> karyawan lama ikut keluar pada tanggal itu (posisi tetap Open untuk pengganti).
 * - Saat tanggalnya tiba, begitu portal dibuka oleh Pemilik / Editor, karyawan otomatis pindah ke MP Out dan posisinya di MPP jadi Vacant.
 */
(function () {
  if (typeof commit !== 'function' || typeof render !== 'function' || typeof DATA === 'undefined') return;
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NN = (s) => (typeof mpNorm === 'function' ? mpNorm(s) : String(s || '').toLowerCase().replace(/\s+/g, ' ').trim());
  const same = (a, b) => (typeof mpScore === 'function' ? mpScore(NN(a), NN(b)) >= 80 : NX(a) === NX(b));
  const NX = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // cari orang yang sama: nama persis dulu, baru kemiripan nama
  const findIdx = (L, nama, ok) => { ok = ok || (() => true); let i = (L || []).findIndex((x) => x && ok(x) && NX(x.nama) === NX(nama)); if (i < 0) i = (L || []).findIndex((x) => x && ok(x) && same(x.nama, nama)); return i; };
  const vac = (p) => !p || !p.nama || /^vacant$/i.test(String(p.nama).trim());
  const today = () => (typeof TODAY !== 'undefined' ? TODAY : new Date().toISOString().slice(0, 10));
  const fd = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '–');
  const canEdit = () => typeof CAN_EDIT !== 'undefined' && CAN_EDIT === true;
  const who = () => (window.KMBWho ? KMBWho() : (typeof WEB !== 'undefined' && WEB.user && WEB.user.email) || 'Editor');
  const isoOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  const RESET = () => ({ nama: 'Vacant', ket: null, pic: null, ptk: null, aju: null, stages: [null, null, null, null, null, null, null], due: null, status: null, close: null, hist: [] });

  // ---------- jadwal untuk seorang karyawan ----------
  function planOf(nama, S) {
    S = S || DATA;
    const a = (S.aktif || []).find((x) => x && x.rencanaOut && NX(x.nama) === NX(nama));
    if (a) return { tgl: a.rencanaOut.tgl, alasan: a.rencanaOut.alasan || '', src: 'jadwal' };
    const p = (S.positions || []).find((x) => !vac(x) && x.replace && x.replace.keluar && NX(x.nama) === NX(nama));
    if (p) return { tgl: p.replace.keluar, alasan: p.replace.alasan || 'Resign', src: 'replace' };
    return null;
  }
  function schedule(nama, tgl, alasan, msg) {
    return commit((S) => {
      const a = (S.aktif || [])[findIdx(S.aktif, nama)];
      if (a) a.rencanaOut = { tgl, alasan: alasan || null, at: today(), by: who() };
    }, msg || `${nama} dijadwalkan keluar ${fd(tgl)}. Otomatis pindah ke MP Out pada tanggal itu.`);
  }
  function unschedule(nama) {
    return commit((S) => { (S.aktif || []).forEach((x) => { if (x.rencanaOut && NX(x.nama) === NX(nama)) delete x.rencanaOut; }); }, `Jadwal keluar ${nama} dibatalkan.`);
  }
  window.mpJadwalOut = schedule;

  // ---------- tanda ----------
  const badge = (pl) => pl ? `<div class="small jo-tag" title="Otomatis pindah ke MP Out pada tanggal ini">⏳ Keluar ${h(fd(pl.tgl))}${pl.alasan ? ' · ' + h(pl.alasan) : ''}</div>` : '';
  const _mt = window.mtTag;
  window.mtTag = function (p) {
    const base = typeof _mt === 'function' ? _mt(p) : '';
    if (vac(p) || p.replace) return base;   // replacement sudah punya tanda sendiri
    const a = (DATA.aktif || []).find((x) => x && x.rencanaOut && NX(x.nama) === NX(p.nama));
    return base + (a ? badge({ tgl: a.rencanaOut.tgl, alasan: a.rencanaOut.alasan }) : '');
  };
  if (typeof MP_COLS !== 'undefined') {
    const c = MP_COLS.find((x) => x[0] === 'nama');
    if (c && !c.__jo) {
      const f = c[2];
      c[2] = function (p) {
        const base = f.apply(this, arguments);
        if (!p || (DATA.keluar || []).includes(p) || (typeof ui !== 'undefined' && ui.kt === 'out')) return base;
        const pl = p.rencanaOut ? { tgl: p.rencanaOut.tgl, alasan: p.rencanaOut.alasan } : planOf(p.nama);
        if (!pl) return base;
        return base + (canEdit() && p.rencanaOut ? `<button type="button" class="jo-tag jo-btn" data-jo="${h(p.nama)}" title="Ubah / batalkan jadwal keluar">⏳ Keluar ${h(fd(pl.tgl))}${pl.alasan ? ' · ' + h(pl.alasan) : ''}</button>` : badge(pl));
      };
      c.__jo = true;
    }
  }
  const st = document.createElement('style');
  st.textContent = '.jo-tag{display:inline-block;margin-top:3px;background:#FFF4E5;color:#B45309;border:1px solid #FCD9A8;border-radius:99px;padding:1px 8px;font-size:11.5px;font-weight:600;white-space:nowrap}button.jo-btn{cursor:pointer;font-family:inherit}button.jo-btn:hover{background:#FDE7C7}td .jo-tag{display:table;}';
  document.head.appendChild(st);

  function editPlan(nama) {
    const a = (DATA.aktif || []).find((x) => x.rencanaOut && NX(x.nama) === NX(nama)); if (!a) return;
    openForm({
      eyebrow: 'Jadwal keluar', title: a.nama,
      intro: `Otomatis pindah ke MP Out pada tanggal di bawah, dan posisinya di MPP menjadi Vacant.`,
      values: { tgl: a.rencanaOut.tgl, alasan: a.rencanaOut.alasan || '' },
      fields: [{ k: 'tgl', label: 'Tanggal keluar', type: 'date', req: true }, { k: 'alasan', label: 'Alasan keluar', list: typeof MPOUT_ALASAN !== 'undefined' ? MPOUT_ALASAN : [] }],
      danger: { label: 'Batalkan jadwal' },
      submit: 'Simpan',
      onSave: (v) => schedule(a.nama, v.tgl, v.alasan, `Jadwal keluar ${a.nama} diperbarui: ${fd(v.tgl)}.`),
    });
    FORM.dangerFn = () => unschedule(a.nama);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-jo]'); if (!b || !canEdit()) return;
    e.preventDefault(); e.stopPropagation(); editPlan(b.dataset.jo);
  }, true);

  // ---------- tombol MP OUT: tanggal ke depan = dijadwalkan ----------
  const hint = () => {
    const f = document.querySelector('#frm [name="keluar"], #f_keluar'); if (!f) return;
    const wrap = f.closest('.fld') || f.parentElement; if (!wrap || wrap.querySelector('.jo-hint')) return;
    wrap.insertAdjacentHTML('beforeend', '<small class="jo-hint" style="display:block;color:#B45309;margin-top:3px">Isi tanggal ke depan (mis. resign per tgl 17) = dijadwalkan, otomatis pindah ke MP Out pada tanggal itu.</small>');
    const btn = document.querySelector('#frm button[type="submit"]'), lbl = btn ? btn.textContent : '';
    const upd = () => { if (btn) btn.textContent = isoOk(f.value) && f.value > today() ? 'Jadwalkan keluar' : lbl; };
    f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
  };
  function wrapForm(name, nameOf) {
    const orig = window[name]; if (typeof orig !== 'function') return;
    window[name] = function (idx) {
      const r = orig.apply(this, arguments);
      const nama = nameOf(idx);
      if (!nama || typeof FORM === 'undefined' || !FORM || !FORM.onSave) return r;
      const pl = planOf(nama);
      if (pl && pl.src === 'jadwal') {
        const f = document.querySelector('#frm [name="keluar"], #f_keluar'); if (f) f.value = pl.tgl;
        const g = document.querySelector('#frm [name="alasan"], #f_alasan'); if (g && pl.alasan) g.value = pl.alasan;
      }
      const save = FORM.onSave;
      FORM.onSave = (v) => (isoOk(v.keluar) && v.keluar > today() ? schedule(nama, v.keluar, v.alasan) : save(v));
      hint();
      return r;
    };
  }
  wrapForm('mpOutForm', (i) => (DATA.aktif[i] || {}).nama);
  wrapForm('mppOutForm', (i) => (DATA.positions[i] || {}).nama);

  // ---------- jalankan otomatis saat tanggal tiba ----------
  let busy = false;
  const done = new Set();
  function dueList(S) {
    const t = today(), L = [];
    (S.aktif || []).forEach((a) => { if (a && a.rencanaOut && isoOk(a.rencanaOut.tgl) && a.rencanaOut.tgl <= t) L.push({ nama: a.nama, tgl: a.rencanaOut.tgl, alasan: a.rencanaOut.alasan || null }); });
    (S.positions || []).forEach((p) => {
      if (vac(p) || !p.replace || !isoOk(p.replace.keluar) || p.replace.keluar > t) return;
      if (!same(p.replace.nama || p.nama, p.nama) || L.some((x) => NX(x.nama) === NX(p.nama))) return;
      L.push({ nama: p.nama, tgl: p.replace.keluar, alasan: p.replace.alasan || 'Resign' });
    });
    return L;
  }
  function runDue() {
    if (busy || !canEdit() || !DATA || !Array.isArray(DATA.aktif)) return;
    if (document.querySelector('#modal:not([hidden]) #frm')) return;
    const L = dueList(DATA); if (!L.length) return;
    const key = (typeof WEB_ID !== 'undefined' ? WEB_ID : '') + '|' + today() + '|' + L.map((x) => x.nama).join(',');
    if (done.has(key)) return; done.add(key);
    busy = true;
    const names = L.map((x) => x.nama);
    Promise.resolve(commit((S) => {
      dueList(S).forEach((d) => {
        const ai = findIdx(S.aktif, d.nama);
        const pi = findIdx(S.positions, d.nama, (p) => !vac(p));
        const P = pi >= 0 ? S.positions[pi] : null;
        const rec = ai >= 0 ? S.aktif.splice(ai, 1)[0] : { nama: d.nama, jabatan: P ? P.jabatan : null, dept: P ? P.section || null : null };
        delete rec.rencanaOut; rec.keluar = d.tgl; rec.alasan = d.alasan; rec.keluarOtomatis = true;
        (S.keluar = S.keluar || []).push(rec);
        if (P) {
          if (P.replace) { P.nama = 'Vacant'; P.siklus = P.siklus || []; delete P.replace; }   // rekrutmen pengganti tetap berjalan
          else Object.assign(P, RESET());
        }
      });
    }, `${names.length > 3 ? names.slice(0, 3).join(', ') + ` dan ${names.length - 3} lainnya` : names.join(', ')} otomatis dipindah ke MP Out (jadwal keluar sudah tiba).`)).then((ok) => {
      if (ok !== false && window.KTALog) KTALog.log('MP Out otomatis (jadwal keluar)', L.map((x) => `${x.nama} · ${fd(x.tgl)}${x.alasan ? ' · ' + x.alasan : ''}`));
    }).finally(() => { busy = false; });
  }
  const _render = render;
  render = function () { const r = _render.apply(this, arguments); setTimeout(runDue, 700); return r; };
})();
