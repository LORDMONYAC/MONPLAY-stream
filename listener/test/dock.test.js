// Tes menyeluruh: jalankan listener sungguhan (tanpa TikTok/YouTube/cloud), sambungkan seperti Dock, lalu cek hitungan terpisah.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), { spawn } = require("child_process");
const SRC = path.join(__dirname, "..");
let WebSocket; try { WebSocket = require("ws"); } catch (e) {}

const wait = ms => new Promise(r => setTimeout(r, ms));
async function up(port) { for (let i = 0; i < 40; i++) { const ok = await new Promise(r => http.get({ host: "127.0.0.1", port, path: "/" }, x => { x.resume(); r(x.statusCode === 200); }).on("error", () => r(false))); if (ok) return true; await wait(250); } return false; }

test("koin TikTok dan Super Chat YouTube tidak tercampur di Dock", { skip: !WebSocket && "jalankan npm install dulu" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alert-test-")), port = 20000 + Math.floor(Math.random() * 20000);
  for (const f of ["listener.js", "youtube.js", "studio.js", "tren.js", "dock.html", "package.json"]) fs.copyFileSync(path.join(SRC, f), path.join(dir, f));
  fs.symlinkSync(path.join(SRC, "node_modules"), path.join(dir, "node_modules"), "junction");
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ server: "example.invalid", key: "tes-tes-tes", dockPort: port, openDock: false }));
  const child = spawn(process.execPath, ["listener.js"], { cwd: dir, stdio: "ignore" });
  let ws;
  try {
    assert.ok(await up(port), "listener tidak menyala");
    let cnt = null, kinds = [];
    ws = new WebSocket("ws://127.0.0.1:" + port + "/dock", { headers: { origin: "http://127.0.0.1:" + port } });
    ws.on("message", m => { const j = JSON.parse(m); if (j.cnt) cnt = j.cnt; if (j.t === "ev") kinds.push(j.ev.k + (j.ev.p ? "/" + j.ev.p : "")); });
    await new Promise((r, x) => { ws.on("open", r); ws.on("error", x); });
    const t = k => ws.send(JSON.stringify({ cmd: "test", k }));
    await wait(300); ["gift", "gift", "heartme", "ytsuper", "ytsuper", "follow"].forEach(t); await wait(1500);
    assert.equal(cnt.coin, 63, "koin TikTok = 30 + 30 + 3 (Heart Me), tanpa Super Chat");
    assert.equal(cnt.ysc, 100000, "Super Chat = 2 x Rp50.000");
    assert.equal(cnt.yv, -1, "viewer YouTube belum terbaca = -1");
    assert.equal(cnt.follow, 1);
    assert.equal(kinds.filter(k => k === "gift/yt").length, 2);
  } finally { try { ws && ws.close(); } catch (e) {} child.kill(); await wait(200); fs.rmSync(dir, { recursive: true, force: true }); }
});
