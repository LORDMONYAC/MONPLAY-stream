// Pendengar chat YouTube Live (tanpa API key, tanpa login). Memakai library youtube-chat yang membaca chat dari halaman live YouTube.
// Modul ini hanya menyederhanakan data YouTube lalu memanggil listener.js lewat onChat / onSuper / onState. Ringan: satu permintaan tiap 3 detik.
// Terbatas: YouTube tidak mengirim kabar like, follow (subscribe), share, atau jumlah penonton lewat chat, jadi itu hanya ada di TikTok.

// perkiraan nilai rupiah per 1 satuan mata uang Super Chat (bisa ditimpa di config.json: "ytKurs": { "USD": 16000 })
const KURS = { IDR: 1, USD: 16500, EUR: 19000, GBP: 22000, AUD: 10800, CAD: 12000, NZD: 9800, SGD: 12800, MYR: 3700, JPY: 108, KRW: 12, INR: 195, PHP: 285, THB: 480, HKD: 2100, VND: 0.65, BRL: 3000 };
const SYM = [["US$", "USD"], ["CA$", "CAD"], ["NZ$", "NZD"], ["HK$", "HKD"], ["A$", "AUD"], ["S$", "SGD"], ["R$", "BRL"], ["Rp", "IDR"], ["RM", "MYR"], ["$", "USD"], ["€", "EUR"], ["£", "GBP"], ["¥", "JPY"], ["￥", "JPY"], ["₩", "KRW"], ["₹", "INR"], ["₱", "PHP"], ["฿", "THB"], ["₫", "VND"]];

function toNum(t) { // "50.000" (Indonesia), "5.00", "1,000.50", "2,00" semuanya dibaca benar
  t = String(t || "").replace(/[.,]+$/, ""); if (!t) return 0;
  const hasD = t.includes("."), hasC = t.includes(",");
  if (hasD && hasC) { const dec = t.lastIndexOf(".") > t.lastIndexOf(",") ? "." : ",", th = dec === "." ? "," : "."; return parseFloat(t.split(th).join("").replace(dec, ".")) || 0; }
  const sep = hasD ? "." : hasC ? "," : ""; if (!sep) return parseFloat(t) || 0;
  const p = t.split(sep); if (p.length > 2) return parseFloat(p.join("")) || 0;
  return (p[1].length === 3 ? parseFloat(p.join("")) : parseFloat(p[0] + "." + p[1])) || 0; // 3 angka setelah pemisah = ribuan
}
function parseAmount(s) { // "Rp50.000" -> { cur: "IDR", amount: 50000 }
  s = String(s || "").trim(); let cur = "";
  const m = s.match(/\b[A-Z]{3}\b/); if (m && KURS[m[0]] !== undefined) cur = m[0];
  if (!cur) for (const [sy, cd] of SYM) if (s.includes(sy)) { cur = cd; break; }
  const n = (s.match(/\d[\d.,\s\u00a0]*/) || [""])[0].replace(/[\s\u00a0]/g, "");
  return { cur, amount: toNum(n) };
}
function rupiahOf(s, kurs) { // nilai Super Chat dalam rupiah (angka asli, tanpa dibulatkan ke koin)
  const a = parseAmount(s), k = (kurs && Number(kurs[a.cur])) || KURS[a.cur] || 1;
  return Math.max(0, Math.round(a.amount * k));
}
function koinOf(s, rate, kurs) { // setara berapa "koin" untuk papan top gift, target, dan rekap (rate = rupiah per koin)
  return Math.max(1, Math.round(rupiahOf(s, kurs) / (rate > 0 ? rate : 100)));
}
function parseSource(x) { // link live, link kanal, @nama, id kanal (UC...), atau id video 11 huruf
  x = String(x || "").trim(); if (!x) return null; let m;
  if ((m = x.match(/(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|live\/|embed\/)|youtu\.be\/|studio\.youtube\.com\/video\/)([\w-]{11})/i))) return { liveId: m[1] };
  if ((m = x.match(/youtube\.com\/channel\/(UC[\w-]{22})/i))) return { channelId: m[1] };
  if ((m = x.match(/youtube\.com\/(@[\w.\-]{3,30})/i))) return { handle: m[1] };
  if (/^@[\w.\-]{3,30}$/.test(x)) return { handle: x };
  if (/^UC[\w-]{22}$/.test(x)) return { channelId: x };
  if (/^[\w-]{11}$/.test(x)) return { liveId: x };
  return null;
}
const https = u => (u && typeof u.url === "string" && u.url.startsWith("https://") && u.url.length < 400 ? u.url : "");
function norm(it, rate, kurs) { // satu pesan YouTube -> bentuk sederhana
  const text = (Array.isArray(it.message) ? it.message : []).map(p => (p && p.text !== undefined ? p.text : p && !p.isCustomEmoji ? p.emojiText || "" : "")).join("").replace(/\s+/g, " ").trim();
  const a = it.author || {}, uid = String(a.channelId || "").slice(0, 30), name = String(a.name || "").slice(0, 30) || "?";
  const n = { id: String(it.id || (uid + "|" + text)).slice(0, 80), uid: uid || name, name, avatar: https(a.thumbnail), text, owner: !!it.isOwner, mod: !!it.isModerator, member: !!it.isMembership };
  if (it.superchat) { const sticker = https(it.superchat.sticker), amt = String(it.superchat.amount || "").trim(); n.sup = { label: ((sticker ? "Super Sticker " : "Super Chat ") + amt).trim().slice(0, 30), koin: koinOf(amt, rate, kurs), rp: rupiahOf(amt, kurs), sticker }; }
  return n;
}

// ---- jumlah penonton YouTube: chat tidak membawa angka ini, jadi dibaca terpisah dari endpoint metadata live (1 permintaan kecil tiap 30 detik) ----
function findViews(o, d) { // cari videoViewCountRenderer di dalam jawaban (kedalaman dibatasi supaya murah dan aman)
  if (!o || typeof o !== "object" || d > 7) return -1;
  if (o.videoViewCountRenderer) {
    const r = o.videoViewCountRenderer; if (r.isLive === false) return -1; // live sudah selesai: angkanya total tontonan, bukan yang sedang menonton
    const raw = r.originalViewCount; if (raw !== undefined && /^\d{1,9}$/.test(String(raw))) return +raw;
    const vc = r.viewCount || {}, t = vc.simpleText || (Array.isArray(vc.runs) ? vc.runs.map(x => (x && x.text) || "").join("") : "");
    const m = String(t).match(/^\s*([\d.,]+)/); return m ? Math.round(toNum(m[1])) : -1;
  }
  for (const k of Object.keys(o)) { const v = findViews(o[k], d + 1); if (v >= 0) return v; }
  return -1;
}
async function fetchViewers(id) { // -1 = tidak diketahui
  if (typeof fetch !== "function") return -1;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch("https://www.youtube.com/youtubei/v1/updated_metadata?prettyPrint=false", { method: "POST", signal: ac.signal, headers: { "content-type": "application/json", "accept-language": "en" }, body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "en" } }, videoId: id }) });
    if (!r.ok) return -1;
    return findViews(await r.json(), 0);
  } catch (e) { return -1; } finally { clearTimeout(t); }
}

module.exports = ({ log, rate, kurs, interval = 3000, onChat, onSuper, onState, onViewers }) => {
  let vTimer = null, vBusy = false, vMiss = 0;
  const stopV = () => { clearInterval(vTimer); vTimer = null; vBusy = false; vMiss = 0; try { if (onViewers) onViewers(-1); } catch (e) {} };
  const startV = id => { // satu pembaca saja; berhenti sendiri kalau live putus/berhenti. Kalau 5x gagal beruntun, jeda jadi 2 menit; berhasil lagi = kembali 30 detik
    clearInterval(vTimer); if (!onViewers || !/^[\w-]{11}$/.test(String(id || ""))) return; vMiss = 0; let slow = false;
    const every = ms => { clearInterval(vTimer); vTimer = setInterval(tick, ms); };
    const tick = async () => {
      if (vBusy) return; vBusy = true;
      try {
        const n = await fetchViewers(id); if (!vTimer) return; const was = vMiss; vMiss = n < 0 ? vMiss + 1 : 0; onViewers(n);
        if (vMiss === 5) log("YouTube: jumlah penonton belum bisa dibaca (5x gagal). Chat dan Super Chat tetap jalan; mencoba lagi tiap 2 menit. Kalau terus begini, format YouTube mungkin berubah.");
        else if (was >= 5 && vMiss === 0) log("YouTube: jumlah penonton terbaca lagi");
        if (vMiss >= 5 && !slow) { slow = true; every(120000); } else if (vMiss === 0 && slow) { slow = false; every(30000); }
      } catch (e) {} finally { vBusy = false; }
    };
    every(30000); tick();
  };
  let want = false, lc = null, timer = null, st = "stopped", src = null, fails = 0, errT = [], started = false, lastErr = "", warned = 0;
  const set = (s, why) => { st = s; try { onState(s, why || ""); } catch (e) {} };
  const why = m => /finished live/i.test(m) ? "live sudah selesai" : /not found/i.test(m) ? "belum ada live di YouTube (pastikan sudah mulai live)" : /ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|network|timeout/i.test(m) ? "tidak bisa membuka YouTube (cek internet)" : m.slice(0, 60);
  function retry(c, ms, w) {
    if (lc !== c) return; lc = null; stopV(); try { c.stop("retry"); } catch (e) {}
    if (!want) { set("stopped"); return; }
    set("retry", w); timer = setTimeout(connect, Math.min(60000, ms + 5000 * fails++)); // makin sering gagal, makin lama jedanya (maks 60 detik)
  }
  function connect() {
    if (!want || lc || !src) return;
    let LiveChat; try { ({ LiveChat } = require("youtube-chat")); } catch (e) { want = false; set("stopped", "komponen YouTube belum terpasang"); log("YouTube: komponen belum terpasang. Tutup aplikasi lalu jalankan mulai-alert.bat lagi (akan memasang otomatis)."); return; }
    const c = lc = new LiveChat(src, interval); started = false; errT = []; lastErr = ""; set("connecting");
    c.on("start", id => { if (lc !== c) return; started = true; fails = 0; warned = 0; log("Terhubung ke chat YouTube (video " + id + ")"); set("live"); startV(id); });
    c.on("chat", it => { if (lc !== c) return; try { const n = norm(it, rate, kurs); if (n.sup) onSuper(n); else if (n.text) onChat(n); } catch (e) { log("YouTube: " + e.message); } });
    c.on("error", e => {
      if (lc !== c) return; const m = String((e && e.message) || e);
      if (!started) { lastErr = m; return; } // gagal saat mulai: ditangani di bawah
      const n = Date.now(); errT.push(n); errT = errT.filter(t => n - t < 40000);
      if (errT.length >= 10) { log("Chat YouTube terputus (" + why(m) + "), menyambung ulang"); retry(c, 5000, why(m)); }
    });
    c.on("end", () => { if (lc === c) retry(c, 5000, "live selesai"); });
    c.start().then(ok => { if (lc !== c || ok) return; const w = why(lastErr || "gagal"); if (warned++ < 3) log("YouTube belum tersambung: " + w); retry(c, 15000, w); });
  }
  return {
    start(x) { const s = parseSource(x); if (!s) return false; src = s; want = true; fails = 0; clearTimeout(timer); if (!lc) connect(); return true; },
    stop() { want = false; clearTimeout(timer); stopV(); const c = lc; lc = null; if (c) { try { c.stop("stop"); } catch (e) {} } set("stopped"); },
    state: () => st,
  };
};
module.exports.parseSource = parseSource; module.exports.parseAmount = parseAmount; module.exports.koinOf = koinOf; module.exports.norm = norm; module.exports.rupiahOf = rupiahOf; module.exports.findViews = findViews;
