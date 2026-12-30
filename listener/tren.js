"use strict";
// Analisis tren antar live + usulan jadwal efektif + laporan. Murni perhitungan dari file rekap/rekap-*.json
// (tanpa jaringan dan tanpa pustaka tambahan; hanya dijalankan saat kamu membuka Tren atau Laporan).
const fs = require("fs"), path = require("path");
const DAYS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"], MON = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // tampilan: Senin sampai Minggu
const SL = 1800000, MINLIVE = 600000, KEEP = 120; // irisan 30 menit; live < 10 menit diabaikan; maksimal rekap yang dianalisis
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d), pad = n => String(n).padStart(2, "0"), r1 = v => Math.round(v * 10) / 10;
const fN = n => Math.round(num(n)).toLocaleString("id-ID"), f1 = n => r1(num(n)).toLocaleString("id-ID");
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const fDur = ms => { const m = Math.round(num(ms) / 60000), h = Math.floor(m / 60); return (h ? h + " jam " : "") + (m % 60) + " mnt"; };
const fDate = t => { const d = new Date(t); return DAYS[d.getDay()] + ", " + d.getDate() + " " + MON[d.getMonth()] + " " + d.getFullYear(); };
const fShort = t => { const d = new Date(t); return d.getDate() + " " + MON[d.getMonth()]; };
const fHour = (h, len) => pad(h) + ".00-" + pad(h + len) + ".00";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function loadAll(dir) { // semua rekap yang valid, dari yang terlama
  const out = []; let files = [];
  try { files = fs.readdirSync(dir).filter(f => /^rekap-\d{8}-\d{6}\.json$/.test(f)).sort(); } catch (e) { return out; }
  for (const f of files.slice(-KEEP)) try { const R = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); if (R && typeof R.start === "number" && typeof R.end === "number" && R.end > R.start) out.push(R); } catch (e) {}
  return out;
}

// Pecah satu live menjadi irisan 30 menit: rata-rata penonton, serta koin/follow/komentar di irisan itu.
// Rekap baru punya data per 30 menit (bk). Rekap lama hanya punya total, jadi total dibagi menurut penonton x menit.
function slices(R) {
  const st = R.start, en = R.end, tl = (Array.isArray(R.tl) ? R.tl : []).map(p => [st + num(p[0]) * 1000, num(p[1])]);
  const hasBk = Array.isArray(R.bk) && R.bk.length, bk = new Map(hasBk ? R.bk.map(b => [num(b[0]), b]) : []), out = [];
  for (let t = Math.floor(st / SL) * SL; t < en; t += SL) {
    const a = Math.max(t, st), b = Math.min(t + SL, en), mins = (b - a) / 60000; if (mins < 5) continue;
    const vs = tl.filter(p => p[0] >= t && p[0] < t + SL).map(p => p[1]);
    out.push({ t, mins, v: vs.length ? vs.reduce((x, y) => x + y, 0) / vs.length : num(R.avg), b: bk.get(t) || null });
  }
  let W = 0; if (!hasBk) out.forEach(x => { W += Math.max(x.v, 1) * x.mins; });
  out.forEach(x => {
    if (hasBk) { const b = x.b; x.c = b ? num(b[1]) : 0; x.f = b ? num(b[2]) : 0; x.m = b ? num(b[3]) : 0; }
    else { const w = (Math.max(x.v, 1) * x.mins) / (W || 1); x.c = num(R.coin) * w; x.f = num(R.follows) * w; x.m = num(R.chats) * w; }
  });
  return { list: out, exact: hasBk ? 1 : 0 };
}

const nextOcc = (now, d, h) => { const t = new Date(now); t.setHours(h, 0, 0, 0); t.setDate(t.getDate() + ((d - t.getDay() + 7) % 7)); if (t.getTime() <= now) t.setDate(t.getDate() + 7); return t.getTime(); };

function analyze(list, now) {
  now = num(now, Date.now());
  const L = (list || []).filter(r => r && r.id !== "contoh" && num(r.end) - num(r.start) >= MINLIVE).sort((a, b) => a.start - b.start).slice(-KEEP), n = L.length;
  const lives = L.map(r => { const dur = r.end - r.start, h = dur / 3600000; return { id: r.id, start: r.start, dur, peak: num(r.peak), avg: num(r.avg), coin: num(r.coin), follows: num(r.follows), chats: num(r.chats), likes: num(r.likes), seen: num(r.seen),
    cph: Math.round(num(r.coin) / h), fph: r1(num(r.follows) / h), mph: Math.round(num(r.chats) / h), ttp: r.peakAt ? Math.max(0, Math.round((r.peakAt - r.start) / 60000)) : null }; });
  const sum = k => lives.reduce((a, x) => a + x[k], 0), hours = lives.reduce((a, x) => a + x.dur, 0) / 3600000, per = k => (n ? Math.round(sum(k) / n) : 0);
  const T = { n, now, from: n ? lives[0].start : 0, to: n ? L[n - 1].end : 0, hours: r1(hours), lives,
    tot: { coin: sum("coin"), follows: sum("follows"), chats: sum("chats"), likes: sum("likes") },
    avg: { peak: per("peak"), avg: per("avg"), coin: per("coin"), follows: per("follows"), chats: per("chats"), dur: n ? Math.round(sum("dur") / n) : 0 },
    rate: { cph: hours ? Math.round(sum("coin") / hours) : 0, fph: hours ? r1(sum("follows") / hours) : 0, mph: hours ? Math.round(sum("chats") / hours) : 0 },
    cmp: null, best: null, dow: [], heat: [], hrs: [], win: [], plan: [], dur: null, level: n < 1 ? "kosong" : n < 3 ? "belum" : n < 5 ? "awal" : n < 10 ? "cukup" : "baik", notes: [] };
  if (!n) { T.notes.push("Belum ada rekap live. Rekap dibuat otomatis setiap live selesai atau saat kamu menekan Stop."); return T; }

  // ---- live terakhir dibanding rata-rata (sampai) 5 live sebelumnya ----
  if (n >= 2) {
    const last = lives[n - 1], prev = lives.slice(Math.max(0, n - 6), n - 1), pa = k => prev.reduce((a, x) => a + x[k], 0) / prev.length;
    T.cmp = { prevN: prev.length, last: last.id, items: [["peak", "Puncak penonton"], ["avg", "Rata-rata penonton"], ["cph", "Koin per jam"], ["fph", "Follow per jam"], ["mph", "Komentar per jam"]].map(([k, label]) => { const p = pa(k); return { k, label, last: last[k], prev: r1(p), pct: p > 0 ? Math.round(((last[k] - p) / p) * 100) : null }; }) };
  }
  const top = k => { const b = lives.reduce((m, x) => (x[k] > m[k] ? x : m), lives[0]); return b[k] > 0 ? { id: b.id, start: b.start, v: b[k] } : null; };
  T.best = { peak: top("peak"), coin: top("coin"), follows: top("follows") };

  // ---- sel hari x jam (irisan 30 menit digabung per jam) ----
  const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ mins: 0, vm: 0, c: 0, f: 0, ids: new Set() }))); let approx = 0;
  for (const R of L) { const sl = slices(R); if (!sl.exact) approx++; for (const x of sl.list) { const d = new Date(x.t), c = cells[d.getDay()][d.getHours()]; c.mins += x.mins; c.vm += x.v * x.mins; c.c += x.c; c.f += x.f; c.ids.add(R.id); } }
  T.heat = ORDER.map(d => cells[d].map(c => (c.mins >= 15 ? [Math.round(c.vm / c.mins), c.ids.size] : null)));
  const m2 = (cs) => { const mins = cs.reduce((a, c) => a + c.mins, 0), ids = new Set(); cs.forEach(c => c.ids.forEach(i => ids.add(i))); return { mins, ids: ids.size, v: mins ? cs.reduce((a, c) => a + c.vm, 0) / mins : 0, cph: mins ? cs.reduce((a, c) => a + c.c, 0) / (mins / 60) : 0, fph: mins ? cs.reduce((a, c) => a + c.f, 0) / (mins / 60) : 0 }; };
  const fin = x => ({ v: Math.round(x.v), cph: Math.round(x.cph), fph: r1(x.fph), n: x.ids, mins: Math.round(x.mins) });

  // hari terbaik
  T.dow = ORDER.map(d => { const x = m2(cells[d]); return x.mins >= 30 ? { d, name: DAYS[d], ...fin(x) } : null; }).filter(Boolean);
  // jam paling ramai (semua hari digabung)
  T.hrs = Array.from({ length: 24 }, (_, h) => { const x = m2(cells.map(r => r[h])); return x.mins >= 60 ? { h, ...fin(x) } : null; }).filter(Boolean).sort((a, b) => b.v - a.v).slice(0, 4);

  // ---- jendela 2 jam terbaik (hari x jam mulai) ----
  const wins = [];
  for (let d = 0; d < 7; d++) for (let h = 0; h <= 22; h++) { const x = m2([cells[d][h], cells[d][h + 1]]); if (x.mins >= 60) wins.push({ d, h, len: 2, x }); }
  const mx = k => wins.reduce((a, w) => Math.max(a, w.x[k]), 0), M = { v: mx("v"), cph: mx("cph"), fph: mx("fph") }, W = { v: 0.5, cph: 0.3, fph: 0.2 };
  const act = Object.keys(W).filter(k => M[k] > 0), wsum = act.reduce((a, k) => a + W[k], 0) || 1;
  wins.forEach(w => { const raw = act.reduce((a, k) => a + (W[k] / wsum) * (w.x[k] / M[k]), 0) * 100, n2 = w.x.ids; w.score = Math.round(raw * (0.6 + 0.4 * Math.min(1, n2 / 4))); w.conf = n2 >= 4 ? "baik" : n2 >= 2 ? "sedang" : "rendah"; });
  wins.sort((a, b) => b.score - a.score);
  const pick = [], perDay = {};
  for (const w of wins) { if (pick.length >= 4 || w.score <= 0) break; if ((perDay[w.d] || 0) >= 2) continue; if (pick.some(p => p.d === w.d && Math.abs(p.h - w.h) < 3)) continue; pick.push(w); perDay[w.d] = (perDay[w.d] || 0) + 1; }
  T.win = pick.map(w => ({ d: w.d, name: DAYS[w.d], h: w.h, len: w.len, label: DAYS[w.d] + " " + fHour(w.h, w.len), score: w.score, conf: w.conf, ...fin(w.x) }));
  T.plan = T.win.map(w => ({ ts: nextOcc(now, w.d, w.h), d: w.d, h: w.h, len: w.len, label: DAYS[w.d] + ", " + fShort(nextOcc(now, w.d, w.h)) + " " + fHour(w.h, w.len), conf: w.conf })).sort((a, b) => a.ts - b.ts);

  // ---- durasi, waktu puncak, dan naik-turunnya penonton ----
  const ttp = lives.map(x => x.ttp).filter(v => v !== null), ret = [];
  for (const R of L) { const tl = (Array.isArray(R.tl) ? R.tl : []).map(p => num(p[1])); if (tl.length >= 6) { const k = Math.floor(tl.length / 3), a = tl.slice(0, k).reduce((x, y) => x + y, 0) / k, b = tl.slice(-k).reduce((x, y) => x + y, 0) / k; if (a > 0) ret.push(b / a); } }
  const grp = [["Kurang dari 1 jam", 0, 60], ["1 sampai 2 jam", 60, 120], ["2 sampai 3 jam", 120, 180], ["Lebih dari 3 jam", 180, 1e9]].map(([lbl, a, b]) => { const g = lives.filter(x => x.dur / 60000 >= a && x.dur / 60000 < b); return g.length ? { lbl, n: g.length, cph: Math.round(g.reduce((s, x) => s + x.cph, 0) / g.length), avg: Math.round(g.reduce((s, x) => s + x.avg, 0) / g.length) } : null; }).filter(Boolean);
  T.dur = { med: Math.round(median(lives.map(x => x.dur)) / 60000), ttp: ttp.length ? Math.round(median(ttp)) : null, ret: ret.length ? Math.round((median(ret) - 1) * 100) : null, groups: grp };

  // ---- catatan jujur tentang kekuatan data ----
  const tried = new Set(L.map(r => { const d = new Date(r.start); return d.getDay() + "-" + Math.round(d.getHours() / 2); }));
  if (n < 5) T.notes.push("Baru " + n + " live yang tercatat. Usulan jadwal makin bisa dipercaya setelah minimal 5 live di hari dan jam yang berbeda.");
  if (n >= 3 && tried.size < 3) T.notes.push("Live-mu masih di hari dan jam yang mirip, jadi belum bisa dibandingkan dengan jam lain. Coba live sekali atau dua kali di jam yang berbeda supaya usulannya adil.");
  if (approx) T.notes.push(approx + " rekap lama belum punya data koin dan follow per 30 menit, jadi angkanya dibagi rata menurut jumlah penonton. Rekap baru lebih tepat.");
  if (!T.tot.coin) T.notes.push("Belum ada koin tercatat, jadi skor jadwal hanya memakai penonton dan follow.");
  if (!T.win.length) T.notes.push("Belum ada jam dengan data minimal 1 jam, jadi usulan jadwal belum bisa dibuat.");
  return T;
}

// ---------- teks ringkas (untuk disalin) ----------
function text(T, user) {
  const L = [];
  L.push("LAPORAN TREN LIVE" + (user ? " @" + user : ""), "Dibuat " + fDate(T.now));
  if (!T.n) { L.push("", ...T.notes); return L.join("\n"); }
  L.push("Data: " + T.n + " live, " + fDate(T.from) + " sampai " + fDate(T.to) + ", total " + f1(T.hours) + " jam");
  L.push("", "RINGKASAN", "- Total: " + fN(T.tot.coin) + " koin, " + fN(T.tot.follows) + " follow, " + fN(T.tot.chats) + " komentar",
    "- Rata-rata per live: puncak " + fN(T.avg.peak) + " penonton, " + fN(T.avg.coin) + " koin, " + fN(T.avg.follows) + " follow, durasi " + fDur(T.avg.dur),
    "- Per jam live: " + fN(T.rate.cph) + " koin, " + f1(T.rate.fph) + " follow, " + fN(T.rate.mph) + " komentar");
  if (T.cmp) { L.push("", "LIVE TERAKHIR DIBANDING " + T.cmp.prevN + " LIVE SEBELUMNYA"); T.cmp.items.forEach(i => L.push("- " + i.label + ": " + f1(i.last) + " (rata-rata " + f1(i.prev) + (i.pct === null ? ")" : ", " + (i.pct >= 0 ? "naik " : "turun ") + Math.abs(i.pct) + "%)"))); }
  if (T.best) { const b = [["Puncak penonton tertinggi", T.best.peak], ["Koin terbanyak", T.best.coin], ["Follow terbanyak", T.best.follows]].filter(x => x[1]); if (b.length) L.push("", "TERBAIK", ...b.map(([l, x]) => "- " + l + ": " + fN(x.v) + " (" + fDate(x.start) + ")")); }
  if (T.dow.length) { L.push("", "PER HARI"); T.dow.forEach(x => L.push("- " + x.name + ": rata-rata " + fN(x.v) + " penonton, " + fN(x.cph) + " koin/jam, " + f1(x.fph) + " follow/jam (" + x.n + " live)")); }
  if (T.hrs.length) L.push("", "JAM PALING RAMAI (semua hari)", ...T.hrs.map(x => "- " + pad(x.h) + ".00: rata-rata " + fN(x.v) + " penonton (" + x.n + " live)"));
  if (T.win.length) { L.push("", "JADWAL EFEKTIF (usulan)"); T.win.forEach((w, i) => L.push((i + 1) + ". " + w.label + ": rata-rata " + fN(w.v) + " penonton, " + fN(w.cph) + " koin/jam, " + f1(w.fph) + " follow/jam, skor " + w.score + ", keyakinan " + w.conf + " (" + w.n + " live)"));
    L.push("", "RENCANA 7 HARI KE DEPAN"); T.plan.forEach(p => L.push("- " + p.label)); }
  if (T.dur) { L.push("", "DURASI"); L.push("- Durasi tengah: " + fDur(T.dur.med * 60000) + (T.dur.ttp !== null ? ", puncak biasanya sekitar menit ke-" + T.dur.ttp : "")); if (T.dur.ret !== null) L.push("- Penonton di sepertiga akhir " + (T.dur.ret >= 0 ? "naik " : "turun ") + Math.abs(T.dur.ret) + "% dibanding sepertiga awal (nilai tengah)"); T.dur.groups.forEach(g => L.push("- " + g.lbl + ": " + g.n + " live, rata-rata " + fN(g.cph) + " koin/jam, " + fN(g.avg) + " penonton")); }
  if (T.notes.length) L.push("", "CATATAN", ...T.notes.map(x => "- " + x));
  L.push("", "Skor jadwal = 50% rata-rata penonton + 30% koin per jam + 20% follow per jam pada jam itu, dikurangi bila datanya baru dari sedikit live. Ini gambaran dari live yang tercatat, bukan jaminan.");
  return L.join("\n").replace(/\n{3,}/g, "\n\n");
}

// ---------- laporan HTML (satu file, tanpa skrip dan tanpa sumber luar) ----------
function bars(vals, labels, o) { // diagram batang SVG sederhana
  const W = 640, H = 170, pl = 8, pb = 26, pt = 18, n = vals.length, mx = Math.max(1, ...vals), bw = Math.max(6, Math.min(40, (W - pl * 2) / Math.max(n, 1) - 6)), step = (W - pl * 2) / Math.max(n, 1);
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(o.title) + '" style="width:100%;max-width:' + W + 'px;height:auto">';
  vals.forEach((v, i) => { const h = Math.round(((H - pb - pt) * v) / mx), x = pl + i * step + (step - bw) / 2, y = H - pb - h;
    s += '<rect x="' + x.toFixed(1) + '" y="' + y + '" width="' + bw + '" height="' + h + '" rx="3" fill="' + o.color + '"' + (i === n - 1 ? ' opacity="1"' : ' opacity=".72"') + "><title>" + esc(labels[i] + ": " + fN(v)) + "</title></rect>";
    if (n <= 16 || i === n - 1) s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 4) + '" font-size="10" text-anchor="middle" fill="#333">' + fN(v) + "</text>";
    if (n <= 16 || i % Math.ceil(n / 12) === 0) s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 8) + '" font-size="10" text-anchor="middle" fill="#666">' + esc(labels[i]) + "</text>"; });
  return s + "</svg>";
}
function html(T, user, sample) {
  const css = "body{font:15px/1.5 'Segoe UI',system-ui,Arial,sans-serif;color:#1d2b27;background:#f2f5f3;margin:0;padding:24px}main{max-width:860px;margin:0 auto}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:26px 0 8px;color:#0e5a49}.s{color:#5d6b66;font-size:13px}.c{background:#fff;border:1px solid #d9e1dd;border-radius:12px;padding:14px 16px;margin:10px 0}.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.g div{background:#fff;border:1px solid #d9e1dd;border-radius:12px;padding:10px 12px}.g b{display:block;font-size:22px}.g span{font-size:12px;color:#5d6b66}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:6px 8px;border-bottom:1px solid #e4eae7;text-align:left}th{font-size:12px;color:#5d6b66}td.r,th.r{text-align:right}.up{color:#0a7a3d}.dn{color:#b3261e}.tag{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;background:#e3efe9;color:#0e5a49}.tag.rendah{background:#fdecea;color:#b3261e}.tag.sedang{background:#fff4dd;color:#8a5a00}.hm{border-collapse:separate;border-spacing:2px;font-size:11px}.hm td,.hm th{padding:0;text-align:center;border:0}.hm td{width:26px;height:22px;border-radius:4px;background:#eef2f0}.hm th{font-weight:400;color:#5d6b66}.hm th.d{text-align:right;padding-right:6px;width:60px}.note{background:#fff9e6;border:1px solid #f0dca0;border-radius:10px;padding:8px 12px;margin:6px 0;font-size:14px}@media print{body{background:#fff;padding:0}.c,.g div{break-inside:avoid}}";
  const P = []; P.push("<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Laporan tren live</title><style>" + css + "</style></head><body><main>");
  P.push("<h1>Laporan tren live" + (user ? " @" + esc(user) : "") + "</h1><div class=\"s\">Dibuat " + esc(fDate(T.now)) + (sample ? " (DATA CONTOH, bukan live sungguhan)" : "") + "</div>");
  if (!T.n) { P.push("<div class=\"note\">" + esc(T.notes.join(" ")) + "</div></main></body></html>"); return P.join(""); }
  P.push("<div class=\"s\">" + T.n + " live, " + esc(fDate(T.from)) + " sampai " + esc(fDate(T.to)) + ", total " + esc(f1(T.hours)) + " jam</div>");
  T.notes.forEach(x => P.push("<div class=\"note\">" + esc(x) + "</div>"));
  const card = (v, l) => "<div><b>" + esc(v) + "</b><span>" + esc(l) + "</span></div>";
  P.push("<h2>Ringkasan</h2><div class=\"g\">" + card(fN(T.tot.coin), "total koin") + card(fN(T.tot.follows), "total follow baru") + card(fN(T.tot.chats), "total komentar") + card(fN(T.avg.peak), "rata-rata puncak penonton") + card(fN(T.rate.cph), "koin per jam live") + card(f1(T.rate.fph), "follow per jam live") + "</div>");
  if (T.cmp) { P.push("<h2>Live terakhir dibanding " + T.cmp.prevN + " live sebelumnya</h2><div class=\"c\"><table><tr><th>Ukuran</th><th class=\"r\">Live terakhir</th><th class=\"r\">Rata-rata sebelumnya</th><th class=\"r\">Perubahan</th></tr>");
    T.cmp.items.forEach(i => P.push("<tr><td>" + esc(i.label) + "</td><td class=\"r\">" + f1(i.last) + "</td><td class=\"r\">" + f1(i.prev) + "</td><td class=\"r " + (i.pct === null ? "" : i.pct >= 0 ? "up" : "dn") + "\">" + (i.pct === null ? "-" : (i.pct >= 0 ? "naik " : "turun ") + Math.abs(i.pct) + "%") + "</td></tr>")); P.push("</table></div>"); }
  const last = T.lives.slice(-20), lb = last.map(x => fShort(x.start));
  P.push("<h2>Perkembangan per live</h2><div class=\"c\"><b>Puncak penonton</b>" + bars(last.map(x => x.peak), lb, { color: "#ffb400", title: "Puncak penonton per live" }) + "</div><div class=\"c\"><b>Koin per jam live</b>" + bars(last.map(x => x.cph), lb, { color: "#0e8f6f", title: "Koin per jam per live" }) + "</div><div class=\"c\"><b>Follow baru</b>" + bars(last.map(x => x.follows), lb, { color: "#d6457a", title: "Follow baru per live" }) + "</div>");
  P.push("<h2>Kapan penontonmu paling ramai</h2><div class=\"c\"><div class=\"s\">Rata-rata jumlah penonton pada tiap hari dan jam, dari semua live yang tercatat. Kotak kosong = belum pernah live di jam itu.</div><div style=\"overflow-x:auto\"><table class=\"hm\"><tr><th class=\"d\"></th>" + Array.from({ length: 24 }, (_, h) => "<th>" + h + "</th>").join("") + "</tr>");
  const hv = T.heat.flat().filter(Boolean).map(c => c[0]), hmax = Math.max(1, ...hv);
  ORDER.forEach((d, i) => P.push("<tr><th class=\"d\">" + DAYS[d] + "</th>" + T.heat[i].map((c, h) => c ? "<td style=\"background:rgba(14,143,111," + (0.15 + 0.85 * (c[0] / hmax)).toFixed(2) + ")\" title=\"" + esc(DAYS[d] + " " + pad(h) + ".00: rata-rata " + fN(c[0]) + " penonton (" + c[1] + " live)") + "\"></td>" : "<td></td>").join("") + "</tr>"));
  P.push("</table></div></div>");
  if (T.dow.length) { P.push("<h2>Per hari</h2><div class=\"c\"><table><tr><th>Hari</th><th class=\"r\">Rata-rata penonton</th><th class=\"r\">Koin/jam</th><th class=\"r\">Follow/jam</th><th class=\"r\">Live</th></tr>"); T.dow.forEach(x => P.push("<tr><td>" + esc(x.name) + "</td><td class=\"r\">" + fN(x.v) + "</td><td class=\"r\">" + fN(x.cph) + "</td><td class=\"r\">" + f1(x.fph) + "</td><td class=\"r\">" + x.n + "</td></tr>")); P.push("</table></div>"); }
  P.push("<h2>Jadwal efektif (usulan)</h2>");
  if (T.win.length) { P.push("<div class=\"c\"><table><tr><th>Jam live</th><th class=\"r\">Rata-rata penonton</th><th class=\"r\">Koin/jam</th><th class=\"r\">Follow/jam</th><th class=\"r\">Skor</th><th>Keyakinan</th></tr>");
    T.win.forEach(w => P.push("<tr><td><b>" + esc(w.label) + "</b></td><td class=\"r\">" + fN(w.v) + "</td><td class=\"r\">" + fN(w.cph) + "</td><td class=\"r\">" + f1(w.fph) + "</td><td class=\"r\">" + w.score + "</td><td><span class=\"tag " + esc(w.conf) + "\">" + esc(w.conf) + " (" + w.n + " live)</span></td></tr>")); P.push("</table></div>");
    P.push("<h2>Rencana 7 hari ke depan</h2><div class=\"c\"><ul>" + T.plan.map(p => "<li><b>" + esc(p.label) + "</b></li>").join("") + "</ul></div>"); }
  else P.push("<div class=\"note\">Belum ada jam dengan data minimal 1 jam, jadi usulan jadwal belum bisa dibuat.</div>");
  if (T.dur) { P.push("<h2>Durasi dan pola penonton</h2><div class=\"c\"><ul><li>Durasi tengah: " + esc(fDur(T.dur.med * 60000)) + (T.dur.ttp !== null ? ", puncak biasanya sekitar menit ke-" + T.dur.ttp : "") + "</li>" + (T.dur.ret !== null ? "<li>Penonton di sepertiga akhir " + (T.dur.ret >= 0 ? "naik " : "turun ") + Math.abs(T.dur.ret) + "% dibanding sepertiga awal (nilai tengah semua live)</li>" : "") + "</ul>");
    if (T.dur.groups.length > 1) { P.push("<table><tr><th>Durasi live</th><th class=\"r\">Jumlah</th><th class=\"r\">Koin/jam</th><th class=\"r\">Rata-rata penonton</th></tr>"); T.dur.groups.forEach(g => P.push("<tr><td>" + esc(g.lbl) + "</td><td class=\"r\">" + g.n + "</td><td class=\"r\">" + fN(g.cph) + "</td><td class=\"r\">" + fN(g.avg) + "</td></tr>")); P.push("</table>"); } P.push("</div>"); }
  P.push("<h2>Cara membaca</h2><div class=\"s\">Skor jadwal = 50% rata-rata penonton + 30% koin per jam + 20% follow per jam pada jam itu (tiap ukuran dibanding jam terbaik), lalu dikurangi bila datanya baru dari sedikit live. Ini gambaran dari live yang tercatat dan bukan jaminan: jam yang belum pernah kamu coba tidak ikut dinilai, jadi sesekali coba jam baru. Data hanya ada di komputermu.</div></main></body></html>");
  return P.join("");
}

// ---------- data contoh (untuk melihat tampilan tanpa menunggu banyak live) ----------
function sample(now) {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, out = [];
  const plan = [[6, 19, 3, 1.25], [3, 20, 2, 0.8], [0, 14, 2, 0.95], [5, 21, 2.5, 1.0]]; // [hari, jam mulai, durasi jam, kekuatan]
  for (let w = 8; w >= 0; w--) for (const [d, h, dur, pw] of plan) {
    if (rnd() < 0.25) continue;
    const b = new Date(now); b.setHours(h, 0, 0, 0); b.setDate(b.getDate() - ((b.getDay() - d + 7) % 7) - w * 7);
    const start = b.getTime(), end = start + Math.round(dur * 3600000 * (0.85 + rnd() * 0.3)); if (end > now - 1800000) continue;
    const tl = [], base = 55 * pw * (0.8 + rnd() * 0.5); let peak = 0, peakAt = start, sumV = 0, k = 0;
    for (let t = start; t < end; t += 600000) { const x = (t - start) / (end - start), v = Math.round(base * (0.6 + 1.1 * Math.sin(Math.PI * Math.min(1, x * 1.15)) + rnd() * 0.25)); tl.push([Math.round((t - start) / 1000), v]); sumV += v; k++; if (v > peak) { peak = v; peakAt = t; } }
    const hrs = (end - start) / 3600000, coin = Math.round(hrs * 120 * pw * (0.5 + rnd())), follows = Math.round(hrs * 4 * pw * (0.5 + rnd())), chats = Math.round(hrs * 160 * pw * (0.6 + rnd() * 0.6));
    const R = { v: 2, id: "s" + start, user: "contoh", start, end, dur: end - start, peak, peakAt, avg: Math.round(sumV / k), tl, likes: Math.round(chats * 11), coin, gifts: Math.round(coin / 8), hm: 0, follows, shares: Math.round(follows / 3), chats, chatters: Math.round(chats / 4), seen: Math.round(peak * 3) };
    if (out.length % 2) { const bk = [], slc = []; for (let t = Math.floor(start / SL) * SL; t < end; t += SL) slc.push(t); const wt = slc.map(t => 0.5 + rnd()), W = wt.reduce((a, c) => a + c, 0); slc.forEach((t, i) => bk.push([t, Math.round((coin * wt[i]) / W), Math.round((follows * wt[i]) / W), Math.round((chats * wt[i]) / W), 0, 0, 0, 0])); R.bk = bk; }
    out.push(R);
  }
  return out;
}

module.exports = { loadAll, analyze, text, html, sample };
