"use strict";
// Studio: fitur tambahan yang semuanya berjalan di komputer ini (tanpa cloud, tanpa jatah Cloudflare):
// target (goal), voting, antrian mabar, undian, timer/subathon, pesan layar (pengingat, perintah komentar, sapaan),
// dan aturan OBS (putar Media Source saat like/koin/follow/gift/target/timer tercapai).
// Ringan: tidak ada pemindaian berkala. Semua hanya bereaksi pada peristiwa; timer layar dihitung di halaman overlay.
const crypto = require("crypto");

module.exports = function studio(ctx) {
  const { dockAll, log, dir, WebSocket, fs, path } = ctx, F = path.join(dir, "studio.json");
  const s64 = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
  const num = (v, d, a, b) => { v = Number(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, Math.round(v))) : d; };
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d), isO = x => x && typeof x === "object" && !Array.isArray(x), off = v => v === 0 || v === false;

  // ---------- pengaturan (disimpan di studio.json) ----------
  const DEF = () => ({ th: { ac: "#ffc93c", bg: "#0e211e", tx: "#eef3e6", fs: 100, n: "default", sync: 0 }, goal: { on: 0, t: "koin", step: 1000, title: "Target koin", rep: 1, auto: 1 },
    poll: { q: "", o: ["", "", "", "", "", ""] }, queue: { on: 0, kw: "mabar", max: 30 }, draw: { kw: "ikut", names: "", win: 1 }, sub: { sc: 0, sf: 0, ss: 0 },
    msg: { on: 0, every: 5, show: 8, list: [] }, cmds: [], welcome: { on: 0 }, obs: { on: 0, port: 4455, pw: "", hide: 1, max: 60 }, rules: [] });
  const THR = /^(pixel|neon|glass|comic|luxe|minimal)$/; // tema yang dikenal overlay; selain itu = klasik
  function clean(c) {
    const D = DEF(), o = x => (isO(x) ? x : {}); c = o(c);
    const th = o(c.th), g = o(c.goal), p = o(c.poll), q = o(c.queue), dr = o(c.draw), sb = o(c.sub), m = o(c.msg), w = o(c.welcome), ob = o(c.obs);
    return {
      th: { ac: hex(th.ac, D.th.ac), bg: hex(th.bg, D.th.bg), tx: hex(th.tx, D.th.tx), fs: num(th.fs, 100, 60, 200), n: THR.test(th.n) ? th.n : "default", sync: th.sync ? 1 : 0 },
      goal: { on: g.on ? 1 : 0, t: /^(koin|like|follow|share)$/.test(g.t) ? g.t : "koin", step: num(g.step, D.goal.step, 1, 1e9), title: s64(g.title, 40) || D.goal.title, rep: off(g.rep) ? 0 : 1, auto: off(g.auto) ? 0 : 1 },
      poll: { q: s64(p.q, 80), o: [0, 1, 2, 3, 4, 5].map(i => s64((Array.isArray(p.o) ? p.o : [])[i], 30)) },
      queue: { on: q.on ? 1 : 0, kw: s64(q.kw, 20).toLowerCase() || "mabar", max: num(q.max, 30, 1, 200) },
      draw: { kw: s64(dr.kw, 20).toLowerCase() || "ikut", names: String(dr.names || "").slice(0, 6500), win: num(dr.win, 1, 1, 20) },
      sub: { sc: num(sb.sc, 0, 0, 3600), sf: num(sb.sf, 0, 0, 3600), ss: num(sb.ss, 0, 0, 3600) },
      msg: { on: m.on ? 1 : 0, every: num(m.every, 5, 1, 120), show: num(m.show, 8, 3, 60), list: (Array.isArray(m.list) ? m.list : []).slice(0, 10).map(x => s64(x, 140)).filter(Boolean) },
      cmds: (Array.isArray(c.cmds) ? c.cmds : []).slice(0, 15).map(x => ({ k: s64(isO(x) && x.k, 20).toLowerCase(), r: s64(isO(x) && x.r, 140) })).filter(x => x.k && x.r),
      welcome: { on: w.on ? 1 : 0 },
      obs: { on: ob.on ? 1 : 0, port: num(ob.port, 4455, 1, 65535), pw: String(ob.pw || "").slice(0, 200), hide: off(ob.hide) ? 0 : 1, max: num(ob.max, 60, 3, 600) },
      rules: (Array.isArray(c.rules) ? c.rules : []).slice(0, 12).map(r => { r = o(r); return { t: /^(like|coin|follow|gift|goal|timer)$/.test(r.t) ? r.t : "like", v: s64(r.v, 40), src: s64(r.src, 200), scene: s64(r.scene, 200), rep: off(r.rep) ? 0 : 1 }; }) };
  }
  let cfg = DEF();
  let rt = { goal: { cur: 0, n: 0, hit: 0 }, queue: { list: [], cur: "" }, timer: { on: 0, run: 0, endAt: 0, left: 0 } };
  let loaded = false, mig = 0, sd = {}; // sd: peserta undian yang tersimpan
  const baca = f => { const j = JSON.parse(fs.readFileSync(f, "utf8")); if (!isO(j)) throw new Error("isi tidak dikenal"); return j; };
  const ambil = () => { try { return baca(F); } catch (e) { if (e.code === "ENOENT") return null;
    try { fs.renameSync(F, F + ".rusak"); } catch (x) {}
    try { const j = baca(F + ".bak"); fs.copyFileSync(F + ".bak", F); log("studio.json rusak, dipulihkan dari cadangan."); return j; } catch (x) { log("studio.json rusak dan cadangan tidak ada: " + e.message); return null; } } };
  try { const j = ambil(); if (j) { cfg = clean(j.cfg); const r = isO(j.rt) ? j.rt : {}, g = isO(r.goal) ? r.goal : {}, q = isO(r.queue) ? r.queue : {}, t = isO(r.timer) ? r.timer : {};
    sd = isO(r.draw) ? r.draw : {};
    rt.goal = { cur: num(g.cur, 0, 0, 1e12), n: num(g.n, 0, 0, 1e9), hit: g.hit ? 1 : 0 };
    rt.queue = { list: (Array.isArray(q.list) ? q.list : []).slice(0, 200).filter(isO).map(x => ({ id: s64(x.id, 60), n: s64(x.n, 30) })), cur: s64(q.cur, 30) };
    rt.timer = { on: t.on ? 1 : 0, run: t.run ? 1 : 0, endAt: num(t.endAt, 0, 0, 9e15), left: num(t.left, 0, 0, 9e8) };
    if (rt.timer.run && rt.timer.endAt <= Date.now()) rt.timer = { on: 1, run: 0, endAt: 0, left: 0 }; // sudah habis saat program mati: tampil selesai, tidak memicu aturan OBS
    loaded = true; } } catch (e) {}
  if (!loaded && ctx.legacy) { // pengaturan OBS lama (prefs.json) dipindah ke aturan baru
    try { const o = JSON.parse(ctx.legacy); if (isO(o)) cfg = clean({ obs: { on: o.on, port: o.port, pw: o.pw, hide: o.hide, max: o.max }, rules: o.src ? [{ t: "like", v: String(o.step || 10000), src: o.src, scene: o.scene, rep: o.rep }] : [] }); mig = 1; } catch (e) {}
  }
  let sT = 0, drop = ctx.dropLegacy; const save = () => { if (sT) return; sT = setTimeout(() => { sT = 0; const tmp = F + ".tmp"; try { try { fs.copyFileSync(F, F + ".bak"); } catch (e) {} fs.writeFileSync(tmp, JSON.stringify({ cfg, rt: { ...rt, draw: { open: draw.open, show: draw.show, m: [...draw.m], won: [...draw.won] } } })); fs.renameSync(tmp, F); if (drop) { drop(); drop = null; } } catch (e) { log("Gagal menyimpan studio.json: " + e.message); } }, 1500); };
  if (mig) save(); // hasil migrasi disimpan; sisa lama dihapus setelah studio.json tertulis
  if (loaded && drop) { drop(); drop = null; } // studio.json sudah ada: sisa pengaturan OBS lama (termasuk password) di prefs.json dihapus

  // ---------- keadaan sementara (tidak disimpan) ----------
  const poll = { show: 0, open: 0, q: "", o: [], v: new Map() };
  const draw = { open: 0, show: 0, m: new Map(), won: new Set(), last: null };
  draw.open = sd.open ? 1 : 0; draw.show = sd.show ? 1 : 0; // peserta tidak hilang kalau program ditutup
  (Array.isArray(sd.m) ? sd.m : []).slice(0, 5000).forEach(x => { if (Array.isArray(x)) draw.m.set(s64(x[0], 60), s64(x[1], 30)); });
  (Array.isArray(sd.won) ? sd.won : []).slice(0, 10000).forEach(x => draw.won.add(s64(x, 62)));
  let live = 0, tc = 0; const cb = new Map(), cd = new Map(); // tc: koin sejak Mulai; cb: kelipatan terakhir tiap aturan; cd: jeda perintah

  // ---------- keadaan yang dilihat Dock dan overlay ----------
  const target = () => cfg.goal.step * (rt.goal.n + 1);
  const PUB = {
    goal: () => ({ on: cfg.goal.on, title: cfg.goal.title, t: cfg.goal.t, cur: rt.goal.cur, target: target(), prev: cfg.goal.step * rt.goal.n, hit: rt.goal.hit }),
    poll: () => ({ show: poll.show, open: poll.open, q: poll.q, o: poll.o.map(x => ({ t: x.t, n: x.n })), tot: poll.o.reduce((a, x) => a + x.n, 0) }),
    queue: () => ({ on: cfg.queue.on, kw: cfg.queue.kw, cur: rt.queue.cur, list: rt.queue.list.map(x => x.n), n: rt.queue.list.length }),
    timer: () => ({ ...rt.timer, now: Date.now() }),
    draw: () => ({ open: draw.open, n: entrants().size, kw: cfg.draw.kw, last: draw.last, show: draw.show, list: draw.show ? [...entrants().values()].slice(0, 600) : [] }) };
  const ow = new Set();
  const emit = (k, d) => { const o = { t: "w", k, d }, m = JSON.stringify(o); ow.forEach(s => s.readyState === 1 && s.send(m)); dockAll(o); };
  const push = k => emit(k, PUB[k]()); let pT = 0;
  const pushPoll = () => { if (!pT) pT = setTimeout(() => { pT = 0; push("poll"); }, 250); }; // suara masuk digabung supaya tidak membanjiri
  let dT = 0; const pushDraw = () => { save(); if (!dT) dT = setTimeout(() => { dT = 0; push("draw"); }, 250); }; // peserta baru digabung supaya laptop tetap ringan
  const full = () => ({ th: cfg.th, goal: PUB.goal(), poll: PUB.poll(), queue: PUB.queue(), timer: PUB.timer(), draw: PUB.draw() });
  const banner = (text, kind, secs) => { if (text) emit("banner", { text: s64(text, 160), kind: kind || "msg", secs: secs || cfg.msg.show, id: Date.now() }); };
  const note = text => dockAll({ t: "msg", text }); // satu baris info di Dock

  // ---------- OBS (OBS WebSocket v5, bawaan OBS 28 ke atas) ----------
  let obsW = null, obsReady = false, obsSt = "", obsT = 0, obsId = 0, obsBusy = false, obsAT = 0; const obsReq = new Map(), obsEnd = new Map(), oq = [];
  const obsStat = t => { if (t !== obsSt) { obsSt = t; emit("obs", { st: t }); } };
  const obsErr = m => { log("OBS: " + m); emit("obs", { st: obsSt, err: m }); };
  function obsClose() { clearTimeout(obsT); obsT = 0; const w = obsW; obsW = null; obsReady = false; if (w) { w.removeAllListeners(); w.on("error", () => {}); try { w.close(); } catch (e) {} } obsReq.forEach(r => r.rej(new Error("putus"))); obsReq.clear(); }
  function obsConnect() {
    obsClose(); const O = cfg.obs; if (!O.on) { obsStat("Nonaktif"); return; }
    obsStat("Menyambung ke OBS...");
    const w = new WebSocket("ws://127.0.0.1:" + O.port); obsW = w;
    const retry = why => { if (obsW !== w) return; obsClose(); obsStat(why); obsT = setTimeout(obsConnect, 8000); };
    w.on("error", e => retry(e.code === "ECONNREFUSED" ? "OBS belum jalan, atau WebSocket belum diaktifkan (port " + O.port + ")" : "Gagal tersambung: " + e.message));
    w.on("close", c => retry(c === 4009 ? "Password OBS WebSocket salah" : "Terputus dari OBS"));
    w.on("message", m => { let j; try { j = JSON.parse(m); } catch (e) { return; } const d = j.d || {};
      if (j.op === 0) { const id = { rpcVersion: 1, eventSubscriptions: 256 }, a = d.authentication; // 256 = kejadian media (tahu kapan video selesai)
        if (a) { if (!O.pw) { retry("OBS meminta password: isi password OBS WebSocket"); return; }
          const sec = crypto.createHash("sha256").update(O.pw + a.salt).digest("base64"); id.authentication = crypto.createHash("sha256").update(sec + a.challenge).digest("base64"); }
        w.send(JSON.stringify({ op: 1, d: id })); }
      else if (j.op === 2) { obsReady = true; obsStat("Tersambung ke OBS"); log("OBS tersambung"); runQ(); }
      else if (j.op === 5 && d.eventType === "MediaInputPlaybackEnded") { const f = obsEnd.get(d.eventData && d.eventData.inputName); if (f) f(); }
      else if (j.op === 7) { const r = obsReq.get(d.requestId); if (!r) return; obsReq.delete(d.requestId); const st = d.requestStatus || {}; if (st.result) r.res(d.responseData || {}); else r.rej(new Error(st.comment || "ditolak OBS")); } });
  }
  const obsCall = (type, data) => new Promise((res, rej) => { if (!obsReady || !obsW) return rej(new Error("OBS belum tersambung")); const id = String(++obsId);
    const t = setTimeout(() => { obsReq.delete(id); rej(new Error("OBS tidak menjawab")); }, 5000);
    obsReq.set(id, { res: v => { clearTimeout(t); res(v); }, rej: e => { clearTimeout(t); rej(e); } });
    obsW.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: id, requestData: data } })); });
  async function play(job) {
    const O = cfg.obs; let step = "membaca scene OBS", sc = job.scene, id = 0, was = true;
    try {
      if (!obsReady) throw new Error("OBS belum tersambung");
      if (!sc) sc = (await obsCall("GetCurrentProgramScene")).currentProgramSceneName;
      step = "mencari sumber"; id = (await obsCall("GetSceneItemId", { sceneName: sc, sourceName: job.src })).sceneItemId;
      step = "menampilkan sumber"; was = (await obsCall("GetSceneItemEnabled", { sceneName: sc, sceneItemId: id })).sceneItemEnabled;
      if (!was) { await obsCall("SetSceneItemEnabled", { sceneName: sc, sceneItemId: id, sceneItemEnabled: true }); await new Promise(r => setTimeout(r, 300)); }
      step = "memutar media"; await obsCall("TriggerMediaInputAction", { inputName: job.src, mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART" });
      log("OBS memutar \"" + job.src + "\" (" + job.why + ")"); emit("obs", { st: obsSt, fired: job.why });
      if (O.hide && !was) { // tunggu video selesai (atau batas waktu), lalu sembunyikan lagi
        await new Promise(r => { const f = () => { clearTimeout(tm); obsEnd.delete(job.src); r(); }, tm = setTimeout(f, O.max * 1000); obsEnd.set(job.src, f); });
        step = "menyembunyikan sumber"; await obsCall("SetSceneItemEnabled", { sceneName: sc, sceneItemId: id, sceneItemEnabled: false }); }
    } catch (e) { obsErr(step === "mencari sumber" ? "Sumber \"" + job.src + "\" tidak ada di scene \"" + sc + "\". Cek nama (huruf besar/kecil harus sama)" : "Gagal " + step + ": " + e.message); }
  }
  async function runQ() { if (obsBusy) return; obsBusy = true; try { while (oq.length && obsReady) await play(oq.shift()); } finally { obsBusy = false; } } // antre satu per satu
  function fire(r, why, test) {
    if (!cfg.obs.on) { if (test) obsErr("Centang \"Aktif\" di bagian OBS dulu"); return; }
    if (!r.src) { if (test) obsErr("Isi nama Media Source pada aturan ini"); return; }
    if (oq.length >= 6) return; oq.push({ src: r.src, scene: r.scene, why }); runQ();
  }
  const rules = (t, f) => cfg.rules.forEach((r, i) => { if (r.t === t) f(r, i); });
  const N = n => Number(n).toLocaleString("id-ID");
  function cross(key, total, step, rep, unk) { // true kalau baru melewati kelipatan berikutnya. unk = hitungan awal tidak diketahui (like): pertama kali hanya jadi patokan
    const m = Math.floor(total / step); let b = cb.get(key);
    if (b === undefined) { b = unk ? m : 0; cb.set(key, b); if (unk) return false; }
    if (m > b) { cb.set(key, m); return rep || m === 1; }
    if (m < b && total < b * step - Math.ceil(step * 0.05)) cb.set(key, m); // hitungan turun jauh: live baru
    return false;
  }

  // ---------- target (goal) ----------
  function goalAdd(v) {
    const g = rt.goal; if (!cfg.goal.on || !(v > 0)) return;
    g.cur += v;
    if (!g.hit && g.cur >= target()) { // tercapai
      if (cfg.goal.rep) g.n = Math.floor(g.cur / cfg.goal.step); else g.hit = 1;
      emit("goalhit", { title: cfg.goal.title, cur: g.cur }); note("Target tercapai: " + cfg.goal.title); rules("goal", r => fire(r, "target tercapai"));
    }
    push("goal"); save();
  }
  const goalFor = (t, v) => { if (cfg.goal.t === t) goalAdd(v); };

  // ---------- timer dan subathon ----------
  let tt = 0;
  function tArm() { clearTimeout(tt); tt = 0; const t = rt.timer; if (!(t.on && t.run)) return; tt = setTimeout(tDone, Math.min(2e9, Math.max(0, t.endAt - Date.now()) + 50)); }
  function tDone() { const t = rt.timer; if (Date.now() < t.endAt - 20) { tArm(); return; } t.run = 0; t.left = 0; push("timer"); save(); note("Timer selesai"); rules("timer", r => fire(r, "timer habis")); }
  function tAdd(sec) { const t = rt.timer; if (!sec || !t.on || !(t.run || t.left > 0)) return; if (t.run) t.endAt = Math.max(Date.now(), t.endAt + sec * 1000); else t.left = Math.max(0, t.left + sec * 1000); tArm(); push("timer"); save(); }
  function timer(a, j) {
    const t = rt.timer;
    if (a === "start") { const s = num(j.sec, 0, 1, 360000); rt.timer = { on: 1, run: 1, endAt: Date.now() + s * 1000, left: 0 }; }
    else if (a === "pause") { if (t.on && t.run) { t.left = Math.max(0, t.endAt - Date.now()); t.run = 0; } }
    else if (a === "resume") { if (t.on && !t.run && t.left > 0) { t.endAt = Date.now() + t.left; t.left = 0; t.run = 1; } }
    else if (a === "add") tAdd(num(j.sec, 0, -360000, 360000));
    else if (a === "reset") rt.timer = { on: 0, run: 0, endAt: 0, left: 0 };
    tArm(); push("timer"); save();
  }

  // ---------- antrian mabar ----------
  const qDone = () => { push("queue"); save(); };
  function qAdd(id, n) { const q = rt.queue; if (!id || q.list.length >= cfg.queue.max || q.list.some(x => x.id === id)) return; q.list.push({ id: s64(id, 60), n: s64(n, 30) || "?" }); qDone(); }
  function queue(a, j) {
    const q = rt.queue;
    if (a === "next") { const x = q.list.shift(); q.cur = x ? x.n : ""; }
    else if (a === "done") q.cur = "";
    else if (a === "rm") q.list.splice(num(j.i, -1, -1, 1e4), 1);
    else if (a === "up") { const i = num(j.i, 0, 0, 1e4); if (i > 0 && i < q.list.length) { const x = q.list[i]; q.list[i] = q.list[i - 1]; q.list[i - 1] = x; } }
    else if (a === "clear") { q.list = []; q.cur = ""; }
    else if (a === "add") { const n = s64(j.n, 30); if (n && q.list.length < cfg.queue.max) q.list.push({ id: "m:" + n.toLowerCase(), n }); }
    qDone();
  }

  // ---------- voting ----------
  function pollCmd(a) {
    if (a === "start") { const o = cfg.poll.o.filter(Boolean); if (o.length < 2) { note("Isi pertanyaan dan minimal 2 pilihan voting dulu"); return; }
      poll.show = 1; poll.open = 1; poll.q = cfg.poll.q || "Voting"; poll.o = o.map(t => ({ t, n: 0 })); poll.v.clear(); }
    else if (a === "stop") poll.open = 0;
    else if (a === "clear") { poll.show = 0; poll.open = 0; poll.v.clear(); poll.o.forEach(x => { x.n = 0; }); }
    push("poll");
  }

  // ---------- undian ----------
  const nk = n => String(n).trim().replace(/^@+/, "").toLowerCase(); // nama disamakan: huruf besar/kecil dan "@" diabaikan
  function entrants() { // peserta dari komentar + nama yang diketik manual di Dock (nama sama dihitung sekali)
    const all = new Map(draw.m), seen = new Set([...draw.m.values()].map(nk));
    cfg.draw.names.split(/[\n,]/).map(x => s64(x, 30)).forEach(n => { const k = nk(n); if (k && !seen.has(k) && all.size < 5000) { seen.add(k); all.set("m:" + k, n); } });
    return all;
  }
  function drawCmd(a) {
    if (a === "open") { draw.open = 1; draw.show = 1; draw.m.clear(); draw.last = null; emit("win", null); }
    else if (a === "close") draw.open = 0;
    else if (a === "reset") { draw.open = 0; draw.show = 0; draw.m.clear(); draw.won.clear(); draw.last = null; emit("win", null); }
    else if (a === "clear") { draw.show = 0; draw.last = null; emit("win", null); }
    else if (a === "pick") {
      const all = entrants(), pool = [...all].filter(([id, n]) => !draw.won.has(id) && !draw.won.has("m:" + nk(n)));
      if (!pool.length) { note(all.size ? "Semua peserta sudah pernah menang. Tekan Reset untuk mengulang" : "Belum ada peserta undian"); return; }
      const names = pool.map(x => x[1]), list = [];
      while (list.length < cfg.draw.win && pool.length) { const [[id, n]] = pool.splice(crypto.randomInt(pool.length), 1); draw.won.add(id); draw.won.add("m:" + nk(n)); list.push(n); }
      if (list.length < cfg.draw.win) note("Peserta yang belum menang hanya " + list.length + " orang, semuanya terpilih");
      const roll = []; for (let i = 0; i < 16; i++) roll.push(names[crypto.randomInt(names.length)]); roll.push(list[0]);
      draw.last = { n: list.join(", "), list, roll, id: Date.now() }; emit("win", draw.last);
    }
    push("draw"); save();
  }

  // ---------- pesan layar: pengingat, perintah komentar, sapaan ----------
  let mi = 0, mT = 0;
  function msgArm() { clearInterval(mT); mT = 0; if (!(cfg.msg.on && cfg.msg.list.length)) return;
    let last = Date.now(); mT = setInterval(() => { if (!ctx.on() || Date.now() - last < cfg.msg.every * 60000 - 500) return; last = Date.now(); banner(cfg.msg.list[mi++ % cfg.msg.list.length], "msg"); }, 30000); }
  function command(lm) { const w = lm.split(/\s+/)[0], c = cfg.cmds.find(x => x.k === w); if (!c) return; const n = Date.now(); if (n - (cd.get(w) || 0) < 20000) return; cd.set(w, n); banner(c.r, "cmd"); }

  // ---------- pintu masuk peristiwa dari listener ----------
  function chat(o, x) { // true = komentar ini hanya suara voting/antrian/undian: tidak dikirim ke overlay chat dan tidak dibacakan
    const m = String(o.m || "").trim(); if (!m) return false; const lm = m.toLowerCase(), uid = (x && x.uid) || "n:" + o.u; // tanpa ID, dikenali dari nama
    if (poll.open && /^[1-6]$/.test(m) && +m <= poll.o.length) { const i = +m - 1, old = poll.v.get(uid); if (old !== i) { if (old !== undefined) poll.o[old].n--; poll.v.set(uid, i); poll.o[i].n++; pushPoll(); } return true; }
    const kw = k => lm === k || lm.startsWith(k + " ");
    if (cfg.queue.on && kw(cfg.queue.kw)) { qAdd(uid, o.u); return true; }
    if (draw.open && kw(cfg.draw.kw)) { if (draw.m.size < 5000 && !draw.m.has(uid)) { draw.m.set(uid, s64(o.u, 30)); pushDraw(); } return true; }
    if (cfg.cmds.length && lm.charCodeAt(0) < 128) command(lm);
    return false;
  }
  function evt(o, x) {
    const k = o.k;
    if (k === "chat") return chat(o, x);
    else if (k === "gift" || k === "heartme") {
      const c = o.c || 0; goalFor("koin", c); if (c > 0) { tAdd(cfg.sub.sc * c / 100); tc += c; rules("coin", (r, i) => { const s = +r.v; if (s > 0 && cross("c" + i, tc, s, r.rep, false)) fire(r, N(Math.floor(tc / s) * s) + " koin"); }); }
      if (k === "gift") rules("gift", r => { if (r.v && String(o.g || "").toLowerCase().includes(r.v.toLowerCase())) fire(r, "gift " + o.g); });
    }
    else if (k === "follow") { goalFor("follow", 1); tAdd(cfg.sub.sf); fc++; rules("follow", (r, i) => { const s = +r.v; if (s > 0 && cross("f" + i, fc, s, r.rep, false)) fire(r, N(Math.floor(fc / s) * s) + " follow"); }); }
    else if (k === "share") { goalFor("share", 1); tAdd(cfg.sub.ss); }
    else if (k === "joinhl" && cfg.welcome.on) banner("Selamat datang, " + (o.md ? "moderator " : "anggota fan club ") + o.u + "!", "welcome", 6);
    return false;
  }
  let fc = 0;
  function like(n, total) {
    goalFor("like", n);
    rules("like", (r, i) => { const s = +r.v; if (s > 0 && cross("l" + i, total, s, r.rep, true)) fire(r, "like " + N(Math.floor(total / s) * s)); });
  }

  // ---------- perintah dari Dock ----------
  let adm = null; // tema alert dari /admin (dikirim cloud saat listener tersambung dan tiap admin disimpan)
  function follow() { // kalau "Ikuti tema dari admin" aktif, tema dan warna Studio disamakan dengan alert di admin; true = ada yang berubah
    if (!cfg.th.sync || !adm) return false;
    const t = cfg.th, n = { ...t, n: THR.test(adm.n) ? adm.n : "default", bg: hex(adm.bg, t.bg), tx: hex(adm.tx, t.tx), ac: hex(adm.ac, t.ac) };
    if (n.n === t.n && n.bg === t.bg && n.tx === t.tx && n.ac === t.ac) return false;
    cfg.th = n; return true;
  }
  function setCfg(c) {
    const old = cfg; cfg = clean(c); follow();
    if (JSON.stringify(old.obs) !== JSON.stringify(cfg.obs)) { clearTimeout(obsAT); obsAT = setTimeout(obsConnect, 500); }
    if (JSON.stringify(old.rules) !== JSON.stringify(cfg.rules)) cb.clear();
    if (JSON.stringify(old.msg) !== JSON.stringify(cfg.msg)) msgArm();
    if (old.goal.step !== cfg.goal.step || old.goal.t !== cfg.goal.t) { rt.goal.n = cfg.goal.rep ? Math.floor(rt.goal.cur / cfg.goal.step) : 0; rt.goal.hit = 0; }
    emit("th", cfg.th); push("goal"); push("queue"); push("draw"); save();
  }
  function msg(j) {
    if (j.cmd === "scfg") { setCfg(j.cfg); return; }
    const a = String(j.a || ""), [g, f] = a.split(".");
    if (g === "goal") { if (f === "reset") rt.goal = { cur: 0, n: 0, hit: 0 }; else if (f === "add") goalAdd(num(j.v, 0, -1e9, 1e9)); push("goal"); save(); }
    else if (g === "poll") pollCmd(f);
    else if (g === "q") queue(f, j);
    else if (g === "draw") drawCmd(f);
    else if (g === "win" && f === "clear") drawCmd("clear");
    else if (g === "timer") timer(f, j);
    else if (g === "rule" && f === "test") { const r = cfg.rules[num(j.i, -1, -1, 99)]; if (r) fire(r, "tes", true); }
    else if (g === "msg" && f === "test") banner(cfg.msg.list[0] || "Ini contoh pesan di layar", "msg");
    else if (g === "moment") { const m = ctx.moment(); if (m) note("⭐ Momen ke-" + m.n + " ditandai (" + m.at + ")"); else note("Momen hanya bisa ditandai saat live berjalan"); }
  }

  // ---------- server: halaman overlay dan WebSocket overlay ----------
  const wsw = new WebSocket.Server({ noServer: true, maxPayload: 1024, verifyClient: i => /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(i.origin || "") });
  wsw.on("connection", s => { ow.add(s); s.on("close", () => ow.delete(s)); s.on("error", () => {}); s.send(JSON.stringify({ t: "h", s: full(), win: draw.last, obs: obsSt })); });
  const PAGES = /^\/o\/(goal|poll|queue|timer|banner|winner)\/?(\?.*)?$/;
  const FONT = /^\/o\/fonts\/(lilita-one|press-start-2p)\.woff2$/;
  function http(rq, rs) {
    const fm = FONT.exec(rq.url || ""); // font tema Pixel/Komik (hanya dari komputer ini)
    if (fm && /^(127\.0\.0\.1|localhost):\d+$/.test(rq.headers.host || "")) { fs.readFile(path.join(dir, "overlay", "fonts", fm[1] + ".woff2"), (e, b) => { if (e) { rs.writeHead(404); rs.end(); return; } rs.writeHead(200, { "Content-Type": "font/woff2", "Cache-Control": "max-age=86400" }); rs.end(b); }); return true; }
    if (!PAGES.test(rq.url || "") || !/^(127\.0\.0\.1|localhost):\d+$/.test(rq.headers.host || "")) return false;
    fs.readFile(path.join(dir, "overlay", "widget.html"), (e, b) => { if (e) { rs.writeHead(404); rs.end("overlay/widget.html tidak ada"); return; } rs.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); rs.end(b); });
    return true;
  }
  return {
    klien: () => ow.size, http, upgrade: (rq, sk, hd) => wsw.handleUpgrade(rq, sk, hd, w => wsw.emit("connection", w, rq)),
    hello: () => ({ cfg, s: full(), obs: obsSt, win: draw.last, queueFull: rt.queue.list.map(x => x.n) }),
    evt: (o, x) => { try { return evt(o, x); } catch (e) { log("Studio error: " + e.message); return false; } },
    like: (n, total) => { try { like(n, total); } catch (e) { log("Studio error: " + e.message); } },
    live(fresh) { cb.clear(); tc = 0; fc = 0; // dipanggil saat tombol Mulai ditekan; fresh = live sebelumnya sudah lama (bukan sambung ulang)
      if (fresh && cfg.goal.on && cfg.goal.auto && rt.goal.cur > 0) { rt.goal = { cur: 0, n: 0, hit: 0 }; push("goal"); save(); note("Target di-reset karena ini live baru"); } },
    theme: a => { try { adm = isO(a) ? a : null; if (follow()) { emit("th", cfg.th); save(); } } catch (e) { log("Studio error: " + e.message); } },
    msg: j => { try { msg(j); } catch (e) { log("Studio error: " + e.message); } },
    start() { obsConnect(); msgArm(); tArm(); } };
};
