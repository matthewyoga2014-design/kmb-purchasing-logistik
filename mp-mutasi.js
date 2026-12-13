/* Mutasi jabatan (Promosi / Demosi / Rotasi / Pjs) — hanya Pemilik.
 * - Tombol MUTASI di MP Aktif (di sebelah MP OUT).
 * - Jabatan resmi di MP Aktif berubah; bila mengisi posisi lain di MPP: posisi tujuan terisi, posisi lama jadi Vacant.
 * - Posisi yang diisi dengan jabatan resmi berbeda ditandai "Jabatan resmi · mengisi Jabatan posisi" (p.mutasi).
 * - Riwayat tersimpan di data portal (S.mutasi) dan tampil di tab "Riwayat Mutasi" pada MP Aktif & MP Out.
 */
(function () {
  if (typeof window.pageKaryawan !== 'function' && typeof pageKaryawan !== 'function') return;
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const owner = () => typeof IS_OWNER !== 'undefined' && IS_OWNER === true;
  const NN = (s) => (typeof mpNorm === 'function' ? mpNorm(s) : String(s || '').toLowerCase().replace(/\s+/g, ' ').trim());
  const same = (a, b) => (typeof mpScore === 'function' ? mpScore(NN(a), NN(b)) >= 80 : NN(a) === NN(b));
  const vac = (p) => !p.nama || /^vacant$/i.test(String(p.nama).trim());
  const JENIS = ['Promosi', 'Demosi', 'Rotasi', 'Pjs (mengisi kekosongan)'];
  const jShort = (j) => /^pjs/i.test(j || '') ? 'Pjs' : (j || '');
  const fd = (d) => (typeof fmt === 'function' ? fmt(d) : d || '–');
  const today = () => (typeof TODAY !== 'undefined' ? TODAY : new Date().toISOString().slice(0, 10));
  const pLabel = (p) => `${p.jabatan || '-'} · No. ${p.no}${p.area ? ' · ' + p.area : ''}`;

  // label kecil di kolom Nama MPP & Rekap: "Middle Mekanik · mengisi Senior Mekanik"
  window.mtTag = function (p) {
    const m = p && p.mutasi;
    if (!m || vac(p) || !m.ke || NN(m.ke) === NN(p.jabatan)) return '';
    return `<div class="small mt-tag">${h(m.ke)} · mengisi ${h(p.jabatan)}</div>`;
  };
  window.mtSuffix = function (p) {
    const m = p && p.mutasi;
    if (!m || vac(p) || !m.ke || NN(m.ke) === NN(p.jabatan)) return '';
    return ` (${m.ke} · mengisi ${p.jabatan})`;
  };

  // ---------- form ----------
  async function openMutasi(sid, i) {
    if (!owner()) { toast('Mutasi jabatan hanya bisa dilakukan Pemilik.', true); return; }
    if (sid && typeof WEB_ID !== 'undefined' && sid !== WEB_ID && typeof switchSite === 'function') await switchSite(sid);
    const a = (DATA.aktif || [])[+i];
    if (!a) { toast('Data karyawan tidak ditemukan. Muat ulang halaman.', true); return; }
    const oi = DATA.positions.findIndex((p) => !vac(p) && same(p.nama, a.nama));
    const orig = oi >= 0 ? DATA.positions[oi] : null;
    const vacs = DATA.positions.map((p, k) => [p, k]).filter(([p]) => vac(p));
    const opts = [['stay', orig ? `Tetap di posisi sekarang (${pLabel(orig)})` : 'Tidak mengubah posisi MPP']].concat(vacs.map(([p, k]) => [String(k), pLabel(p) + ' (Vacant)']));
    const jabs = typeof JAB_OPTS === 'function' ? JAB_OPTS() : [];
    openForm({
      eyebrow: 'Mutasi jabatan', title: a.nama,
      intro: `Jabatan sekarang <b>${h(a.jabatan || (orig && orig.jabatan) || '–')}</b>${orig ? ` · posisi MPP ${h(pLabel(orig))}` : ''}. Bila mengisi posisi lain, posisi lamanya otomatis jadi Vacant.`,
      values: { jenis: 'Promosi', tgl: today(), ke: a.jabatan || (orig && orig.jabatan) || '', slot: 'stay', ket: '' },
      fields: [
        { k: 'jenis', label: 'Jenis mutasi', type: 'select', options: JENIS, req: true },
        { k: 'tgl', label: 'Tanggal efektif', type: 'date', req: true },
        { k: 'ke', label: 'Jabatan baru (resmi)', list: jabs, req: true, hint: 'Untuk Pjs biasanya tetap jabatan lama.' },
        { k: 'slot', label: 'Mengisi posisi di MPP', type: 'select', options: opts, full: true },
        { k: 'mtsk', label: 'SK / memo (opsional)', type: 'upload' },
        { k: 'ket', label: 'Keterangan', type: 'textarea', rows: 2, full: true },
      ],
      submit: 'Simpan Mutasi',
      onSave: (v) => {
        const sk = (FORM && FORM.files && FORM.files.mtsk) || null;
        const tk = v.slot && v.slot !== 'stay' ? +v.slot : null;
        if (tk == null && orig && NN(v.ke) === NN(a.jabatan || orig.jabatan) && !/^pjs/i.test(v.jenis)) { const e = document.getElementById('ferr'); if (e) { e.hidden = false; e.textContent = 'Jabatan baru sama dengan jabatan sekarang. Ubah jabatan atau pilih posisi yang diisi.'; } return false; }
        const nm = a.nama, jl = jShort(v.jenis).toLowerCase();
        return commit((S) => {
          const A = (S.aktif || []).find((x) => same(x.nama, nm));
          const O = S.positions.find((p) => !vac(p) && same(p.nama, nm)) || null;
          const dari = (A && A.jabatan) || (O && O.jabatan) || '';
          let T = tk != null ? S.positions[tk] : null;
          if (T && !vac(T)) T = null;
          if (A) A.jabatan = v.ke;
          const tag = { jenis: jShort(v.jenis), ke: v.ke, at: v.tgl };
          if (T) {
            T.nama = nm; T.status = 'Close'; T.close = v.tgl; T.mutasi = tag;
            if (A && T.area) A.area = T.area;
            if (O && O !== T) {
              O.nama = 'Vacant'; O.status = 'Open'; O.close = null; O.ptk = null; O.ptkFile = null; O.aju = null; O.due = null; if (Array.isArray(O.stages)) O.stages = O.stages.map(() => null); delete O.mutasi;   // lowongan baru: PTK baru diisi Pemilik
              (O.cands || []).forEach((c) => { if (c && c.status === 'Diterima' && same(c.name, nm)) { c.status = 'Mundur'; c.note = `${jShort(v.jenis)} ke ${T.jabatan} No. ${T.no}` + (c.note ? ' · ' + c.note : ''); } });
              O.ket = `Ditinggal ${jl}: ${nm}`;
            }
          } else if (O) {
            if (NN(v.ke) !== NN(O.jabatan)) O.mutasi = tag; else delete O.mutasi;
          }
          const P = T || O;
          S.mutasi = (Array.isArray(S.mutasi) ? S.mutasi : []).concat([{
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: v.tgl, nama: nm, jenis: jShort(v.jenis), dari, ke: v.ke,
            asal: O ? pLabel(O.nama === 'Vacant' && T ? { ...O } : O) : '', posisi: P ? pLabel(P) : '', area: (P && P.area) || (A && A.area) || '',
            sk: sk ? { id: sk.id, name: sk.name, type: sk.type } : null, ket: v.ket || '', by: (WEB.user && WEB.user.email) || 'Pemilik', saved: new Date().toISOString(),
          }]);
        }, `Mutasi ${nm} (${jShort(v.jenis)}) dicatat.`);
      },
    });
  }

  // ---------- tombol MUTASI di MP Aktif ----------
  function addButtons() {
    if (!owner() || ui.page !== 'karyawan' || ui.kt === 'out' || ui.kt === 'mutasi') return;
    document.querySelectorAll('#view [data-mpout],#view [data-mpoutx]').forEach((b) => {
      if (b.nextElementSibling && b.nextElementSibling.classList.contains('mt-btn')) return;
      const ref = b.dataset.mpoutx || (typeof WEB_ID !== 'undefined' ? WEB_ID : '') + '|' + b.dataset.mpout;
      b.insertAdjacentHTML('afterend', `<button type="button" class="ab mt-btn" data-mtx="${h(ref)}" title="Promosi / Demosi / Rotasi / Pjs">MUTASI</button>`);
    });
  }

  // ---------- tab Riwayat Mutasi ----------
  function allMutasi() {
    const sites = (typeof PROJ !== 'undefined' && PROJ.sites) ? PROJ.sites.map((s) => [s, s.id === WEB_ID ? DATA : (typeof SITE_DATA !== 'undefined' && SITE_DATA[s.id]) || null]) : [[{ id: WEB_ID, name: '' }, DATA]];
    const out = [];
    sites.forEach(([s, d]) => {
      if (!d || !Array.isArray(d.mutasi)) return;
      if (PROJ.sites && ui.jsf && ui.jsf !== 'all' && ui.jsf !== s.id) return;
      d.mutasi.forEach((m) => out.push({ ...m, site: s }));
    });
    if (ui.afl && ui.afl !== 'all') return out.filter((m) => !m.area || m.area === ui.afl).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at)) || String(b.saved || '').localeCompare(String(a.saved || '')));
  }
  const JC = { Promosi: 't-pro', Demosi: 't-dem', Pjs: 't-pjs', Rotasi: 't-rot' };
  function mutasiView() {
    const L = allMutasi(), ms = [...new Set(L.map((m) => String(m.at || '').slice(0, 7)).filter(Boolean))].sort().reverse();
    if (ui.mtm && ui.mtm !== 'all' && !ms.includes(ui.mtm)) ui.mtm = 'all';
    const sel = !ui.mtm || ui.mtm === 'all' ? L : L.filter((m) => String(m.at || '').startsWith(ui.mtm));
    const MN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const mL = (k) => MN[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4);
    const multi = !!(typeof PROJ !== 'undefined' && PROJ.sites);
    const skL = (f) => f && f.id ? `<a class="fchip2" href="/_blob/${h(f.id)}" title="${h(f.name || 'SK')}">📄 SK</a>` : '<span class="small">–</span>';
    return `<div class="card"><div class="ch" style="align-items:center"><div><h2>Riwayat Mutasi Jabatan <span class="small">· ${sel.length} catatan</span></h2><p>Promosi, demosi, rotasi dan Pjs. ${owner() ? 'Tambah mutasi lewat tombol <b>MUTASI</b> di tab MP Aktif.' : 'Mutasi hanya bisa dilakukan Pemilik.'}</p></div>
      <div class="acts"><label class="kt-msel">Bulan: <select id="mtM"><option value="all">Semua</option>${ms.map((k) => `<option value="${k}"${ui.mtm === k ? ' selected' : ''}>${mL(k)}</option>`).join('')}</select></label>${(typeof DL !== 'undefined' && DL) || owner() ? '<button type="button" class="btn btn-g" id="mtX">Download Excel</button>' : ''}</div></div>
      ${sel.length ? `<div class="tw"><table class="t"><thead><tr><th>Tanggal</th><th>Nama</th><th>Jenis</th><th>Dari</th><th></th><th>Ke (jabatan resmi)</th><th>Posisi diisi</th>${multi ? '<th>Jobsite</th>' : ''}<th>SK</th><th>Keterangan</th></tr></thead><tbody>
      ${sel.map((m) => `<tr><td class="nw">${fd(m.at)}</td><td class="b">${h(m.nama)}</td><td><span class="mt-j ${JC[m.jenis] || ''}">${h(m.jenis)}</span></td><td>${h(m.dari || '–')}</td><td class="small">→</td><td>${h(m.ke)}</td><td>${h(m.posisi || '–')}${m.asal && m.asal !== m.posisi ? `<div class="small">dari ${h(m.asal)}</div>` : ''}</td>${multi ? `<td>${h(m.site.name || '')}</td>` : ''}<td>${skL(m.sk)}</td><td class="small">${h(m.ket || '')}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">Belum ada mutasi jabatan' + (ui.mtm && ui.mtm !== 'all' ? ' di bulan ini' : '') + '.</div>'}</div>`;
  }
  async function mutasiExcel() {
    if (typeof loadXLSX === 'function') { try { await loadXLSX(); } catch (e) {} }
    if (typeof XLSX === 'undefined') { toast('Pembuat Excel belum termuat. Periksa koneksi lalu coba lagi.', true); return; }
    const multi = !!PROJ.sites, L = allMutasi();
    const head = ['Tanggal', 'Nama', 'Jenis', 'Dari', 'Ke (jabatan resmi)', 'Posisi diisi', 'Posisi asal'].concat(multi ? ['Jobsite'] : [], ['SK', 'Keterangan']);
    const aoa = [head].concat(L.map((m) => [m.at, m.nama, m.jenis, m.dari, m.ke, m.posisi, m.asal].concat(multi ? [m.site.name] : [], [m.sk ? m.sk.name : '', m.ket || ''])));
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = head.map((c) => ({ wch: /Nama|Posisi|Keterangan/.test(c) ? 30 : 16 }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Riwayat Mutasi');
    XLSX.writeFile(wb, `Riwayat_Mutasi_${(PROJ.short || PROJ.name || 'Manpower').replace(/[^\w-]+/g, '_')}_${today()}.xlsx`);
  }
  const _pk = pageKaryawan;
  pageKaryawan = function () {
    if (ui.kt !== 'mutasi') return _pk.apply(this, arguments);
    const save = ui.kt; ui.kt = 'aktif';
    let base = '';
    try { base = _pk.apply(this, arguments); } finally { ui.kt = save; }
    // pakai kepala halaman & tombol tab dari halaman MP Aktif, isi diganti Riwayat Mutasi
    const div = document.createElement('div'); div.innerHTML = base;
    const seg = div.querySelector('.seg[aria-label="Pilih data"]');
    const hd = div.querySelector('.head, .ph'); const head = hd ? hd.outerHTML : '';
    const bar = div.querySelector('.kt-jsbar') ? [...div.querySelectorAll('.kt-jsbar')].map((x) => x.outerHTML).join('') : '';
    return head + `<div class="card" style="padding:12px 16px;margin-bottom:14px">${seg ? seg.outerHTML : ''}</div>` + bar + mutasiView();
  };
  function addTab() {
    if (ui.page !== 'karyawan') return;
    document.querySelectorAll('#view .seg[aria-label="Pilih data"]').forEach((seg) => {
      let b = seg.querySelector('[data-kt="mutasi"]');
      const n = allMutasi().length;
      if (!b) { seg.insertAdjacentHTML('beforeend', `<button type="button" data-kt="mutasi" aria-pressed="false">Riwayat Mutasi (${n})</button>`); b = seg.querySelector('[data-kt="mutasi"]'); }
      seg.querySelectorAll('[data-kt]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.kt === (ui.kt || 'aktif'))));
    });
  }
  const _render = render;
  render = function () {
    const r = _render.apply(this, arguments);
    try { addTab(); addButtons(); } catch (e) { console.warn('mutasi', e); }
    return r;
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-mtx]');
    if (b) { e.preventDefault(); e.stopPropagation(); const [sid, i] = b.dataset.mtx.split('|'); openMutasi(sid, i); return; }
    if (e.target.closest && e.target.closest('#mtX')) { mutasiExcel(); }
  }, true);
  // tombol Mutasi juga di form Edit karyawan MP Aktif (Pemilik)
  document.addEventListener('click', (e) => {
    const ed = e.target.closest && e.target.closest('[data-emp^="aktif:"],[data-empx*="|aktif|"]');
    if (!ed || !owner()) return;
    const ref = ed.dataset.empx ? ed.dataset.empx.replace('|aktif|', '|') : (typeof WEB_ID !== 'undefined' ? WEB_ID : '') + '|' + ed.dataset.emp.split(':')[1];
    setTimeout(() => {
      const frm = document.getElementById('frm'); if (!frm || frm.querySelector('.mt-inform')) return;
      frm.insertAdjacentHTML('afterbegin', `<div class="mt-inform"><span>Promosi, demosi, rotasi atau Pjs? Gunakan Mutasi agar posisi MPP & riwayat ikut tercatat.</span><button type="button" class="btn btn-g btn-sm" data-mtx="${h(ref)}">⇅ Mutasi jabatan</button></div>`);
    }, 0);
 }, true);
  document.addEventListener('change', (e) => { if (e.target && e.target.id === 'mtM') { ui.mtm = e.target.value; render(); } });
  document.head.insertAdjacentHTML('beforeend', `<style id="mt-css">
.mt-inform{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:#EEF2FF;border:1px solid #C7D2FE;color:#3730A3;border-radius:12px;padding:9px 12px;margin:0 0 12px;font-size:12.5px}.ab.mt-btn{background:#EEF2FF;border-color:#C7D2FE;color:#4338CA}.mt-tag{color:#4338CA;font-weight:600;margin-top:2px}
.mt-j{display:inline-block;border-radius:99px;padding:2px 9px;font-size:11.5px;font-weight:700;background:#F1F5F9;color:#475569}.mt-j.t-pro{background:#DCFCE7;color:#15803D}.mt-j.t-dem{background:#FEE2E2;color:#B91C1C}.mt-j.t-pjs{background:#E0E7FF;color:#4338CA}.mt-j.t-rot{background:#FEF3C7;color:#92400E}
.kt-msel{font-size:13px;font-weight:600;display:inline-flex;gap:6px;align-items:center}.kt-msel select{font:inherit;font-weight:700;padding:6px 8px;border:1px solid var(--line,#ddd);border-radius:9px;background:var(--card,#fff)}
</style>`);
  try { if (typeof ui !== 'undefined' && ui.page === 'karyawan') render(); } catch (e) {}
})();
