/* Replacement karyawan (hanya Pemilik).
 * - Tombol REPLACE di MP Aktif & tombol di form Edit posisi MPP.
 * - Posisi jadi Open, siklus rekrutmen baru (PTK, tanggal, progress, pelamar lama -> p.siklus), p.replace = {nama, alasan, keluar, ket, at}.
 * - Status tetap Open sampai pengganti Diterima -> tawaran pindahkan karyawan lama ke MP Out & nama pengganti masuk posisi.
 * - Batalkan replacement: siklus lama dipulihkan (hanya bila belum ada pelamar baru).
 */
(function () {
  if (typeof commit !== 'function' || typeof openForm !== 'function') return;
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const owner = () => typeof IS_OWNER !== 'undefined' && IS_OWNER === true;
  const NN = (s) => (typeof mpNorm === 'function' ? mpNorm(s) : String(s || '').toLowerCase().replace(/\s+/g, ' ').trim());
  const same = (a, b) => (typeof mpScore === 'function' ? mpScore(NN(a), NN(b)) >= 80 : NN(a) === NN(b));
  const vac = (p) => !p.nama || /^vacant$/i.test(String(p.nama).trim());
  const today = () => (typeof TODAY !== 'undefined' ? TODAY : new Date().toISOString().slice(0, 10));
  const fd = (d) => (typeof fmt === 'function' ? fmt(d) : d || '–');
  const ALASAN = ['Resign', 'Habis kontrak (tidak diperpanjang)', 'Kinerja', 'Mutasi / pindah', 'Lainnya'];
  const posOf = (S, nm) => (S.positions || []).findIndex((p) => !vac(p) && same(p.nama, nm));
  const errBox = (msg) => { const e = document.getElementById('ferr'); if (e) { e.hidden = false; e.textContent = msg; } return false; };

  // tanda di kolom Nama MPP
  const _mt = window.mtTag;
  window.mtTag = function (p) {
    const base = typeof _mt === 'function' ? _mt(p) : '';
    const r = p && p.replace;
    if (!r || vac(p)) return base;
    return base + `<div class="small rp-tag">Replaced · ${h(r.alasan || '')}${r.keluar ? ' · keluar ' + h(fd(r.keluar)) : ''}</div>`;
  };

  // ---------- form Replace ----------
  async function openReplace(sid, pi) {
    if (!owner()) { toast('Replacement hanya bisa dilakukan Pemilik.', true); return; }
    if (sid && typeof WEB_ID !== 'undefined' && sid !== WEB_ID && typeof switchSite === 'function') await switchSite(sid);
    const p = DATA.positions[+pi];
    if (!p || vac(p)) { toast('Posisi tidak ditemukan / masih Vacant. Muat ulang halaman.', true); return; }
    if (p.replace) { toast(`${p.nama} sudah dalam proses replacement.`, true); return; }
    const nm = p.nama;
    openForm({
      eyebrow: 'Replacement karyawan', title: `Ganti ${nm}`,
      intro: `Posisi <b>${h(p.jabatan)} · No. ${h(p.no)}</b> akan dibuka (status <b>Open</b>) dan rekrutmen dimulai dari awal. ${h(nm)} tetap terhitung Actual sampai penggantinya Diterima. PTK, tanggal & pelamar lama disimpan di riwayat.`,
      values: { alasan: 'Resign', keluar: '', aju: today(), due: '', ptk: '', ket: '' },
      fields: [
        { k: 'alasan', label: 'Alasan diganti', type: 'select', options: ALASAN, req: true },
        { k: 'keluar', label: 'Rencana tanggal keluar', type: 'date' },
        { k: 'ptk', label: 'No. PTK baru' },
        { k: 'rpf', label: 'File PTK (PDF / foto)', type: 'upload' },
        { k: 'aju', label: 'Tanggal Pengajuan PTK', type: 'date' },
        { k: 'due', label: 'Due Date', type: 'date' },
        { k: 'ket', label: 'Catatan', type: 'textarea', rows: 2, full: true },
      ],
      submit: 'Mulai Replacement',
      onSave: (v) => {
        const f = (FORM && FORM.files && FORM.files.rpf) || null;
        return commit((S) => {
          const i = posOf(S, nm); if (i < 0) return;
          const P = S.positions[i];
          const old = { at: today(), nama: P.nama, status: P.status || null, ptk: P.ptk || null, ptkFile: P.ptkFile || null, pic: P.pic || null, aju: P.aju || null, due: P.due || null, close: P.close || null, stages: Array.isArray(P.stages) ? P.stages.slice() : null, cands: Array.isArray(P.cands) ? P.cands : [], ket: P.ket || null };
          P.siklus = (Array.isArray(P.siklus) ? P.siklus : []).concat([old]);
          Object.assign(P, { status: 'Open', ptk: v.ptk || null, ptkFile: f, aju: v.aju || null, due: v.due || null, close: null, ket: null, cands: [], stages: Array.isArray(P.stages) ? P.stages.map(() => null) : [null, null, null, null, null, null, null] });
          P.replace = { nama: nm, alasan: v.alasan, keluar: v.keluar || null, ket: v.ket || '', at: today() };
        }, `Replacement ${nm} dimulai. Posisi sekarang Open.`);
      },
    });
  }
  function cancelReplace(pi) {
    const p = DATA.positions[+pi]; if (!p || !p.replace) return;
    if ((p.cands || []).length) { toast('Sudah ada pelamar untuk pengganti. Hapus / pindahkan pelamar itu dulu sebelum membatalkan replacement.', true); return; }
    const nm = p.nama;
    openForm({ eyebrow: 'Batalkan replacement', title: `Batalkan replacement ${nm}?`, intro: 'Posisi kembali seperti sebelum replacement (status, PTK, tanggal & pelamar lama dipulihkan).', values: {}, fields: [], submit: 'Ya, batalkan',
      onSave: () => commit((S) => {
        const i = posOf(S, nm); if (i < 0) return; const P = S.positions[i];
        const last = Array.isArray(P.siklus) && P.siklus.length ? P.siklus[P.siklus.length - 1] : null;
        if (last) { Object.assign(P, { status: last.status, ptk: last.ptk, ptkFile: last.ptkFile, pic: last.pic, aju: last.aju, due: last.due, close: last.close, stages: last.stages || P.stages, cands: last.cands || [], ket: last.ket }); P.siklus = P.siklus.slice(0, -1); }
        else P.status = 'Close';
        delete P.replace;
      }, `Replacement ${nm} dibatalkan.`) });
  }

  // ---------- pengganti Diterima -> tawarkan MP Out ----------
  const asked = new Set();
  function checkDone() {
    if (!owner() || document.querySelector('#modal:not([hidden]) #frm, dialog[open] #frm')) return;
    (DATA.positions || []).some((p, i) => {
      if (!p.replace || vac(p)) return false;
      const c = (p.cands || []).find((x) => x && x.status === 'Diterima' && !same(x.name, p.replace.nama));
      if (!c) return false;
      const key = (typeof WEB_ID !== 'undefined' ? WEB_ID : '') + '|' + p.replace.nama + '|' + c.name;
      try { if (asked.has(key) || sessionStorage.getItem('rp-ask:' + key)) return false; } catch (e) {}
      asked.add(key); try { sessionStorage.setItem('rp-ask:' + key, '1'); } catch (e) {}
      setTimeout(() => offerOut(i, c.name), 400);
      return true;
    });
  }
  function offerOut(pi, baru) {
    const p = DATA.positions[pi]; if (!p || !p.replace) return;
    const r = p.replace, lama = r.nama;
    openForm({
      eyebrow: 'Pengganti sudah Diterima', title: `${baru} menggantikan ${lama}`,
      intro: `Pindahkan <b>${h(lama)}</b> ke MP Out sekarang dan masukkan <b>${h(baru)}</b> ke posisi ${h(p.jabatan)} No. ${h(p.no)}? Pilih <b>Batal</b> bila ${h(lama)} masih bekerja; tombol ini bisa dibuka lagi dari Edit posisi.`,
      values: { keluar: r.keluar || today(), alasan: r.alasan || 'Resign' },
      fields: [{ k: 'keluar', label: 'Tanggal keluar', type: 'date', req: true }, { k: 'alasan', label: 'Alasan keluar' }],
      submit: 'Ya, pindahkan ke MP Out',
      onSave: (v) => commit((S) => {
        const i = posOf(S, lama); if (i < 0) return; const P = S.positions[i];
        const ai = (S.aktif || []).findIndex((a) => same(a.nama, lama));
        if (ai >= 0) { const [rec] = S.aktif.splice(ai, 1); rec.keluar = v.keluar; rec.alasan = v.alasan; S.keluar = (S.keluar || []).concat([rec]); }
        P.nama = baru; P.status = 'Close'; P.close = today();
        P.siklus = (P.siklus || []).map((x, k, arr) => (k === arr.length - 1 ? { ...x, diganti: baru, selesai: today() } : x));
        delete P.replace;
      }, `${lama} dipindahkan ke MP Out, ${baru} mengisi posisi.`),
    });
  }

  // ---------- tombol ----------
  function addButtons() {
    if (!owner() || ui.page !== 'karyawan' || ui.kt === 'out' || ui.kt === 'mutasi') return;
    document.querySelectorAll('#view [data-mpout],#view [data-mpoutx]').forEach((b) => {
      const row = b.parentElement; if (!row || row.querySelector('.rp-btn')) return;
      const ref = b.dataset.mpoutx || (typeof WEB_ID !== 'undefined' ? WEB_ID : '') + '|' + b.dataset.mpout;
      const anchor = row.querySelector('.mt-btn') || b;
      anchor.insertAdjacentHTML('afterend', `<button type="button" class="ab rp-btn" data-rpa="${h(ref)}" title="Buka posisi untuk pengganti karyawan ini">REPLACE</button>`);
    });
  }
  const _render = render;
  render = function () {
    const r = _render.apply(this, arguments);
    try { addButtons(); checkDone(); } catch (e) { console.warn('replace', e); }
    return r;
  };
  // dari baris MP Aktif: cari posisi MPP karyawan itu
  async function fromAktif(ref) {
    const [sid, i] = ref.split('|');
    if (sid && typeof WEB_ID !== 'undefined' && sid !== WEB_ID && typeof switchSite === 'function') await switchSite(sid);
    const a = (DATA.aktif || [])[+i]; if (!a) return;
    const pi = posOf(DATA, a.nama);
    if (pi < 0) { toast(`${a.nama} belum terhubung ke posisi di MPP.`, true); return; }
    const p = DATA.positions[pi];
    if (p.replace) { const c = (p.cands || []).find((x) => x && x.status === 'Diterima' && !same(x.name, p.replace.nama)); if (c) offerOut(pi, c.name); else cancelReplace(pi); return; }
    openReplace('', pi);
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-rpa],[data-rpp],[data-rpc],[data-rpo]');
    if (t) {
      e.preventDefault(); e.stopPropagation();
      if (t.dataset.rpa) fromAktif(t.dataset.rpa);
      else if (t.dataset.rpp) openReplace('', t.dataset.rpp);
      else if (t.dataset.rpc) cancelReplace(t.dataset.rpc);
      else if (t.dataset.rpo) { const p = DATA.positions[+t.dataset.rpo]; const c = p && (p.cands || []).find((x) => x && x.status === 'Diterima' && !same(x.name, p.replace.nama)); if (c) offerOut(+t.dataset.rpo, c.name); }
      return;
    }
    // banner di form Edit posisi MPP (Pemilik)
    const ed = e.target.closest && e.target.closest('[data-epos]');
    if (!ed || !owner()) return;
    const pi = +ed.dataset.epos;
    setTimeout(() => {
      const frm = document.getElementById('frm'), p = DATA.positions[pi];
      if (!frm || !p || vac(p) || frm.querySelector('.rp-inform')) return;
      const c = p.replace && (p.cands || []).find((x) => x && x.status === 'Diterima' && !same(x.name, p.replace.nama));
      const html = p.replace
        ? `<div class="rp-inform"><span><b>Replacement berjalan</b> · ${h(p.replace.alasan || '')}${p.replace.keluar ? ' · keluar ' + h(fd(p.replace.keluar)) : ''}. Status tetap Open sampai pengganti Diterima.</span><span>${c ? `<button type="button" class="btn btn-p btn-sm" data-rpo="${pi}">Selesaikan: ${h(c.name)} masuk</button> ` : ''}<button type="button" class="btn btn-g btn-sm" data-rpc="${pi}">Batalkan replacement</button></span></div>`
        : `<div class="rp-inform"><span>Karyawan ini mau diganti (resign, habis kontrak, dll)? Mulai replacement agar rekrutmen dimulai dari awal.</span><button type="button" class="btn btn-g btn-sm" data-rpp="${pi}">↻ Replace ${h(p.nama)}</button></div>`;
      frm.insertAdjacentHTML('afterbegin', html);
    }, 0);
  }, true);

  document.head.insertAdjacentHTML('beforeend', `<style id="rp-css">
.ab.rp-btn{background:#FEF2F2;border-color:#FECACA;color:#B91C1C}.rp-tag{color:#C00000;font-weight:700;margin-top:2px}
.rp-inform{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:#FEF2F2;border:1px solid #FECACA;color:#7F1D1D;border-radius:12px;padding:9px 12px;margin:0 0 12px;font-size:12.5px}
</style>`);
})();
