// Live Manager HP: halaman kontrol untuk HP di Wi-Fi yang sama. Meneruskan data Dock, dilindungi PIN.
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), WebSocket = require("ws");
module.exports = ({ port, hpPort = 8788, log }) => {
  const F = path.join(__dirname, "hp-pin.txt");
  let PIN = ""; try { PIN = fs.readFileSync(F, "utf8").trim(); } catch (e) {}
  if (!/^\d{6}$/.test(PIN)) { PIN = String(crypto.randomInt(100000, 1000000)); try { fs.writeFileSync(F, PIN); } catch (e) {} }
  const TYPES = new Set(["hello", "ev", "cnt", "st", "join", "mutes", "vips", "pin", "msg", "yt"]);
  const CMDS = new Set(["start", "stop", "pin", "unpin", "mute", "unmute", "vip"]);
  const srv = http.createServer((rq, rs) => {
    if (rq.url !== "/") { rs.writeHead(404); return rs.end(); }
    rs.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    rs.end(fs.readFileSync(path.join(__dirname, "hp.html")));
  });
  const wss = new WebSocket.Server({ server: srv, maxPayload: 4096, verifyClient: i => i.origin === "http://" + i.req.headers.host });
  let fails = 0, lockUntil = 0;
  wss.on("connection", s => {
    let up = null;
    const t = setTimeout(() => s.close(), 8000);
    s.on("error", () => {});
    s.on("message", m => {
      let j; try { j = JSON.parse(m); } catch (e) { return; }
      if (!j) return;
      if (!up) {
        if (Date.now() < lockUntil) return s.close(4002);
        if (String(j.pin) !== PIN) { if (++fails >= 5) { fails = 0; lockUntil = Date.now() + 60000; } return s.close(4001); }
        fails = 0; clearTimeout(t);
        up = new WebSocket(`ws://127.0.0.1:${port}/dock`, { origin: `http://127.0.0.1:${port}` });
        up.on("message", d => {
          let o; try { o = JSON.parse(d); } catch (e) { return; }
          if (!TYPES.has(o.t) || s.readyState !== 1) return;
          if (o.t === "hello") o = { t: "hello", st: o.st, user: o.user, yt: o.yt, hist: o.hist, cnt: o.cnt, pin: o.pin, mutes: o.mutes, vips: o.vips };
          s.send(JSON.stringify(o));
        });
        up.on("close", () => s.close()); up.on("error", () => {});
      } else if (CMDS.has(j.cmd) && up.readyState === 1) up.send(JSON.stringify(j));
    });
    s.on("close", () => { clearTimeout(t); if (up) up.close(); });
  });
  wss.on("error", () => {});
  srv.on("error", e => log("Live Manager HP tidak bisa dibuka: " + e.message));
  srv.listen(hpPort, "0.0.0.0", () => {
    const ips = Object.values(os.networkInterfaces()).flat().filter(n => n && n.family === "IPv4" && !n.internal).map(n => `http://${n.address}:${hpPort}`);
    log("Live Manager HP: buka di HP " + (ips.join("  atau  ") || "(laptop belum tersambung Wi-Fi)") + "  PIN: " + PIN);
  });
};
