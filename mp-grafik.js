/* Dashboard › Grafik Pemenuhan: Plan vs Actual (harian / bulanan / tahunan), masuk vs keluar, hasil pelamar,
 * tahap gugur + alasan, dan posisi yang belum terpenuhi beserta alasannya.
 * Sumber: foto data harian (kta_state_snapshots, RPC mp_fill_series → hanya angka), data MPP & MP Aktif/Out saat ini.
 * Hanya data asli: periode tanpa foto data tidak ditampilkan (tidak ada perkiraan).
 * Pakai: <script src="../mp-grafik.js"></script> SETELAH manpower-dash.js & mp-kontrak.js. */
(function () {
  'use strict';
  if (typeof DATA === 'undefined' || typeof render !== 'function') return;
  const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const E = (s) => (typeof esc === 'function' ? esc(String(s == null ? '' : s)) : String(s == null ? '' : s));
  const TD = () => (typeof TODAY !== 'undefined' ? TODAY : new Date().toISOString().slice(0, 10));
  const isoD = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
  const dd = (a, b) => Math.round((Date.parse(a.slice(0, 10) + 'T00:00:00Z') - Date.parse(b.slice(0, 10) + 'T00:00:00Z')) / 864e5);
  const vac = (p) => !String(p.nama || '').trim() || /^vacant$/i.test(String(p.nama).trim());
  const holdV = (p) => vac(p) && /^hold$/i.test(String(p.status || '').trim());   // kosong tapi sengaja ditunda: tidak dihitung belum terpenuhi
  const ST = (typeof STAGES !== 'undefined' && STAGES.length) ? STAGES : ['Sourcing Pelamar', 'Psikologi Test', 'Interview User', 'Offering Letter', 'MCU', 'FU MCU', 'On Site', 'Induksi'];
  if (!ui.gmode) ui.gmode = 'harian';
  // rentang tanggal (Dari – Sampai); kosong = semua data
  try { const g = JSON.parse(sessionStorage.getItem('gp-range') || 'null'); if (g) { ui.gfrom = g.f || ''; ui.gto = g.t || ''; ui.gpre = g.p || ''; } } catch (e) {}
  if (ui.gpre == null) ui.gpre = 'all';
  const RF = () => (isoD(ui.gfrom) ? ui.gfrom.slice(0, 10) : '0000-01-01');
  const RT = () => (isoD(ui.gto) && ui.gto < TD() ? ui.gto.slice(0, 10) : TD());
  const inR = (d) => isoD(d) && d.slice(0, 10) >= RF() && d.slice(0, 10) <= RT();
  const allR = () => !isoD(ui.gfrom) && !(isoD(ui.gto) && ui.gto < TD());
  const saveR = () => { try { sessionStorage.setItem('gp-range', JSON.stringify({ f: ui.gfrom || '', t: ui.gto || '', p: ui.gpre || '' })); } catch (e) {} };
  function preset(k) {
    const t = TD(), d = new Date(t + 'T00:00:00Z'), iso = (x) => x.toISOString().slice(0, 10), back = (n) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() - n); return iso(x); };
    ui.gpre = k; ui.gto = '';
    if (k === '7') ui.gfrom = back(6); else if (k === '30') ui.gfrom = back(29); else if (k === 'bln') ui.gfrom = t.slice(0, 8) + '01';
    else if (k === '3bln') { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 1)); ui.gfrom = iso(x); }
    else if (k === 'thn') ui.gfrom = t.slice(0, 5) + '01-01'; else ui.gfrom = '';
    saveR();
  }

  // ---------- data sesuai filter (KMB: jobsite, KTA-TRA: Hauling / Mining) ----------
  const MULTI = !!PROJ.sites;
  const hasArea = () => !MULTI && (DATA.positions || []).some((p) => p.area);
  function states() {
    if (MULTI) return PROJ.sites.map((s) => ({ id: s.id, name: s.name, D: s.id === WEB_ID ? DATA : (typeof SITE_DATA !== 'undefined' ? SITE_DATA[s.id] : null) }))
      .filter((x) => x.D && (!ui.jsf || ui.jsf === 'all' || ui.jsf === x.id));
    return [{ id: WEB_ID, name: '', D: DATA }];
  }
  const areaOk = (a) => !hasArea() || !ui.afl || ui.afl === 'all' || String(a || '') === ui.afl;
  function cur() {
    const S = states(), pos = [], akt = [], out = [];
    S.forEach((s) => {
      (s.D.positions || []).forEach((p) => { if (areaOk(p.area)) pos.push({ p, site: s }); });
      (s.D.aktif || []).forEach((a) => { if (areaOk(a.area)) akt.push({ a, site: s }); });
      (s.D.keluar || []).forEach((a) => { if (areaOk(a.area)) out.push({ a, site: s }); });
    });
    return { S, pos, akt, out };
  }

  // ---------- foto data harian ----------
  const SER = { key: '', rows: null, at: 0, busy: false };
  function stateIds() { return MULTI ? PROJ.sites.map((s) => s.id) : [WEB_ID]; }
  function loadSeries(force) {
    const k = stateIds().join(',');
    if (SER.busy || (!force && SER.key === k && SER.rows && Date.now() - SER.at < 600e3)) return;
    if (typeof WEB === 'undefined' || !WEB.sb) { setTimeout(() => loadSeries(force), 800); return; }
    SER.busy = true;
    WEB.sb.rpc('mp_fill_series', { p_states: stateIds() }).then((r) => {
      SER.busy = false;
      if (r && !r.error && Array.isArray(r.data)) { SER.key = k; SER.rows = r.data; SER.at = Date.now(); if (ui.page === 'dashboard' && ui.dsub === 'grafik') render(); }
    }, () => { SER.busy = false; });
  }
  function daily() {
    const ids = new Set(states().map((s) => s.id)), m = new Map();
    (SER.rows || []).forEach((r) => {
      if (!ids.has(r.state_id) || !areaOk(r.area)) return;
      const o = m.get(r.day) || { d: r.day, plan: 0, act: 0, hold: 0 }; o.plan += r.plan - (r.hold || 0); o.act += r.actual; o.hold += r.hold || 0; m.set(r.day, o);
    });
    const C = cur(), t = TD();
    const hN = C.pos.filter((x) => holdV(x.p)).length;
    m.set(t, { d: t, plan: C.pos.length - hN, act: C.pos.filter((x) => !vac(x.p)).length, hold: hN });   // hari ini = data terkini
    return [...m.values()].filter((d) => inR(d.d)).sort((a, b) => a.d.localeCompare(b.d));
  }
  // nilai di akhir periode = foto data terakhir dalam periode itu
  function periodSeries(mode) {
    const C = cur(), D = daily(), t = TD();
    const people = C.akt.map((x) => ({ m: x.a.masuk, k: null })).concat(C.out.map((x) => ({ m: x.a.masuk, k: x.a.keluar })));
    const firstM = people.map((x) => x.m).filter(isoD).sort()[0] || t;
    const plan0 = C.pos.length - C.pos.filter((x) => holdV(x.p)).length;
    const ends = [];
    if (mode === 'tahunan') {
      for (let y = Math.max(+firstM.slice(0, 4), +t.slice(0, 4) - 4); y <= +t.slice(0, 4); y++) ends.push({ lbl: String(y), end: y === +t.slice(0, 4) ? t : `${y}-12-31`, key: String(y) });
    } else {
      let [y, mo] = t.split('-').map(Number); const L = [];
      for (let i = 0; i < 12; i++) { const e = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); L.unshift({ lbl: `${MN[mo - 1]} ${String(y).slice(2)}`, end: e > t ? t : e, key: `${y}-${String(mo).padStart(2, '0')}` }); mo--; if (!mo) { mo = 12; y--; } }
      const fm = firstM.slice(0, 7); L.filter((o) => o.key >= fm || D.some((d) => d.d.slice(0, 7) === o.key)).forEach((o) => ends.push(o));
      if (!ends.length) ends.push(L[L.length - 1]);
    }
    // hanya periode yang punya foto data asli (tanpa perkiraan)
    return ends.filter((o) => o.end >= RF() && (o.key.length === 4 ? o.key + '-01-01' : o.key + '-01') <= RT()).map((o) => (o.end > RT() ? { ...o, end: RT() } : o)).map((o) => {
      const snap = D.filter((d) => d.d <= o.end && d.d.slice(0, o.key.length) === o.key).pop();
      return snap ? { lbl: o.lbl, plan: snap.plan, act: snap.act, est: false } : null;
    }).filter(Boolean);
  }

  // ---------- pelamar ----------
  const FAIL = { 'Tidak Lolos': 'tl', 'No Response': 'nr', 'Mundur': 'md', 'Menolak OL': 'ol' };
  const FL = { tl: 'Tidak Lolos', nr: 'No Response', md: 'Mundur', ol: 'Menolak OL' }, FC = { tl: '#EF4444', nr: '#94A3B8', md: '#F59E0B', ol: '#8B5CF6' };
  const GROUPS = [['Waiting Screening CV / Screening CV', [0]], ['Psikologi Test', [1]], ['Interview User', [2]], ['Offering Letter', [3]], ['MCU / FU MCU', [4, 5]], ['On Site / Induksi', [6, 7]]];
  const stIdx = (c) => { const s = Math.max(0, Math.min(8, Number(c.stage) || 0)); return Math.max(0, s - 1); };
  const cands = (pos) => pos.flatMap((x) => (x.p.cands || []).filter((c) => c && c.name).map((c) => ({ c, x })));
  function noteKey(s) { return String(s || '').replace(/\s+/g, ' ').trim().replace(/^[-–:\s]+/, '').slice(0, 60); }
  function funnel(list) {
    return GROUPS.map(([lbl, idx]) => {
      const L = list.filter(({ c }) => FAIL[c.status] && idx.includes(stIdx(c)));
      const n = { tl: 0, nr: 0, md: 0, ol: 0 }; L.forEach(({ c }) => n[FAIL[c.status]]++);
      const notes = new Map(); L.forEach(({ c }) => { const k = noteKey(c.note); if (k) notes.set(k.toLowerCase(), [(notes.get(k.toLowerCase()) || [0])[0] + 1, k]); });
      const top = [...notes.values()].sort((a, b) => b[0] - a[0]).slice(0, 2).map(([k, t]) => t + (k > 1 ? ` (${k})` : ''));
      return { lbl, n, tot: L.length, top, L };
    });
  }

  const fmtD = (d) => (isoD(d) ? `${+d.slice(8, 10)} ${MN[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : 'awal');
  // ---------- SVG ----------
  const tx = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.fs || 11}" fill="${o.c || '#8E8E93'}" text-anchor="${o.an || 'middle'}" font-weight="${o.fw || 500}">${E(s)}</text>`;
  function lineChart(pts) {
    if (!pts.length) return '<div class="empty">Belum ada data.</div>';
    const W = 640, H = 260, L = 46, R = 620, T = 16, B = 220;
    const all = pts.flatMap((p) => [p.plan, p.act]); let lo = Math.min(...all), hi = Math.max(...all);
    lo = Math.max(0, Math.floor((lo - 2) / 5) * 5); hi = Math.ceil((hi + 1) / 5) * 5; if (hi === lo) hi = lo + 5;
    const X = (i) => pts.length === 1 ? (L + R) / 2 : L + i * (R - L) / (pts.length - 1), Y = (v) => B - (v - lo) / (hi - lo) * (B - T);
    let g = ''; const step = Math.max(1, Math.round((hi - lo) / 5));
    for (let v = lo; v <= hi; v += step) g += `<line x1="${L}" x2="${R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#F1F1F3"/>${tx(L - 10, Y(v) + 4, v, { an: 'end' })}`;
    let a = `M${X(0)} ${Y(pts[0].plan)}`; pts.forEach((p, i) => { a += ` L${X(i)} ${Y(p.plan)}`; }); for (let i = pts.length - 1; i >= 0; i--) a += ` L${X(i)} ${Y(pts[i].act)}`;
    const pl = (k, c, w, d) => `<polyline points="${pts.map((p, i) => X(i) + ',' + Y(p[k])).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" ${d ? `stroke-dasharray="${d}"` : ''} stroke-linejoin="round"/>`;
    const every = Math.max(1, Math.ceil(pts.length / 10));
    const dots = pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.act)}" r="${i === pts.length - 1 ? 5 : 3}" fill="${p.est ? '#FCA5A5' : i === pts.length - 1 ? '#DC3737' : '#fff'}" stroke="#DC3737" stroke-width="2"><title>${E(p.lbl)} · Actual ${p.act} / Plan ${p.plan} · ${p.plan ? Math.round(p.act / p.plan * 100) : 0}%${p.est ? ' (perkiraan)' : ''}</title></circle>`).join('');
    const lab = pts.map((p, i) => (i % every === 0 || i === pts.length - 1) ? tx(X(i), B + 18, p.lbl) : '').join('');
    const last = pts[pts.length - 1], lx = Math.max(L + 80, X(pts.length - 1) - 86), ly = Math.min(B - 50, Y(last.act) + 10);
    const tip = `<rect x="${lx - 76}" y="${ly}" width="152" height="40" rx="8" fill="#29292C"/>${tx(lx, ly + 16, last.lbl, { c: '#fff', fw: 700 })}${tx(lx, ly + 31, `Actual ${last.act} / Plan ${last.plan} · ${last.plan ? Math.round(last.act / last.plan * 100) : 0}%`, { c: '#E5E5E5', fs: 10.5 })}`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Plan vs Actual">${g}<path d="${a}Z" fill="#FCEBEB"/>${pl('plan', '#94A3B8', 2, '5 4')}${pl('act', '#DC3737', 2.6)}${dots}${lab}</svg>`;
  }
  function pctBars(pts) {
    if (!pts.length) return '<div class="empty">Belum ada data.</div>';
    const W = 460, H = 260, L = 44, R = 450, T = 16, B = 220, bw = (R - L) / pts.length;
    let g = ''; for (let v = 0; v <= 100; v += 25) { const y = B - v / 100 * (B - T); g += `<line x1="${L}" x2="${R}" y1="${y}" y2="${y}" stroke="#F1F1F3"/>${tx(L - 8, y + 4, v + '%', { an: 'end' })}`; }
    const every = Math.max(1, Math.ceil(pts.length / 12));
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Persen pemenuhan">${g}${pts.map((p, i) => {
      const v = p.plan ? Math.round(p.act / p.plan * 100) : 0, h = v / 100 * (B - T), x = L + i * bw + bw * 0.18, w = bw * 0.64;
      return `<rect x="${x}" y="${B - h}" width="${w}" height="${Math.max(h, 1)}" rx="5" fill="${p.est ? '#FCA5A5' : '#DC3737'}"><title>${E(p.lbl)}: ${p.act}/${p.plan} = ${v}%${p.est ? ' (perkiraan)' : ''}</title></rect>${pts.length <= 14 ? tx(x + w / 2, B - h - 6, v + '%', { c: '#29292C', fw: 700, fs: 10.5 }) : ''}${i % every === 0 ? tx(x + w / 2, B + 18, p.lbl) : ''}`;
    }).join('')}</svg>`;
  }
  function ioBars(C, mode) {
    const t = TD(), keys = [];
    if (mode === 'tahunan') { for (let y = +t.slice(0, 4) - 4; y <= +t.slice(0, 4); y++) keys.push([String(y), String(y)]); }
    else { let [y, m] = t.split('-').map(Number); for (let i = 0; i < 12; i++) { keys.unshift([`${y}-${String(m).padStart(2, '0')}`, MN[m - 1] + ' ' + String(y).slice(2)]); m--; if (!m) { m = 12; y--; } } }
    const len = keys[0][0].length;
    const kin = (k) => (k + (len === 4 ? '-12-31' : '-31')) >= RF() && (k + (len === 4 ? '-01-01' : '-01')) <= RT();
    for (let i = keys.length - 1; i >= 0; i--) if (!kin(keys[i][0])) keys.splice(i, 1);
    if (!keys.length) keys.push([RT().slice(0, len), len === 4 ? RT().slice(0, 4) : MN[+RT().slice(5, 7) - 1] + ' ' + RT().slice(2, 4)]);
    const IN = keys.map(([k]) => C.akt.concat(C.out).filter((x) => inR(x.a.masuk) && x.a.masuk.slice(0, len) === k).length);
    const OUT = keys.map(([k]) => C.out.filter((x) => inR(x.a.keluar) && x.a.keluar.slice(0, len) === k).length);
    let s0 = 0; while (s0 < keys.length - 3 && !IN[s0] && !OUT[s0]) s0++;
    const K = keys.slice(s0), I2 = IN.slice(s0), O2 = OUT.slice(s0);
    const W = 640, H = 230, L = 34, R = 626, T = 16, B = 196, mx = Math.max(4, ...I2, ...O2), bw = (R - L) / K.length;
    let g = ''; const st = Math.max(1, Math.ceil(mx / 5)); for (let v = 0; v <= mx; v += st) { const y = B - v / mx * (B - T); g += `<line x1="${L}" x2="${R}" y1="${y}" y2="${y}" stroke="#F1F1F3"/>${tx(L - 8, y + 4, v, { an: 'end' })}`; }
    const bars = K.map(([, lbl], i) => { const x = L + i * bw + bw * 0.16, w = bw * 0.32;
      return [[I2[i], '#16A34A', 0, 'Masuk'], [O2[i], '#F87171', w + 3, 'Keluar']].map(([v, c, o, n]) => { const h = v / mx * (B - T); return `<rect x="${x + o}" y="${B - h}" width="${w}" height="${Math.max(h, 1)}" rx="4" fill="${c}"><title>${E(lbl)} · ${n}: ${v}</title></rect>`; }).join('') + tx(x + w + 1, B + 18, lbl);
    }).join('');
    const noOut = C.out.filter((x) => !isoD(x.a.keluar)).length;
    return { svg: `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Masuk vs keluar">${g}${bars}</svg>`, noOut, inR: C.akt.concat(C.out).filter((x) => inR(x.a.masuk)).length, outR: C.out.filter((x) => inR(x.a.keluar)).length };
  }
  function donut(list) {
    const D = [['Diterima', (c) => c.status === 'Diterima', '#16A34A'], ['Masih proses', (c) => !c.status || c.status === 'Aktif', '#3B82F6'], ['Tidak Lolos', (c) => c.status === 'Tidak Lolos', '#EF4444'], ['No Response', (c) => c.status === 'No Response', '#94A3B8'], ['Mundur', (c) => c.status === 'Mundur', '#F59E0B'], ['Menolak OL', (c) => c.status === 'Menolak OL', '#8B5CF6'], ['Hold', (c) => c.status === 'Hold', '#CBD5E1']]
      .map(([n, f, c]) => [n, list.filter(({ c: x }) => f(x)).length, c]);
    const tot = list.length; if (!tot) return { svg: '<div class="empty">Belum ada pelamar.</div>', tot };
    const cx = 110, cy = 112, r = 80, w = 26; let a = -Math.PI / 2, paths = '';
    D.forEach(([n, v, c]) => { if (!v) return; let b = a + v / tot * 2 * Math.PI; if (v === tot) b -= 0.0001; const p = (t, rr) => [cx + rr * Math.cos(t), cy + rr * Math.sin(t)]; const [x1, y1] = p(a, r), [x2, y2] = p(b, r), [x3, y3] = p(b, r - w), [x4, y4] = p(a, r - w); const lg = b - a > Math.PI ? 1 : 0; paths += `<path d="M${x1} ${y1} A${r} ${r} 0 ${lg} 1 ${x2} ${y2} L${x3} ${y3} A${r - w} ${r - w} 0 ${lg} 0 ${x4} ${y4}Z" fill="${c}"><title>${n}: ${v}</title></path>`; a = b; });
    const leg = D.map(([n, v, c], i) => { const y = 34 + i * 26; return `<rect x="228" y="${y - 10}" width="11" height="11" rx="3" fill="${c}"/>${tx(246, y, n, { an: 'start', c: '#56565A', fs: 12 })}${tx(440, y, `${v} (${Math.round(v / tot * 100)}%)`, { an: 'end', c: '#29292C', fw: 700, fs: 12 })}`; }).join('');
    return { svg: `<svg viewBox="0 0 460 230" width="100%" role="img" aria-label="Hasil pelamar">${paths}${tx(cx, cy - 2, Math.round(D[0][1] / tot * 100) + '%', { c: '#29292C', fw: 800, fs: 24 })}${tx(cx, cy + 16, 'diterima')}${leg}</svg>`, tot };
  }

  // ---------- halaman ----------
  // hasil disimpan: dihitung ulang hanya bila data / filter / foto harian berubah (render lain cukup pakai ulang)
  const IDS = new WeakMap(); let IDN = 0;
  const idOf = (o) => { if (!o || typeof o !== 'object') return 0; if (!IDS.has(o)) IDS.set(o, ++IDN); return IDS.get(o); };
  let MEMO = { k: '', v: '' };
  function html() {
    loadSeries();
    const key = [idOf(DATA), MULTI ? PROJ.sites.map((x) => idOf(typeof SITE_DATA !== 'undefined' ? SITE_DATA[x.id] : null)).join('.') : '', ui.gmode, ui.gpre, ui.gpAll, ui.gfrom, ui.gto, ui.afl, ui.jsf, SER.at, TD(), typeof IS_OWNER !== 'undefined' && IS_OWNER, typeof DL !== 'undefined' && DL].join('|');
    if (MEMO.k === key) return MEMO.v;
    const v = build();
    MEMO = { k: key, v };
    return v;
  }
  function build() {
    const C = cur(), mode = ui.gmode, t = TD(), live = RT() === t;
    const D = daily(), endP = live ? null : D[D.length - 1];
    const holdN = endP ? (endP.hold || 0) : C.pos.filter((x) => holdV(x.p)).length;
    const plan = endP ? endP.plan : C.pos.length - holdN, act = endP ? endP.act : C.pos.filter((x) => !vac(x.p)).length, vacN = Math.max(0, plan - act), pct = plan ? Math.round(act / plan * 100) : 0;
    const first = D.length > 1 ? D[0] : null, firstPct = first && first.plan ? Math.round(first.act / first.plan * 100) : null;
    const pts = mode === 'harian' ? D.slice(-60).map((d) => ({ lbl: +d.d.slice(8) + ' ' + MN[+d.d.slice(5, 7) - 1], plan: d.plan, act: d.act, est: false })) : periodSeries(mode);
    const bars = mode === 'harian' ? periodSeries('bulanan') : pts;
    const io = ioBars(C, mode);
    const cDate = (c) => (isoD(c.apply) ? c.apply : Array.isArray(c.dates) ? c.dates.find(isoD) : null) || (isoD(c.scr) ? c.scr : null);
    const list = cands(C.pos).filter(({ c }) => allR() || inR(cDate(c))), fun = funnel(list), dn = donut(list), mxF = Math.max(1, ...fun.map((f) => f.tot));
    // rata-rata lama pemenuhan: tanggal pengajuan PTK -> On Site pelamar yang diterima
    const durs = list.filter(({ c, x }) => c.status === 'Diterima' && Array.isArray(c.dates) && isoD(c.dates[6]) && inR(c.dates[6]) && isoD(x.p.aju) && c.dates[6] >= x.p.aju).map(({ c, x }) => dd(c.dates[6], x.p.aju));
    const avg = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
    const brk = MULTI ? C.S.map((s) => `${E(s.name)} ${C.pos.filter((x) => x.site.id === s.id && vac(x.p) && !holdV(x.p)).length}`).join(' · ') : hasArea() ? ['Hauling', 'Mining'].filter((a) => areaOk(a)).map((a) => `${a} ${C.pos.filter((x) => x.p.area === a && vac(x.p) && !holdV(x.p)).length}`).join(' · ') : '';
    // posisi belum terpenuhi: vacant, atau Open/Continue (mis. pengganti)
    const openRows = C.pos.filter((x) => vac(x.p) || /^(open|continue)$/i.test(String(x.p.status || '').trim()))
      .map((x) => {
        const cs = (x.p.cands || []).filter((c) => c && c.name), n = { tl: 0, nr: 0, md: 0, ol: 0 }; cs.forEach((c) => { if (FAIL[c.status]) n[FAIL[c.status]]++; });
        const occ = vac(x.p) ? '' : String(x.p.nama).toLowerCase().trim();
        const best = cs.filter((c) => (!c.status || c.status === 'Aktif' || c.status === 'Diterima') && String(c.name).toLowerCase().trim() !== occ).sort((a, b) => (Number(b.stage) || 0) - (Number(a.stage) || 0));
        const days = isoD(x.p.aju) ? dd(t, x.p.aju) : null;
        const tl = cs.filter((c) => c.status === 'Tidak Lolos').map((c) => ST[stIdx(c)]), tlTop = [...new Set(tl)].slice(0, 2).join('/');
        const why = [n.tl ? `${n.tl} Tidak lolos${tlTop ? ' (' + tlTop.toLowerCase() + ')' : ''}` : '', n.nr ? `${n.nr} No Response` : '', n.md ? `${n.md} Mundur` : '', n.ol ? `${n.ol} Menolak OL` : ''].filter(Boolean).join(' · ') || (cs.length ? 'Masih proses' : 'Belum ada pelamar');
        return { x, days, nc: cs.length, why, best: best.length ? `${best.length} pelamar · tahap ${ST[stIdx(best[0])]}` : '— belum ada kandidat aktif', hold: /hold/i.test(x.p.status || '') };
      }).sort((a, b) => (a.hold - b.hold) || ((b.days == null ? -1 : b.days) - (a.days == null ? -1 : a.days)));
    const jsBadge = (x) => MULTI ? `<span class="hs" style="${typeof siteTone === 'function' ? siteTone(x.site.id) : ''}">${E(x.site.name)}</span>` : x.p.area ? `<span class="abadge ${x.p.area === 'Mining' ? 'am' : 'ah'}">${E(x.p.area)}</span>` : '';
    const bar = window.KTKontrak ? (MULTI ? KTKontrak.jsfBar('aktif') : hasArea() ? KTKontrak.areaBar('aktif') : '') : '';
    const topF = fun.slice().sort((a, b) => b.tot - a.tot).filter((f) => f.tot)[0];
    const PRE = [['7', '7 hari'], ['30', '30 hari'], ['bln', 'Bulan ini'], ['3bln', '3 bulan'], ['thn', 'Tahun ini'], ['all', 'Semua data'], ['custom', 'Pilih tanggal…']];
    const rangeTxt = allR() ? 'semua data' : fmtD(RF() === '0000-01-01' ? '' : RF()) + ' – ' + fmtD(RT());
    const sel = `<label class="gp-sel">Periode: <select id="gpPre">${PRE.map(([k, l]) => `<option value="${k}" ${ui.gpre === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
    const cust = ui.gpre === 'custom' ? `<label class="gp-d">Dari <input type="date" id="gpFrom" value="${isoD(ui.gfrom) ? ui.gfrom : ''}" max="${t}"></label><label class="gp-d">s/d <input type="date" id="gpTo" value="${isoD(ui.gto) ? ui.gto : ''}" max="${t}"></label>` : '';
    const canX = (typeof IS_OWNER !== 'undefined' && IS_OWNER) || (typeof DL !== 'undefined' && DL);
    const top = `<div class="gp-top">${sel}${cust}${bar}<span style="flex:1"></span>${canX ? '<button type="button" class="btn btn-g" id="gpXlsx">⬇ Excel</button>' : ''}</div>`;
    const kpis = `<div class="gp-kpis">
      <div class="gp-k"><span>Pemenuhan ${live ? '' : 'per ' + fmtD(RT())}</span><b>${pct}%</b><small>${act} dari ${plan} posisi${firstPct != null && firstPct !== pct ? ` <em class="${pct > firstPct ? 'up' : 'dn'}">${pct > firstPct ? '▲' : '▼'} dari ${firstPct}%</em>` : ''}</small></div>
      <div class="gp-k"><span>Kosong (Vacant)</span><b style="color:#DC2626">${vacN}</b><small>${live && brk ? brk : 'posisi belum terisi'}${holdN ? ` · + ${holdN} HOLD` : ''}</small></div>
      <div class="gp-k"><span>Masuk / Keluar ${allR() ? '' : '(periode)'}</span><b>${io.inR || 0} / ${io.outR || 0}</b><small>karyawan</small></div>
      <div class="gp-k"><span>Rata-rata lama Open</span><b>${avg != null ? avg + ' hari' : '–'}</b><small>${durs.length ? 'PTK diajukan s/d On Site' : 'butuh tgl pengajuan & On Site'}</small></div>
    </div>`;
    const seg = `<div class="seg">${[['harian', 'Harian'], ['bulanan', 'Bulanan'], ['tahunan', 'Tahunan']].map(([k, l]) => `<button type="button" data-gmode="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const row1 = `<div class="gp-g2">
      <div class="card"><div class="gp-h"><div><h2>Plan vs Actual</h2><p>${rangeTxt} · data asli${SER.rows ? '' : ' · memuat…'}</p></div>${seg}</div>${lineChart(pts)}<div class="gp-lg"><span><i style="background:#94A3B8"></i>Plan (tanpa HOLD)</span><span><i style="background:#DC3737"></i>Actual</span><span class="small">arahkan kursor ke titik untuk melihat angka</span></div></div>
      <div class="card"><div class="gp-h"><div><h2>Masuk vs Keluar</h2><p>${mode === 'tahunan' ? 'per tahun' : 'per bulan'}${io.noOut ? ` · ${io.noOut} MP Out belum ada tgl keluar` : ''}</p></div></div>${io.svg}<div class="gp-lg"><span><i style="background:#16A34A"></i>Masuk</span><span><i style="background:#F87171"></i>Keluar</span></div></div>
    </div>`;
    const who = (f) => f.L.slice(0, 40).map(({ c, x }) => `<li><b>${E(c.name)}</b> · ${E(x.p.jabatan || '')} · <em class="gp-c ${FAIL[c.status]}">${E(c.status)}</em>${c.note ? ` <span class="small">${E(noteKey(c.note))}</span>` : ''}</li>`).join('') + (f.L.length > 40 ? `<li class="small">… dan ${f.L.length - 40} lainnya</li>` : '');
    const row2 = `<div class="gp-g2">
      <div class="card"><div class="gp-h"><div><h2>Gugur di tahap mana?</h2><p>${allR() ? 'semua pelamar' : 'pelamar yang melamar dalam periode'}</p></div></div>
        ${fun.map((f) => `<details class="gp-fr"${f.tot ? '' : ' data-empty'}><summary><b>${f.lbl}</b><div class="gp-bw"><div class="gp-bar" style="width:${f.tot ? Math.max(4, f.tot / mxF * 100) : 0}%">${Object.keys(FL).filter((k) => f.n[k]).map((k) => `<i style="width:${f.n[k] / f.tot * 100}%;background:${FC[k]}" title="${FL[k]}: ${f.n[k]}"></i>`).join('')}</div></div><span class="gp-n">${f.tot}</span></summary>${f.tot ? `<ul>${who(f)}</ul>` : ''}</details>`).join('')}
        <div class="gp-lg" style="margin-top:8px">${Object.keys(FL).map((k) => `<span><i style="background:${FC[k]}"></i>${FL[k]}</span>`).join('')}</div>
        ${topF ? `<p class="small" style="margin:6px 0 0">💡 Paling banyak gugur di <b>${topF.lbl}</b>. Klik baris untuk melihat nama &amp; alasannya.</p>` : ''}</div>
      <div class="card"><div class="gp-h"><div><h2>Hasil pelamar</h2><p>${dn.tot} pelamar</p></div></div>${dn.svg}</div>
    </div>`;
    const N = 5, showAll = !!ui.gpAll, rowsShown = showAll ? openRows : openRows.slice(0, N);
    const row3 = `<div class="card"><div class="gp-h"><div><h2>Posisi Open</h2><p>${openRows.length} posisi · urut dari yang paling lama open (sejak tanggal pengajuan PTK)</p></div></div>
      ${openRows.length ? `<div class="tw"><table class="t"><thead><tr><th>No</th>${MULTI || hasArea() ? '<th>Jobsite</th>' : ''}<th>Jabatan</th><th>Open</th><th>Gugur karena</th><th>Kandidat terbaik</th></tr></thead><tbody>
      ${rowsShown.map((r) => `<tr><td>${E(r.x.p.no)}</td>${MULTI || hasArea() ? `<td>${jsBadge(r.x)}</td>` : ''}<td><b>${E(r.x.p.jabatan || '')}</b>${vac(r.x.p) ? '' : `<div class="small">pengganti ${E(r.x.p.nama)}</div>`}${r.hold ? ' <span class="gp-tag" style="background:#E2E8F0;color:#475569">HOLD · ditunda</span>' : ''}</td><td class="nw">${r.days == null ? '<span class="small">belum ada tgl pengajuan</span>' : `<span class="dd ${r.days > 60 ? 'crit' : r.days > 30 ? 'warn' : 'good'}">${r.days} hari</span>`}</td><td class="small">${E(r.why)}</td><td class="small"><b>${E(r.best)}</b></td></tr>`).join('')}</tbody></table></div>
      ${openRows.length > N ? `<button type="button" class="gp-more" id="gpAll">${showAll ? 'Tampilkan 5 teratas ▴' : `Lihat semua ${openRows.length} posisi ▾`}</button>` : ''}` : '<div class="empty">Semua posisi sudah terpenuhi 🎉</div>'}</div>`;
    return top + kpis + row1 + row2 + row3;
  }

  async function excel() {
    if (typeof loadXLSX === 'function') { try { await loadXLSX(); } catch (e) {} }
    if (typeof XLSX === 'undefined') { toast('Komponen Excel belum termuat, coba lagi.', true); return; }
    const C = cur(), wb = XLSX.utils.book_new(), add = (n, rows, w) => { const ws = XLSX.utils.aoa_to_sheet(rows); if (w) ws['!cols'] = w.map((x) => ({ wch: x })); XLSX.utils.book_append_sheet(wb, ws, n); };
    add('Harian', [['Tanggal', 'Plan (tanpa HOLD)', 'Actual', 'Vacant', 'HOLD', '% Pemenuhan']].concat(daily().map((d) => [d.d, d.plan, d.act, Math.max(0, d.plan - d.act), d.hold || 0, d.plan ? Math.round(d.act / d.plan * 100) : 0])), [12, 16, 8, 8, 8, 14]);
    add('Bulanan', [['Bulan', 'Plan (tanpa HOLD)', 'Actual', '% Pemenuhan']].concat(periodSeries('bulanan').map((p) => [p.lbl, p.plan, p.act, p.plan ? Math.round(p.act / p.plan * 100) : 0])), [10, 8, 8, 14, 12]);
    add('Gugur per Tahap', [['Tahap', 'Tidak Lolos', 'No Response', 'Mundur', 'Menolak OL', 'Total', 'Catatan terbanyak']].concat(funnel(cands(C.pos)).map((f) => [f.lbl, f.n.tl, f.n.nr, f.n.md, f.n.ol, f.tot, f.top.join('; ')])), [24, 11, 12, 9, 11, 8, 60]);
    const t = TD();
    add('Posisi Belum Terpenuhi', [['No', 'Jobsite', 'Jabatan', 'Status', 'Tgl Pengajuan', 'Open (hari)', 'Jumlah pelamar']].concat(C.pos.filter((x) => vac(x.p) || /^(open|continue)$/i.test(String(x.p.status || ''))).map((x) => [x.p.no, MULTI ? x.site.name : (x.p.area || ''), x.p.jabatan || '', x.p.status || '', x.p.aju || '', isoD(x.p.aju) ? dd(t, x.p.aju) : '', (x.p.cands || []).length])), [6, 18, 26, 10, 14, 14, 14]);
    XLSX.writeFile(wb, `Grafik_Pemenuhan_${String(PROJ.title || PROJ.name || 'Manpower').replace(/^Monitoring Manpower\s*/i, '').replace(/[^\w-]+/g, '_')}_${t}.xlsx`);
  }

  document.addEventListener('click', (e) => {
    const m = e.target.closest && e.target.closest('[data-gmode]');
    if (m) { e.preventDefault(); ui.gmode = m.dataset.gmode; render(); return; }
    if (e.target.closest && e.target.closest('#gpXlsx')) excel();
    if (e.target.closest && e.target.closest('#gpAll')) { ui.gpAll = !ui.gpAll; MEMO.k = ''; render(); return; }
    const p = e.target.closest && e.target.closest('[data-gpre]');
    if (p) { e.preventDefault(); preset(p.dataset.gpre); if (p.dataset.gpre === '7' || p.dataset.gpre === '30' || p.dataset.gpre === 'bln') ui.gmode = 'harian'; render(); }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t && t.id === 'gpPre') { if (t.value === 'custom') { ui.gpre = 'custom'; saveR(); } else { preset(t.value); if (/^(7|30|bln)$/.test(t.value)) ui.gmode = 'harian'; } MEMO.k = ''; render(); return; }
    if (!t || (t.id !== 'gpFrom' && t.id !== 'gpTo')) return;
    if (t.id === 'gpFrom') ui.gfrom = t.value || ''; else ui.gto = t.value || '';
    if (isoD(ui.gfrom) && isoD(ui.gto) && ui.gfrom > ui.gto) { const x = ui.gfrom; ui.gfrom = ui.gto; ui.gto = x; }
    ui.gpre = 'custom'; saveR(); render();
  });

  window.MPGrafik = { html };
  const st = document.createElement('style');
  st.textContent = `.gp-rng{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:0 0 10px}.gp-rng button{all:unset;cursor:pointer;font-size:12.5px;font-weight:600;padding:5px 11px;border-radius:99px;border:1px solid var(--line,#ECECED);background:var(--card,#fff);color:var(--ink-2,#56565A)}.gp-rng button.on{background:var(--primary,#DC3737);border-color:var(--primary,#DC3737);color:#fff}.gp-rng label{font-size:12.5px;color:var(--ink-2,#56565A);display:inline-flex;gap:5px;align-items:center}.gp-rng input{font:inherit;font-size:12.5px;padding:4px 7px;border:1px solid var(--line,#ddd);border-radius:8px}
.gp-top{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 14px}.gp-top .kt-jsbar{margin:0}.gp-top .kt-jsbar>.small{display:none}
.gp-top .seg{display:inline-flex;background:var(--card,#fff);border:1px solid var(--line,#ECECED);border-radius:11px;padding:3px}.gp-top .seg button{all:unset;cursor:pointer;padding:6px 13px;border-radius:8px;font-weight:600;font-size:13px;color:var(--ink-2,#56565A)}.gp-top .seg button.on{background:var(--primary-soft,#FCEBEB);color:var(--primary-ink,#C52424);font-weight:800}
.gp-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}.gp-k{background:var(--card,#fff);border:1px solid var(--line,#ECECED);border-radius:16px;padding:14px 16px}.gp-k span{display:block;color:var(--muted,#8E8E93);font-size:12px}.gp-k b{display:block;font-size:26px;margin:2px 0}.gp-k small{font-weight:700;font-size:11.5px;color:var(--ink-2,#56565A)}.gp-k em{font-style:normal}.gp-k .up{color:#15803D}.gp-k .dn{color:#DC2626}
.gp-g2{display:grid;grid-template-columns:1.35fr 1fr;gap:14px}.gp-g2>.card{margin-bottom:14px}
.gp-h{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px}.gp-h h2{margin:0;font-size:16px}.gp-h p{margin:3px 0 0;color:var(--muted,#8E8E93);font-size:12px}
.gp-lg{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--ink-2,#56565A)}.gp-lg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}
.gp-tag{font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:999px;background:#FEF3C7;color:#B45309;white-space:nowrap}
.gp-sel{font-size:13px;font-weight:600;display:inline-flex;gap:6px;align-items:center;background:var(--card,#fff);border:1px solid var(--line,#ECECED);border-radius:10px;padding:4px 4px 4px 11px}.gp-sel select{font:inherit;font-weight:700;border:0;background:transparent;cursor:pointer;padding:2px 4px}.gp-d{font-size:12.5px;color:var(--ink-2,#56565A);display:inline-flex;gap:5px;align-items:center}.gp-d input{font:inherit;font-size:12.5px;padding:4px 7px;border:1px solid var(--line,#ddd);border-radius:8px}
.gp-fr{border-bottom:1px dashed var(--line,#ECECED)}.gp-fr summary{list-style:none;display:grid;grid-template-columns:170px 1fr 36px;gap:12px;align-items:center;padding:8px 0;cursor:pointer}.gp-fr summary::-webkit-details-marker{display:none}.gp-fr[data-empty] summary{cursor:default;color:var(--muted,#8E8E93)}.gp-fr summary:hover b{color:var(--primary-ink,#C52424)}.gp-n{font-weight:800;text-align:right}.gp-fr ul{margin:0 0 10px;padding:8px 12px 8px 28px;background:var(--bg,#F7F7F8);border-radius:10px;font-size:12.5px;display:grid;gap:4px;max-height:260px;overflow:auto}.gp-bw{min-width:0}
.gp-more{all:unset;cursor:pointer;display:block;margin:10px auto 0;font-weight:700;font-size:13px;color:var(--primary-ink,#C52424)}.gp-h .seg{display:inline-flex;gap:4px}.gp-h .seg button{all:unset;cursor:pointer;padding:5px 12px;border-radius:99px;border:1px solid var(--line,#ECECED);font-weight:600;font-size:12.5px;color:var(--ink-2,#56565A)}.gp-h .seg button.on{background:var(--primary,#DC3737);border-color:var(--primary,#DC3737);color:#fff}
.gp-g2 .gp-lg{margin-top:6px}
.gp-bar{height:22px;border-radius:7px;position:relative;overflow:hidden;display:flex;min-width:0}.gp-bar i{display:block;height:100%}.gp-bar span{position:absolute;left:8px;top:3px;font-weight:800;font-size:11.5px;color:#fff}
.gp-ch{display:flex;gap:5px;flex-wrap:wrap}.gp-c{font-style:normal;font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px}.gp-c.tl{background:#FEE2E2;color:#B91C1C}.gp-c.nr{background:#F1F5F9;color:#475569}.gp-c.md{background:#FEF3C7;color:#B45309}.gp-c.ol{background:#EDE9FE;color:#5B21B6}.gp-ch .small{flex-basis:100%}
svg text{font-family:inherit}
@media (max-width:1000px){.gp-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.gp-g2{grid-template-columns:1fr}.gp-fr summary{grid-template-columns:120px 1fr 30px}}`;
  document.head.appendChild(st);
})();
