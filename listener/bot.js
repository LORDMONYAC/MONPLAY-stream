"use strict";
// Robot AI: komentar berawalan kata kunci dijawab Workers AI, tampil di /o/bot (suara + teks). Pengaturan: /bot
const fs = require("fs"), path = require("path");
const KASAR = /(anjing|bangsat|kontol|memek|ngentot|bajingan|goblok|tolol|https?:|www\.)/i;
module.exports = ({ url, key, dir, log }) => {
  const F = path.join(dir, "bot.json"), o = new Set(), q = [], last = new Map();
  let c = { on: 1, kw: "bot", info: "", standby: 1, sapa: "Halo! Aku penjaga live ini. Mau tanya sesuatu?\nKetik: {kata} kapan mabar?\nPenasaran jadwal live? Ketik: {kata} jadwal live\nMau ikut mabar? Ketik: {kata} cara mabar", jeda: 20, max: 150, d: "", n: 0 }, busy = false;
  try { Object.assign(c, JSON.parse(fs.readFileSync(F, "utf8"))); } catch (e) {}
  const save = () => { try { fs.writeFileSync(F, JSON.stringify(c)); } catch (e) { log("bot.json gagal disimpan"); } };
  const kirim = m => o.forEach(r => r.write("data: " + JSON.stringify(m) + "\n\n"));
  async function proses() {
    if (busy || !q.length) return;
    busy = true;
    const j = q.shift(), d = new Date().toISOString().slice(0, 10);
    if (c.d !== d) { c.d = d; c.n = 0; }
    if (c.on && c.n < c.max && Date.now() - j.ts < 60000) {
      try {
        const r = await fetch(url, { method: "POST", headers: { "x-key": key, "content-type": "application/json" }, body: JSON.stringify({ nama: j.nama, tanya: j.tanya, info: c.info }), signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error("HTTP " + r.status + " (cloud/ sudah di-deploy ulang?)");
        const t = String((await r.json()).text || "").replace(/\s+/g, " ").trim().slice(0, 220);
        c.n++; save();
        if (t && !KASAR.test(t)) { kirim({ nama: j.nama, tanya: j.tanya, jawab: t }); await new Promise(s => setTimeout(s, c.jeda * 1000)); }
      } catch (e) { log("Robot AI gagal: " + e.message); }
    }
    busy = false; proses();
  }
  function chat(nama, m, uid) {
    const t = String(m || "").trim(), kw = c.kw.toLowerCase();
    if (!c.on || !t.toLowerCase().startsWith(kw + " ")) return false;
    const tanya = t.slice(kw.length).trim().slice(0, 150), id = uid || nama;
    if (tanya && !KASAR.test(tanya + " " + nama) && q.length < 3 && Date.now() - (last.get(id) || 0) > 60000) {
      if (last.size > 500) last.clear();
      last.set(id, Date.now()); q.push({ nama: String(nama).slice(0, 30), tanya, ts: Date.now() }); proses();
    }
    return true;
  }
  const publik = () => ({ cfg: { on: c.on, kw: c.kw, standby: c.standby, sapa: c.sapa } });
  const file = (rs, f) => fs.readFile(path.join(dir, "overlay", f), (e, b) => { rs.writeHead(e ? 404 : 200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); rs.end(b); });
  function http(rq, rs) {
    const u = String(rq.url).split("?")[0], h = rq.headers;
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(h.host || "")) return false;
    if (u === "/o/bot") file(rs, "bot.html");
    else if (u === "/bot") file(rs, "bot-atur.html");
    else if (/^\/bot\/img\/(diam|merem|bicara|bicara-merem)$/.test(u)) fs.readFile(path.join(dir, "overlay", "iblis-" + u.slice(9) + ".webp"), (e, b) => { rs.writeHead(e ? 404 : 200, { "Content-Type": "image/webp" }); rs.end(b); });
    else if (u === "/bot/events") { rs.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" }); rs.write("\n"); o.add(rs); rs.write("data: " + JSON.stringify(publik()) + "\n\n"); rq.on("close", () => o.delete(rs)); }
    else if (u === "/bot/cfg" && rq.method === "GET") { rs.writeHead(200, { "Content-Type": "application/json" }); rs.end(JSON.stringify(c)); }
    else if ((u === "/bot/cfg" || u === "/bot/tes") && rq.method === "POST" && h.origin === "http://" + h.host) {
      let b = ""; rq.on("data", d => { b += d; if (b.length > 9000) rq.destroy(); });
      rq.on("end", () => {
        try {
          const j = JSON.parse(b);
          if (u === "/bot/tes" && j.tanya) chat("Tes", c.kw + " " + String(j.tanya), "tes" + Date.now());
          else if (u === "/bot/tes") kirim({ nama: "Tes", tanya: "halo robot", jawab: "Halo! Aku iblis kecil penjaga live ini. Hehe!" });
          else { Object.assign(c, { on: j.on ? 1 : 0, kw: String(j.kw || "").trim().slice(0, 15) || "bot", info: String(j.info || "").slice(0, 800), jeda: Math.min(120, Math.max(8, +j.jeda || 20)), max: Math.min(500, Math.max(1, +j.max || 150)), standby: j.standby ? 1 : 0, sapa: String(j.sapa || "").slice(0, 600) }); save(); kirim(publik()); }
          rs.end("ok");
        } catch (e) { rs.writeHead(400); rs.end(); }
      });
    } else return false;
    return true;
  }
  return { chat, http };
};
