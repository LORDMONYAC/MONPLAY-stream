"use strict";
// Saran interaksi AI: ringkasan kecil live dikirim ke Worker (Cloudflare Workers AI). Hasilnya hanya tampil di Dock.
// Ringan: satu cek tiap 30 detik; permintaan hanya saat tombol ditekan, atau (mode otomatis) saat chat sepi.
const MAKS = 150, JEDA = 15000, JEDA_AUTO = 120000, SEPI = 90000;

module.exports = function saran({ url, key, hist, cnt, live, muted, lokal, tanda = () => "", prefs, save, dockAll, log, fetch: f = fetch }) {
  let sibuk = false, terakhir = 0;
  const hari = () => new Date().toISOString().slice(0, 10); // jatah Cloudflare direset 00:00 UTC
  const pakai = () => { const [d, n] = String(prefs.aiN || "").split(":"); return d === hari() ? +n || 0 : 0; };
  const state = x => ({ t: "ai", auto: prefs.aiAuto === "1", kon: prefs.aiKon || "", n: pakai(), max: MAKS, busy: sibuk, ...x });
  const kirim = x => dockAll(state(x));

  function ringkas() {
    const L = hist().filter(e => !(e.uid && muted(e.uid)));
    const chat = L.filter(e => e.k === "chat" && e.m).slice(-20).map(e => { const l = e.uid && tanda(e.uid); return e.u + (l ? " (" + l + ")" : "") + ": " + e.m; });
    const acara = L.filter(e => /^(gift|heartme|follow|share)$/.test(e.k)).slice(-8).map(e => e.u + " " + (e.g ? "kirim " + e.g + " x" + (e.n || 1) : e.k));
    const last = L.filter(e => e.k === "chat").pop();
    return { konteks: prefs.aiKon || "", penonton: cnt.viewer || 0, sepi: last ? Math.round((Date.now() - last.ts) / 1000) : null, chat, acara };
  }

  async function minta() {
    if (sibuk || Date.now() - terakhir < JEDA) return kirim({ err: "Tunggu sebentar." });
    if (pakai() >= MAKS) return kirim({ err: "Batas " + MAKS + " saran hari ini sudah habis." });
    sibuk = true; terakhir = Date.now(); kirim();
    let out;
    try {
      const r = await f(url, { method: "POST", headers: { "x-key": key, "content-type": "application/json" }, body: JSON.stringify(ringkas()), signal: AbortSignal.timeout(20000) });
      const t = await r.text();
      if (!r.ok) throw new Error(r.status === 404 || r.status === 405 ? "Folder cloud/ belum di-deploy ulang." : t.slice(0, 160) || "HTTP " + r.status);
      prefs.aiN = hari() + ":" + (pakai() + 1); save();
      out = { text: JSON.parse(t).text };
    } catch (e) { out = { err: e.message }; log("Saran AI gagal: " + e.message); }
    sibuk = false; kirim(out);
  }

  async function cek() {
    const L = [], add = (ok, t) => L.push((ok ? "✅ " : "❌ ") + t), h = { "x-key": key, "content-type": "application/json" };
    const ambil = (u, o) => f(u, { headers: h, signal: AbortSignal.timeout(20000), ...o });
    kirim({ cek: "Sedang memeriksa..." });
    const s = lokal();
    add(s.cloud, s.cloud ? "Sambungan ke Cloudflare" : "Belum tersambung ke Cloudflare (cek internet, server, key)");
    add(s.live, s.live ? "Sudah terhubung ke live" : "Belum terhubung ke live (tekan Mulai kalau sudah on air)");
    try {
      const r = await ambil(url.replace(/saran$/, "cek"));
      if (r.status === 401) add(false, "Kunci salah: cek key di config.json");
      else if (!r.ok) add(false, "Folder cloud/ belum di-deploy ulang");
      else {
        const j = await r.json();
        add(j.overlay > 0, "Halaman alert tersambung: " + j.overlay + (j.overlay ? "" : " (buka OBS atau sumber browser)"));
        const a = await ambil(url, { method: "POST", body: JSON.stringify(ringkas()) });
        add(a.ok, a.ok ? "AI menjawab" : "AI: " + (await a.text()).slice(0, 140));
      }
    } catch (e) { add(false, "Cloudflare tidak bisa dihubungi: " + e.message); }
    L.push("ℹ️ Widget lokal yang terbuka: " + s.widget, "ℹ️ Suara tidak bisa dicek otomatis: pakai Alat > Tes dan dengarkan di OBS.");
    kirim({ cek: L.join("\n") });
  }

  setInterval(() => {
    if (prefs.aiAuto !== "1" || !live() || Date.now() - terakhir < JEDA_AUTO) return;
    const s = ringkas().sepi;
    if (s === null || s * 1000 >= SEPI) minta();
  }, 30000).unref();

  return {
    state,
    cmd(j) {
      if (j.a === "auto") { prefs.aiAuto = j.on ? "1" : "0"; save(); kirim(); }
      else if (j.a === "kon") { prefs.aiKon = String(j.v || "").slice(0, 120); save(); kirim(); }
      else if (j.a === "cek") cek();
      else minta();
    }
  };
};
