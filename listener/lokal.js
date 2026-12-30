// Server lokal: menjalankan web/worker.mjs di laptop, pengganti Cloudflare
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto"), { pathToFileURL } = require("url");
const { WebSocketServer } = require("ws");
const WEB = path.join(__dirname, "..", "web"), PUB = path.join(WEB, "public"), DATA = path.join(__dirname, "data"), KV = path.join(DATA, "data.json");
const TIPE = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", json: "application/json", woff2: "font/woff2", mp3: "audio/mpeg", gif: "image/gif", png: "image/png", webp: "image/webp" };
fs.mkdirSync(DATA, { recursive: true });
let kunci; try { kunci = fs.readFileSync(path.join(DATA, "kunci.txt"), "utf8").trim(); } catch (e) {}
if (!kunci) fs.writeFileSync(path.join(DATA, "kunci.txt"), kunci = crypto.randomBytes(24).toString("hex"));

function penyimpanan(log) {
  let db = {}; for (const f of [KV, KV + ".bak"]) { try { db = JSON.parse(fs.readFileSync(f, "utf8")); break; } catch (e) { if (e.code !== "ENOENT") log("Data overlay rusak: " + e.message); } }
  const bin = k => path.join(DATA, k.replace(/[^\w-]/g, "_") + ".bin");
  const simpan = () => { try { fs.writeFileSync(KV + ".tmp", JSON.stringify(db)); try { JSON.parse(fs.readFileSync(KV, "utf8")); fs.copyFileSync(KV, KV + ".bak"); } catch (e) {} fs.renameSync(KV + ".tmp", KV); } catch (e) { log("Gagal menyimpan: " + e.message); } };
  const ambil = k => k.startsWith("g:") ? (fs.existsSync(bin(k)) ? fs.readFileSync(bin(k)) : undefined) : db[k] === undefined ? undefined : structuredClone(db[k]);
  let alarm = null;
  return s => ({
    get: async k => Array.isArray(k) ? new Map(k.map(x => [x, ambil(x)])) : ambil(k),
    put: async (k, v) => { for (const [a, b] of Object.entries(typeof k === "string" ? { [k]: v } : k)) a.startsWith("g:") ? fs.writeFileSync(bin(a), b) : db[a] = b; simpan(); },
    delete: async k => { for (const a of [].concat(k)) a.startsWith("g:") ? fs.rmSync(bin(a), { force: true }) : delete db[a]; simpan(); },
    getAlarm: async () => alarm,
    setAlarm: async t => { alarm = t; setTimeout(() => { alarm = null; s().alarm(); }, Math.max(0, t - Date.now())); },
  });
}

exports.kunci = kunci;
exports.mulai = async ({ port, log, geminiKey }) => {
  const Asli = globalThis.Response;
  globalThis.Response = class extends Asli { constructor(b, i) { if (i && i.status === 101) super(null); else super(b, i); } };
  let berikut; globalThis.WebSocketPair = function () { return { 0: {}, 1: berikut }; };
  const { default: worker, AlertHub } = await import(pathToFileURL(path.join(WEB, "worker.mjs")).href);
  const soket = new Map(); let hub;
  const state = {
    storage: penyimpanan(log)(() => hub),
    acceptWebSocket: (w, tags) => soket.set(w, tags),
    getWebSockets: tag => [...soket].filter(([w, t]) => w.readyState === 1 && t.includes(tag)).map(x => x[0]),
    getTags: w => soket.get(w) || [],
  };
  hub = new AlertHub(state);
  const env = { ALERT_KEY: kunci, GEMINI_KEY: geminiKey, HUB: { idFromName: n => n, get: () => ({ fetch: (u, i) => hub.fetch(u instanceof Request ? u : new Request(u, i)) }) },
    ASSETS: { fetch: async req => { let p = decodeURIComponent(new URL(req.url).pathname); if (p === "/" || p === "/admin") p = "/admin.html"; else if (!path.extname(p)) p += ".html";
      const f = path.join(PUB, p); if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f)) return new Response("tidak ada", { status: 404 });
      return new Response(fs.readFileSync(f), { headers: { "content-type": TIPE[path.extname(f).slice(1)] || "application/octet-stream" } }); } } };
  // hanya laptop ini: tolak nama host lain dan permintaan dari situs web lain
  const hosts = ["127.0.0.1:" + port, "localhost:" + port];
  const sah = h => hosts.includes(h.host) && (!h.origin || hosts.some(x => h.origin === "http://" + x));
  const srv = http.createServer(async (rq, rs) => {
    try {
      if (!sah(rq.headers)) { rs.writeHead(403); return rs.end(); }
      const isi = []; let n = 0; for await (const c of rq) { if ((n += c.length) > 1100000) { rs.writeHead(413); return rs.end("terlalu besar"); } isi.push(c); }
      const body = ["GET", "HEAD"].includes(rq.method) ? undefined : Buffer.concat(isi);
      const u = new URL(rq.url, "http://x");
      if (u.pathname === "/api/suara" && rq.method === "POST") { // unggah suara ke web/public/media
        const nama = (u.searchParams.get("nama") || "").replace(/[^\w.-]/g, "-").slice(-60);
        const ok = /\.mp3$/i.test(nama) && n > 0 && n <= 1048576;
        if (ok) { fs.mkdirSync(path.join(PUB, "media"), { recursive: true }); fs.writeFileSync(path.join(PUB, "media", nama), body); }
        rs.writeHead(ok ? 200 : 400, { "content-type": "text/plain; charset=utf-8" }); return rs.end(ok ? "Tersimpan. Nama file: " + nama : "Harus MP3, maksimal 1 MB.");
      }
      const r = await worker.fetch(new Request("http://" + rq.headers.host + rq.url, { method: rq.method, body, headers: { ...(rq.headers["content-type"] && { "content-type": rq.headers["content-type"] }), "content-length": String(n), "x-key": kunci } }), env);
      rs.writeHead(r.status, Object.fromEntries(r.headers)); rs.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { log("Server lokal: " + e.message); rs.writeHead(500); rs.end(); }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 });
  srv.on("upgrade", (rq, sock, head) => {
    const u = new URL(rq.url, "http://x");
    if (!sah(rq.headers) || u.pathname !== "/ws" || (u.searchParams.get("role") === "pub" && rq.headers["x-key"] !== kunci)) return sock.destroy();
    wss.handleUpgrade(rq, sock, head, w => {
      w.on("message", m => { m = String(m); if (m === "ping") return w.send("pong"); hub.webSocketMessage(w, m).catch(e => log("Server lokal: " + e.message)); });
      w.on("close", () => { hub.webSocketClose(w); soket.delete(w); });
      w.on("error", () => {});
      berikut = w; hub.fetch({ url: "http://x" + rq.url, headers: { get: () => "websocket" } }).catch(e => log("Server lokal: " + e.message));
    });
  });
  srv.on("error", e => { log(e.code === "EADDRINUSE" ? "Port " + port + " sudah dipakai. Tutup program yang lain dulu." : "Server lokal: " + e.message); process.exit(2); });
  srv.listen(port, "127.0.0.1", () => log("Overlay: http://127.0.0.1:" + port + "/overlay-alert  |  Pengaturan: http://127.0.0.1:" + port + "/admin"));
};
