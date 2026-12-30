// Pendengar TikTok LIVE + dock kontrol (jendela kecil di laptop). Jalankan lewat mulai-alert.bat.
const { TikTokLiveConnection, WebcastEvent, ControlEvent } = require("tiktok-live-connector");
const WebSocket = require("ws"), http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
try { const os = require("os"); os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {} // prioritas rendah: tidak merebut CPU dari game dan OBS
let C; try { C = require("./config.json"); } catch (e) { if (e.code === "MODULE_NOT_FOUND") C = {}; else { console.log("config.json tidak bisa dibaca (cek tanda kutip dan koma): " + e.message); process.exit(2); } }
// Tanpa "server" di config.json = mode lokal (tidak perlu Cloudflare)
const LOKAL = !C.server ? require("./lokal.js") : null, PORTO = C.overlayPort || 3900;
const server = LOKAL ? "127.0.0.1:" + PORTO : C.server, key = LOKAL ? LOKAL.kunci : C.key, { signApiKey } = C, AMAN = LOKAL ? "" : "s";
const PORT = C.dockPort || 8787, STATE = path.join(__dirname, "state.json");
// prefs.json: pengaturan tampilan Dock (suara, ukuran, filter, dll). Disimpan di komputer ini, jadi sama di jendela Dock mana pun
const PREFS_F = path.join(__dirname, "prefs.json"), PKEYS = ["tp", "tts", "jh", "cs", "kcm", "kcs", "kcl", "kcg", "kcn", "dz", "dph", "dhm", "fl", "vf", "vs2", "obs"];
const PREFS = {}; try { const j = JSON.parse(fs.readFileSync(PREFS_F, "utf8")); if (j && typeof j === "object" && !Array.isArray(j)) for (const k of [...PKEYS, "top", "alpha", "aiAuto", "aiN", "aiKon"]) if (typeof j[k] === "string" && j[k].length <= 4000) PREFS[k] = j[k]; } catch (e) {}
let prefT = 0;
const savePrefs = () => { if (prefT) return; prefT = setTimeout(() => { prefT = 0; const tmp = PREFS_F + ".tmp"; // ditunda 0,4 detik, ditulis ke file sementara lalu diganti
  try { fs.writeFileSync(tmp, JSON.stringify(PREFS)); fs.renameSync(tmp, PREFS_F); } catch (e) { log("Gagal menyimpan prefs.json: " + e.message); } }, 400); };
const okUser = u => /^[A-Za-z0-9._]{2,24}$/.test(u || "");
// state.json: username terakhir, daftar mute, dan VIP (Map supaya aman dari kunci aneh seperti "__proto__")
let username = "", ytSrc = ""; const mutes = new Map(), vips = new Map(), roles = new Map(), noRole = new Set(); // mutes: uid -> { n: nama, until: waktu habis (0 = permanen) }, vips: uid -> nama
try {
  const j = JSON.parse(fs.readFileSync(STATE, "utf8")), L = x => (Array.isArray(x) ? x : []).slice(0, 500).filter(r => Array.isArray(r) && typeof r[0] === "string" && r[0]);
  if (typeof j.username === "string") username = j.username;
  if (typeof j.yt === "string") ytSrc = j.yt.slice(0, 200);
  L(j.mutes).forEach(([k, v]) => v && typeof v === "object" && mutes.set(k.slice(0, 40), { n: String(v.n || "").slice(0, 30), until: Number(v.until) || 0 }));
  L(j.vips).forEach(([k, v]) => vips.set(k.slice(0, 40), String(v || "").slice(0, 30)));
  L(j.roles).forEach(([k, v]) => v && typeof v === "object" && roles.set(k.slice(0, 40), { n: String(v.n || "").slice(0, 30), md: v.md ? 1 : 0, fl: Math.max(0, Math.floor(+v.fl) || 0) })); // peran mod/fan club dari live sebelumnya
} catch (e) {}
if (!okUser(username)) username = okUser(C.username) ? C.username : ""; // username diisi lewat Dock, tersimpan otomatis
let saveT = 0;
const save = () => { if (saveT) return; saveT = setTimeout(() => { saveT = 0; // ditunda 0,4 detik, ditulis ke file sementara lalu diganti (tidak rusak kalau listrik mati)
  const now = Date.now(); for (const [k, v] of mutes) if (v.until && v.until < now) mutes.delete(k);
  const tmp = STATE + ".tmp";
  try { fs.writeFileSync(tmp, JSON.stringify({ username, yt: ytSrc, mutes: [...mutes], vips: [...vips], roles: [...roles] })); fs.renameSync(tmp, STATE); } catch (e) { log("Gagal menyimpan state.json: " + e.message); }
}, 400); };
// Catatan juga disimpan ke log.txt; lewat 500 KB dipindah ke log.lama.txt supaya tidak membengkak
const LOGF = require("path").join(__dirname, "log.txt");
const log = t => { const d = new Date(); console.log(d.toLocaleTimeString("id-ID") + "  " + t);
  try { const fs = require("fs"); try { if (fs.statSync(LOGF).size > 512000) fs.renameSync(LOGF, LOGF.replace(/txt$/, "lama.txt")); } catch (e) {} fs.appendFileSync(LOGF, d.toLocaleString("id-ID") + "  " + t + "\n"); } catch (e) {} };
process.on("uncaughtException", e => log("Error: " + e.message));
process.on("unhandledRejection", e => log("Error: " + ((e && e.message) || e)));
if (!server || /NAMAKAMU/.test(server) || !key || /ISI_/.test(key)) { log("Isi dulu file config.json (server dan key)."); process.exit(2); }

if (LOKAL) LOKAL.mulai({ port: PORTO, log, geminiKey: C.geminiKey }).catch(e => { log("Server lokal gagal: " + e.message); process.exit(2); });

// ---- sambungan ke overlay (lokal atau cloud) ----
let ws, ready = false, pong = 0, backoff = 3000, retryT = null, first = true;
const buf = []; // alert penting yang terjadi saat sambungan putus, dikirim ulang begitu tersambung (komentar dan like tidak)
function later() { if (retryT) return; retryT = setTimeout(() => { retryT = null; cloud(); }, backoff); backoff = Math.min(backoff * 2, 30000); } // jeda sambung ulang bertahap 3 detik sampai 30 detik
function cloud() {
  const w = ws = new WebSocket(`ws${AMAN}://${server}/ws?role=pub`, { headers: { "x-key": key } }); // kunci lewat header (tidak muncul di URL/log)
  w.on("open", () => { if (ws !== w) return; ready = true; backoff = 3000; pong = Date.now(); bdLast = ""; likeD = 1; log(LOKAL ? "Overlay lokal siap" : "Terhubung ke cloud alert"); if (first) { first = false; try { w.send(JSON.stringify({ t: "ev", k: "unpin" })); } catch (e) {} } buf.splice(0).filter(x => Date.now() - x.t < 60000).forEach(x => { try { w.send(x.s); } catch (e) {} }); });
  w.on("message", m => { pong = Date.now(); m = String(m); if (m[0] !== "{") return; // "pong" dari cloud bukan JSON
    try { const j = JSON.parse(m); if (j.t === "cfg" && j.cfg && j.cfg.ch) { if (j.cfg.th) stu("theme", j.cfg.th); /* Studio ikut tema admin (kalau dicentang di Dock) */ if (j.cfg.ch.hl) setHL(j.cfg.ch.hl); setBad(j.cfg.ch); if (j.cfg.ch.cs) setCS(j.cfg.ch.cs); } } catch (e) {} });
  w.on("close", () => { if (ws !== w) return; ready = false; later(); });
  w.on("error", e => { if (ws === w && !w.skip) log("Cloud: " + e.message); });
  w.on("unexpected-response", (rq, rs) => { log(rs.statusCode === 401 ? "KUNCI SALAH: cek key di config.json" : "Cloud menolak (" + rs.statusCode + "), mencoba lagi"); w.skip = 1; try { w.terminate(); } catch (e) {} });
}
setInterval(() => { // detak jantung; sambungan yang diam lebih dari 100 detik dianggap mati dan disambung ulang
  if (!ready) return;
  if (Date.now() - pong > 100000) { log("Cloud tidak merespons, menyambung ulang"); try { ws.terminate(); } catch (e) {} return; }
  try { ws.send("ping"); } catch (e) {}
}, 40000);
// cloud() dipanggil dari srv.listen di bawah: instance ganda (port Dock bentrok) keluar dulu sebelum sempat menendang instance yang sedang jalan
function send(o) {
  let s = JSON.stringify({ t: "ev", ...o }); const lim = o.k === "board" ? 9000 : 1900;
  if (s.length > lim) { // terlalu besar: buang foto (papan: foto peringkat 4 ke bawah dulu, lalu semuanya)
    delete o.a; delete o.gi; const cut3 = L => L.map((x, i) => i < 3 ? x : { ...x, a: "" }), cutAll = L => L.map(x => ({ ...x, a: "" }));
    if (o.r) o.r = cut3(o.r); if (o.g) o.g = cut3(o.g); s = JSON.stringify({ t: "ev", ...o });
    if (s.length > lim && (o.r || o.g)) { if (o.r) o.r = cutAll(o.r); if (o.g) o.g = cutAll(o.g); s = JSON.stringify({ t: "ev", ...o }); }
  }
  if (!ready) { if (o.k !== "chat" && o.k !== "like" && o.k !== "board") { buf.push({ s, t: Date.now() }); if (buf.length > 20) buf.shift(); } return; }
  try { ws.send(s); } catch (e) {}
}

// ---- dock (halaman kontrol lokal, hanya bisa dibuka dari laptop ini) ----
// viewer = penonton TikTok, yv = penonton YouTube (-1 = belum terbaca), coin = koin TikTok saja, ysc = Super Chat YouTube dalam rupiah (dua-duanya tidak dicampur)
const cnt = { viewer: 0, yv: -1, like: 0, follow: 0, share: 0, coin: 0, ysc: 0 }, docks = new Set(); let hist = [];
let status = "stopped", want = false, conn = null, timer = null, cntT = 0, fails = 0;
let statusX = null, downSince = 0, wasLive = false, lastWhy = "", waitMs = 0; // info untuk banner putus di Dock
const dockAll = o => { if (!docks.size) return; const m = JSON.stringify(o); docks.forEach(s => s.readyState === 1 && s.send(m)); };
const pushCnt = () => { if (!cntT) cntT = setTimeout(() => { cntT = 0; dockAll({ t: "cnt", cnt }); }, 1000); };
function setStatus(s) { // saat terputus/mencoba lagi, Dock juga dikirimi: sejak kapan, percobaan ke berapa, jeda, dan alasannya
  status = s; statusX = downSince && (s === "retry" || s === "connecting") ? { since: downSince, n: fails, wait: waitMs, lost: wasLive, why: lastWhy } : null;
  dockAll({ t: "st", s, x: statusX });
}
// ---- sorotan chat (moderator, VIP, gifter tinggi, superfan): batas dan warna diatur di /admin, dikirim cloud ke sini ----
let HL = { on: 1, mod: 1, vip: 1, gift: 1, fan: 1, minGift: 20, minFan: 1, cm: "#34d399", cv: "#60a5fa", cg: "#ffc93c", cf: "#f472b6" };
const hex = x => /^#[0-9a-f]{6}$/i.test(x);
function setHL(h) { const n = {}; for (const k of ["on", "mod", "vip", "gift", "fan"]) if (k in h) n[k] = h[k] ? 1 : 0; for (const k of ["minGift", "minFan"]) if (Number.isFinite(+h[k])) n[k] = Math.max(0, Math.floor(+h[k])); for (const k of ["cm", "cv", "cg", "cf"]) if (hex(h[k])) n[k] = h[k]; HL = { ...HL, ...n }; dockAll({ t: "hl", hl: HL }); }
const hlOf = e => !HL.on ? "" : HL.mod && e.md ? "mod" : HL.vip && e.vp ? "vip" : HL.gift && HL.minGift > 0 && e.gl >= HL.minGift ? "gift" : HL.fan && HL.minFan > 0 && e.fl >= HL.minFan ? "fan" : ""; // urutan prioritas: moderator, VIP, gifter, superfan
// ---- kata terlarang & username diblokir (dari /admin) dipakai juga oleh suara di Dock; dikirim kecil saja ----
let BAD = { words: "", users: "" };
function setBad(c) { const w = String(c.words || "").slice(0, 4000), u = String(c.users || "").slice(0, 4000); if (w === BAD.words && u === BAD.users) return; BAD = { words: w, users: u }; dockAll({ t: "bad", bad: BAD }); }
// bunyi komentar masuk di Dock: jenis bunyi, volume, dan filter diatur di /admin; Dock hanya punya tombol hidup/mati
let CSND = { snd: "ding", file: "", vol: 0.6, f: "all" };
function setCS(c) { c = c || {}; const n = { snd: /^(ding|pop|tok|bel|dua|kot)$/.test(c.snd) ? c.snd : "ding", file: /^[\w.\- ]{1,80}\.(mp3|wav|ogg)$/i.test(String(c.file || "")) ? String(c.file) : "", vol: Number.isFinite(+c.vol) ? Math.max(0, Math.min(1, +c.vol)) : 0.6, f: c.f === "vip" ? "vip" : "all" }; if (JSON.stringify(n) === JSON.stringify(CSND)) return; CSND = n; dockAll({ t: "cs", cs: CSND, base: "https://" + server }); }
// ---- mute dan pin ----
const muted = uid => { const m = mutes.get(uid); if (!m) return false; if (m.until && m.until < Date.now()) { mutes.delete(uid); save(); dockAll({ t: "mutes", list: muteList() }); return false; } return true; };
const muteList = () => [...mutes].map(([uid, m]) => ({ uid, u: m.n, until: m.until }));
let pin = null, pinT = 0; // satu komentar pin; tampil di overlay chat sampai dilepas (atau habis waktu)
function setPin(p, secs) {
  clearTimeout(pinT); pinT = 0; pin = p;
  if (p) { const { uid, id, ...pub } = p; send({ k: "pin", ...pub }); if (secs > 0) pinT = setTimeout(() => setPin(null), secs * 1000); } else send({ k: "unpin" });
  dockAll({ t: "pin", pin: p });
}
function evt(o, cloudOk = true, x) { // dock melihat semua (tanpa gambar); cloud hanya yang lolos batas. x = data khusus dock (uid, username)
  const eat = (o.k !== "like" && stu("evt", o, x)) || (o.k === "chat" && !!BOT && BOT.chat(o.u, o.m, x && x.uid)); // Studio: voting, antrian, target, aturan OBS. eat = komentar hanya suara voting/antrian/undian
  if (eat) cloudOk = false;
  const e = { k: o.k, u: o.u, g: o.g, n: o.n, c: o.c, m: o.m, ts: Date.now() }; if (eat) e.vt = 1; if (o.p === "yt") { e.p = "yt"; if (o.rp) e.rp = o.rp; } // p = asal komentar (yt = YouTube)
  if (e.k === "chat" || e.k === "joinhl") { e.a = o.a; e.gl = o.gl; e.fl = o.fl; e.md = o.md; e.vp = o.vp; e.h = o.h; Object.assign(e, x); } // dock: foto, level, peran, sorotan
  if (e.k === "gift" || e.k === "heartme") { if (e.p === "yt") cnt.ysc += o.rp || 0; else cnt.coin += e.c || 0; } // koin TikTok dan Super Chat YouTube dihitung terpisah
  else if (e.k === "follow" || e.k === "share") cnt[e.k]++;
  if (e.k !== "like") { hist.push(e); if (hist.length > 100) hist.shift(); } // like tidak disimpan: tidak tampil di dock dan hanya menggeser komentar dari riwayat
  if (e.k !== "like") dockAll({ t: "ev", ev: e, cnt });
  if (cloudOk) send(o);
}
const TEST = { ytchat: { k: "chat", u: "Penonton YouTube", m: "Halo dari YouTube!", p: "yt" }, ytsuper: { k: "gift", u: "Sultan YT", g: "Super Chat Rp50.000", n: 1, c: 500, rp: 50000, p: "yt" }, gift: { k: "gift", u: "Budi", g: "Rose", n: 3, c: 30 }, follow: { k: "follow", u: "Ani" }, share: { k: "share", u: "Citra" }, heartme: { k: "heartme", u: "Gita", n: 3, c: 3 }, chat: { k: "chat", u: "Eko", m: "Halo kak, salam dari penonton!", gl: 12, fl: 3 }, mod: { k: "chat", u: "Pak Admin", m: "Tolong jaga chat tetap sopan ya", gl: 0, fl: 0, md: 1 }, top: { k: "chat", u: "Sultan", m: "Semangat terus live-nya!", gl: 40, fl: 8 } };
// ---- Jendela Dock (Windows): selalu di atas + menempel ke tepi layar ----
// Satu proses PowerShell kecil dijalankan sekali (mengkompilasi kode Win32 satu kali), lalu menerima perintah "mode|detik tunggu" lewat stdin.
const WINCS = `
using System;using System.Text;using System.Threading;using System.Runtime.InteropServices;
public static class W{
 delegate bool EP(IntPtr h,IntPtr l);
 [StructLayout(LayoutKind.Sequential)]public struct R{public int Left,Top,Right,Bottom;}
 [StructLayout(LayoutKind.Sequential)]public struct MI{public int cb;public R mon;public R work;public uint fl;}
 [DllImport("user32.dll")]static extern bool EnumWindows(EP f,IntPtr l);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")]static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")]static extern bool ShowWindow(IntPtr h,int c);
 [DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr h,out R r);
 [DllImport("user32.dll")]static extern bool SetWindowPos(IntPtr h,IntPtr a,int x,int y,int w,int hh,uint f);
 [DllImport("user32.dll")]static extern IntPtr MonitorFromWindow(IntPtr h,uint f);
 [DllImport("user32.dll")]static extern bool GetMonitorInfo(IntPtr m,ref MI i);
 [DllImport("user32.dll")]public static extern bool SetProcessDPIAware();
 [DllImport("dwmapi.dll")]static extern int DwmGetWindowAttribute(IntPtr h,int a,out R r,int n);
 public static IntPtr Find(){IntPtr f=IntPtr.Zero;EnumWindows((h,l)=>{if(IsWindowVisible(h)){StringBuilder s=new StringBuilder(256);GetWindowText(h,s,256);if(s.ToString()=="Dock Alert TikTok"){f=h;return false;}}return true;},IntPtr.Zero);return f;}
 public static string Run(string mode,int waitSec){
  IntPtr h=IntPtr.Zero;DateTime end=DateTime.Now.AddSeconds(waitSec);
  while(true){h=Find();if(h!=IntPtr.Zero||DateTime.Now>end)break;Thread.Sleep(500);}
  if(h==IntPtr.Zero)return "NOWIN";
  if(IsIconic(h)||IsZoomed(h))ShowWindow(h,9);
  uint NOSIZE=1,NOMOVE=2,NOZORDER=4,NOACT=0x10;
  if(mode=="top"){SetWindowPos(h,new IntPtr(-1),0,0,0,0,NOMOVE|NOSIZE|NOACT);return "OK";}
  if(mode=="notop"){SetWindowPos(h,new IntPtr(-2),0,0,0,0,NOMOVE|NOSIZE|NOACT);return "OK";}
  R r;GetWindowRect(h,out r);R v;if(DwmGetWindowAttribute(h,9,out v,Marshal.SizeOf(typeof(R)))!=0)v=r;
  MI mi=new MI();mi.cb=Marshal.SizeOf(typeof(MI));GetMonitorInfo(MonitorFromWindow(h,2),ref mi);
  int ml=v.Left-r.Left,mr=r.Right-v.Right,mt=v.Top-r.Top,mb=r.Bottom-v.Bottom; // bingkai tak terlihat Windows 10/11 dikompensasi agar benar-benar rapat ke tepi
  int x=r.Left,y=r.Top,w=r.Right-r.Left,hh=r.Bottom-r.Top;
  if(mode=="left")x=mi.work.Left-ml;
  else if(mode=="right")x=mi.work.Right+mr-w;
  else if(mode=="up")y=mi.work.Top-mt;
  else if(mode=="down")y=mi.work.Bottom+mb-hh;
  else if(mode=="tall"){y=mi.work.Top-mt;hh=(mi.work.Bottom-mi.work.Top)+mt+mb;}
  else return "BADMODE";
  SetWindowPos(h,IntPtr.Zero,x,y,w,hh,NOZORDER|NOACT);return "OK";}
}public static class K{
 [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr h,int i);
 [DllImport("user32.dll")]static extern int SetWindowLong(IntPtr h,int i,int v);
 [DllImport("user32.dll")]static extern bool SetLayeredWindowAttributes(IntPtr h,uint k,byte a,uint f);
 [DllImport("user32.dll")]static extern short GetAsyncKeyState(int k);
 [DllImport("user32.dll")]static extern bool SetWindowPos(IntPtr h,IntPtr a,int x,int y,int w,int hh,uint f);
 [DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr h,out W.R r);
 [DllImport("user32.dll")]static extern int SetWindowRgn(IntPtr h,IntPtr g,bool r);
 [DllImport("gdi32.dll")]static extern IntPtr CreateRectRgn(int a,int b,int c,int d);
 static IntPtr lk=IntPtr.Zero;static int alpha=100;static object g=new object();
 static void Apply(IntPtr h,bool on){int e=GetWindowLong(h,-20);e|=0x80000;e=on?(e|0x20):(e&~0x20);SetWindowLong(h,-20,e);SetLayeredWindowAttributes(h,0,(byte)(alpha*255/100),2);}
 public static void Off(){lock(g){if(lk==IntPtr.Zero)return;Apply(lk,false);SetWindowRgn(lk,IntPtr.Zero,true);lk=IntPtr.Zero;Console.Out.WriteLine("UNLOCKED");Console.Out.Flush();}}
 public static string Run(string mode,int n){
  if(mode=="unlock"){Off();return "OK";}
  lock(g){IntPtr h=W.Find();if(h==IntPtr.Zero)return "NOWIN";
   if(mode=="alpha"){alpha=Math.Max(30,Math.Min(100,n));Apply(h,lk!=IntPtr.Zero);return "OK";}
   lk=h;Apply(h,true);W.R r;GetWindowRect(h,out r);
   SetWindowRgn(h,CreateRectRgn(0,Math.Max(0,Math.Min(120,n)),r.Right-r.Left,r.Bottom-r.Top),true);
   SetWindowPos(h,new IntPtr(-1),0,0,0,0,0x13);}
  Thread t=new Thread(delegate(){while(lk!=IntPtr.Zero){if((GetAsyncKeyState(0x11)&0x8000)!=0&&(GetAsyncKeyState(0x12)&0x8000)!=0&&(GetAsyncKeyState(0x4B)&0x8000)!=0)Off();Thread.Sleep(80);}});
  t.IsBackground=true;t.Start();return "LOCKED";}
}
`;
const WINPS = "$ErrorActionPreference='SilentlyContinue'\nAdd-Type -TypeDefinition @'\n" + WINCS + "\n'@\n[void][W]::SetProcessDPIAware()\nwhile(($l=[Console]::In.ReadLine()) -ne $null){ $p=$l.Split('|'); $r='ERR'; try{ if($p[0] -match 'lock|alpha'){ $r=[K]::Run($p[0],[int]$p[1]) } else { $r=[W]::Run($p[0],[int]$p[1]) } }catch{}; [Console]::Out.WriteLine($r); [Console]::Out.Flush() }\n[K]::Off()\n";
let onTop = PREFS.top ? PREFS.top === "1" : C.dockOnTop !== false; // bawaan: Dock selalu di atas aplikasi lain (matikan: "dockOnTop": false di config.json)
let gm = null; process.on("exit", () => { if (gm) gm.kill(); });
let wh = null, kunci = false, alpha = Math.max(30, Math.min(100, +PREFS.alpha || 100));
const setKunci = on => { kunci = on; dockAll({ t: "kunci", on, alpha }); };
function winCtl(mode, wait) {
  if (process.platform !== "win32" || !/^(top|notop|left|right|up|down|tall|lock|unlock|alpha)$/.test(mode)) return;
  try {
    if (!wh) {
      wh = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(WINPS, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
      wh.stdin.on("error", () => {}); wh.on("error", () => { wh = null; log("PowerShell tidak bisa dijalankan: posisi dan selalu-di-atas tidak aktif"); }); wh.on("close", () => { wh = null; setKunci(false); });
      wh.stdout.on("data", d => { const o = String(d); if (/UNLOCKED/.test(o)) setKunci(false); else if (/LOCKED/.test(o)) setKunci(true);
        if (/NOWIN/.test(o)) dockAll({ t: "msg", text: "Jendela Dock tidak ditemukan (hanya jendela Dock bawaan yang bisa diatur, bukan tab browser)" }); });
    }
    wh.stdin.write(mode + "|" + (wait | 0) + "\n");
  } catch (e) { wh = null; }
}
// ---- YouTube Live (youtube.js): chat dan Super Chat masuk ke jalur yang sama dengan TikTok (Dock, overlay, Studio, rekap, papan top gift) ----
let YT = null, ytWant = false, ytSt = "stopped", ytWhy = ""; const YTP = x => { try { return require("./youtube.js").parseSource(x); } catch (e) { return x && /youtu|^@|^UC|^[\w-]{11}$/.test(x); } };
// pengguna YouTube dibuat meniru bentuk pengguna TikTok supaya mute, VIP, daftar viewer, dan sorotan tetap jalan; id diberi awalan "yt:" agar tidak bentrok
const ytUser = n => ({ idStr: "yt:" + n.uid, uniqueId: n.name, nickname: n.name, avatarThumb: { urlList: n.avatar ? [n.avatar] : [] }, badgeList: n.mod ? [{ sceneType: 1 }] : [], fansClub: n.member ? { data: { level: 1 } } : undefined });
function ytChat(n) { ST.chat++; if (dup({ common: { msgId: "yt:" + n.id } })) { ST.dup++; return; } chatEv({ user: ytUser(n), p: "yt" }, cut(n.text, 120)); }
function ytSuper(n) { // Super Chat / Super Sticker = gift (nilai rupiah diubah jadi setara koin, lihat ytRate di config.json) + komentarnya kalau ada
  if (dup({ common: { msgId: "yt:" + n.id } })) return;
  const u = ytUser(n), c = n.sup.koin; seenV(u, v => { v.c += c; v.rp += n.sup.rp || 0; }); likeD = 1; sGift(u, "Super Chat", 1, c, 0, n.sup.rp);
  evt({ k: "gift", u: whoU(u), a: img(u.avatarThumb), g: n.sup.label, gi: n.sup.sticker || "", n: 1, c, rp: n.sup.rp, p: "yt" });
  if (n.text) chatEv({ user: u, p: "yt" }, cut(n.text, 120));
}
function ytStart(src) {
  if (!YT) { try { YT = require("./youtube.js")({ log, rate: C.ytRate, kurs: C.ytKurs, onChat: ytChat, onSuper: ytSuper,
    onViewers: v => { if (cnt.yv !== v) { cnt.yv = v; pushCnt(); } if (v > 0 && S && v > S.ypeak) S.ypeak = v; },
    onState: (s, why) => { ytSt = s; ytWhy = why || ""; if (s !== "live" && cnt.yv !== -1) { cnt.yv = -1; pushCnt(); } if (s === "live") sStart(); else if (s === "retry" && !want && /selesai/.test(ytWhy)) sEnd("live YouTube selesai"); /* hanya YouTube dan live-nya tamat: rekap ditutup sendiri */ dockAll({ t: "yt", s, why: ytWhy }); } }); } catch (e) { log("youtube.js tidak ditemukan atau rusak: fitur YouTube mati (" + e.message + ")"); return false; } }
  return YT.start(src);
}
function ytStop() { ytWant = false; if (YT) YT.stop(); }
// ---- Studio (studio.js): target, voting, antrian, undian, timer, pesan layar, aturan OBS. Semua lokal dan ringan ----
let STU = null;
try {
  STU = require("./studio.js")({ dockAll, log, dir: __dirname, WebSocket, fs, path, legacy: PREFS.obs, dropLegacy() { if (PREFS.obs !== undefined) { delete PREFS.obs; savePrefs(); } }, on: () => want || ytWant,
    moment() { if (!S) return null; (S.mo = S.mo || []).push(Date.now()); sTouch(); const t = Math.round((Date.now() - S.t0) / 1000), p = n => String(n).padStart(2, "0"); return { n: S.mo.length, at: p(Math.floor(t / 3600)) + ":" + p(Math.floor(t / 60) % 60) + ":" + p(t % 60) }; } });
} catch (e) { log("studio.js tidak ditemukan atau rusak: fitur Studio mati (" + e.message + ")"); }
let BOT = null;
try { BOT = require("./bot.js")({ url: `http${AMAN}://${server}/api/bot`, key, dir: __dirname, log }); } catch (e) { log("bot.js tidak ditemukan atau rusak: robot AI mati (" + e.message + ")"); }
const stu = (f, ...a) => { if (STU) return STU[f](...a); };

const srv = http.createServer((rq, rs) => {
  if (rq.url === "/" || rq.url.startsWith("/?")) { rs.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); rs.end(fs.readFileSync(path.join(__dirname, "dock.html"))); }
  else if (rq.url === "/logo.png") { try { const b = fs.readFileSync(path.join(__dirname, "logo.png")); rs.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=3600" }); rs.end(b); } catch (e) { rs.writeHead(404); rs.end(); } } // logo opsional untuk kartu rekap
  else if (rq.url === "/viewers.csv" && /^(127\.0\.0\.1|localhost):\d+$/.test(rq.headers.host || "")) { // unduh daftar viewer (absen) untuk Excel
    const f = viewersCsv(); rs.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${f.name}"`, "Cache-Control": "no-store" }); rs.end(f.text);
  }
  else if (/^\/laporan(\?contoh=1)?$/.test(rq.url) && /^(127\.0\.0\.1|localhost):\d+$/.test(rq.headers.host || "") && TREN) { // laporan tren dan jadwal efektif (hanya dari komputer ini)
    let h; try { h = reportHtml(rq.url.includes("contoh")); } catch (e) { h = "<!doctype html><meta charset=utf-8><p>Gagal membuat laporan: " + String(e.message).replace(/[<>&]/g, "") + "</p>"; }
    rs.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:" }); rs.end(h);
  }
  else if (rq.url === "/prefs" && /^(127\.0\.0\.1|localhost):\d+$/.test(rq.headers.host || "")) { // pengaturan Dock: dibaca saat Dock dibuka, ditulis setiap ada perubahan (hanya yang berubah)
    if (rq.method === "GET") { rs.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); rs.end(JSON.stringify(PREFS)); }
    else if (rq.method === "POST" && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(rq.headers.origin || "")) {
      let b = ""; rq.on("data", d => { b += d; if (b.length > 20000) rq.destroy(); });
      rq.on("end", () => { try { const j = JSON.parse(b); if (j && typeof j === "object" && !Array.isArray(j)) { for (const k of PKEYS) if (Object.prototype.hasOwnProperty.call(j, k)) { if (j[k] === null) delete PREFS[k]; else if (typeof j[k] === "string" && j[k].length <= 4000) PREFS[k] = j[k]; } savePrefs(); if (Object.prototype.hasOwnProperty.call(j, "obs")) obsApply(); } rs.writeHead(204); } catch (e) { rs.writeHead(400); } rs.end(); });
    } else { rs.writeHead(403); rs.end(); }
  }
  else if (rq.url === "/sapi") require("./sapi.js").http(rq, rs); // suara Windows (SAPI) untuk TTS Dock
  else if (BOT && BOT.http(rq, rs)) { /* robot AI */ }
  else if (STU && STU.http(rq, rs)) { /* halaman overlay Studio */ }
  else { rs.writeHead(404); rs.end(); }
});
srv.on("error", e => { // dipasang SEBELUM wss: kalau tidak, wss melempar ulang error ini dan pesan di bawah tidak pernah tampil
  if (e.code === "EADDRINUSE") { log("Dock sudah terbuka di jendela lain (port " + PORT + " dipakai). Tutup jendela hitam yang lama, lalu jalankan lagi."); setTimeout(() => process.exit(2), 300); }
  else log("Dock error: " + e.message);
});
const wss = new WebSocket.Server({ noServer: true, maxPayload: 65536, verifyClient: i => /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(i.origin || "") });
let AI = null; try { AI = require("./saran.js")({ url: `http${AMAN}://${server}/api/saran`, key, hist: () => hist, cnt, live: () => status === "live" || ytSt === "live", muted, tanda: id => SET ? SET.label(id) : "", lokal: () => ({ cloud: ready, live: status === "live" || ytSt === "live", widget: stu("klien") || 0 }), prefs: PREFS, save: savePrefs, dockAll, log }); } catch (e) { log("saran.js tidak ditemukan atau rusak: saran AI mati (" + e.message + ")"); }
wss.on("connection", s => {
  docks.add(s); s.on("close", () => docks.delete(s));
  s.send(JSON.stringify({ t: "kunci", on: kunci, alpha }));
  s.send(JSON.stringify({ t: "hello", st: status, sx: statusX, user: username, yt: { s: ytSt, why: ytWhy, src: ytSrc }, hist: hist.filter(e => !(e.k === "chat" && muted(e.uid))), cnt, pin, mutes: muteList(), vips: [...vips.keys()], hl: HL, bad: BAD, cs: CSND, base: "https://" + server, rk: rkNew && lastRecap ? { id: lastRecap.id, start: lastRecap.start, dur: lastRecap.dur } : null, top: onTop, studio: STU ? STU.hello() : null, vw: [...vw].map(([id, v]) => vrow(id, v)) }));
  if (AI) s.send(JSON.stringify(AI.state()));
  if (SET) s.send(JSON.stringify(SET.semua()));
  s.on("message", m => {
    let j; try { j = JSON.parse(m); } catch (e) { return; }
    if (j.cmd === "game") { // buka atau tutup jendela chat untuk main game
      if (process.platform !== "win32") return;
      if (gm) { gm.kill(); return; }
      gm = spawn("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", path.join(__dirname, "overlay-game.ps1"), "-Port", String(PORT)], { windowsHide: true, stdio: "ignore" });
      gm.on("error", () => { gm = null; log("Mode game tidak bisa dibuka"); }); gm.on("close", () => { gm = null; }); return; }
    if (j.cmd === "kunci") { if (process.platform !== "win32") { s.send(JSON.stringify({ t: "msg", text: "Kunci Dock hanya ada di Windows" })); return; } winCtl(j.on ? "lock" : "unlock", j.crop); return; }
    if (j.cmd === "alpha") { alpha = Math.max(30, Math.min(100, j.v | 0)); PREFS.alpha = String(alpha); savePrefs(); winCtl("alpha", alpha); return; }
    if (j.cmd === "ai") { if (AI) AI.cmd(j); return; }
    if (j.cmd === "start") { // TikTok, YouTube, atau keduanya sekaligus
      const u = String(j.user || "").trim().replace(/^@/, ""), y = String(j.yt || "").trim().slice(0, 200), say = text => s.send(JSON.stringify({ t: "msg", text }));
      if (!u && !y) { say("Isi username TikTok dan/atau link live YouTube dulu"); return; }
      if (u && !okUser(u)) { say("Username TikTok hanya boleh huruf, angka, titik, garis bawah"); return; }
      if (y && !YTP(y)) { say("Link YouTube tidak dikenali. Tempel link live (youtube.com/watch?v=...) atau @namakanal"); return; }
      if (u && u !== username) { username = u; save(); }
      if (y !== ytSrc) { ytSrc = y; save(); }
      const fresh = staleV(); if (fresh) { clearV(); log("Daftar viewer live sebelumnya dibersihkan"); }
      if (S && Date.now() - S.last > 600000) sEnd("sesi lama");
      stu("live", fresh);
      if (u) { want = true; downSince = 0; wasLive = false; fails = 0; go(); }
      if (y) { ytWant = true; if (!ytStart(y)) ytWant = false; }
    }
    else if (j.cmd === "vck") { const id = String(j.uid || ""), v = vw.get(id); if (v) { v.ck = j.on ? 1 : 0; vdirty.add(id); vsaveD = 1; } } // tandai sudah diabsen
    else if (j.cmd === "scfg" || j.cmd === "w") stu("msg", j);
    else if (j.cmd === "vreset") { clearV(); log("Daftar viewer dikosongkan"); }
    else if (j.cmd === "stop") stopAll();
    else if (j.cmd === "win") { // posisi jendela Dock; hanya nilai yang dikenal yang diterima
      if (j.m === "toggletop") { onTop = !onTop; PREFS.top = onTop ? "1" : "0"; savePrefs(); winCtl(onTop ? "top" : "notop", 3); dockAll({ t: "win", top: onTop }); }
      else if (/^(left|right|up|down|tall)$/.test(String(j.m))) winCtl(j.m, 3);
    }
    else if (j.cmd === "test" && (j.k === "joinmod" || j.k === "joinfan")) { const m = j.k === "joinmod"; evt({ k: "joinhl", u: m ? "Pak Admin" : "Gita", md: m ? 1 : 0, fl: m ? 0 : 5, h: m ? "mod" : "fan" }, false, { uid: "tes:" + j.k, un: "" }); }
    else if (j.cmd === "test" && j.k === "rekap") s.send(JSON.stringify(recapMsg(sampleRecap(), 0)));
    else if (j.cmd === "test" && j.k === "tren") s.send(JSON.stringify(trendMsg(1)));
    else if (j.cmd === "recap") { // rekap sementara (kalau live berjalan), rekap terakhir, atau rekap lama berdasarkan id
      let R = null, live = 0; const id = String(j.id || "");
      if (id) R = recapGet(id); else if (S) { R = buildRecap(S, Date.now()); live = 1; } else R = lastRecap || (recapList()[0] ? recapGet(recapList()[0]) : null);
      s.send(JSON.stringify(R ? recapMsg(R, live) : { t: "recap", none: 1 })); rkNew = false;
    }
    else if (j.cmd === "rkseen") rkNew = false;
    else if (j.cmd === "trend" || j.cmd === "trendtest") s.send(JSON.stringify(trendMsg(j.cmd === "trendtest")));
    else if (j.cmd === "rkopen") { if (process.platform === "win32") { try { fs.mkdirSync(RK, { recursive: true }); spawn("explorer.exe", [RK], { detached: true, stdio: "ignore" }).on("error", () => {}).unref(); } catch (e) {} } }
    else if (j.cmd === "test" && TEST[j.k]) { const o = { ...TEST[j.k] }; if (o.k !== "chat") evt(o); else { const h = hlOf(o); if (h) o.h = h; evt(o, true, { uid: "tes:" + o.u, un: "" }); } }
    else if (j.cmd === "pin") { // pin komentar ke overlay chat (isi dibersihkan lagi di sini)
      const n = x => Math.max(0, Math.min(999, Math.floor(+x) || 0)), p = { id: Number(j.id) || Date.now(), uid: String(j.uid || "").slice(0, 40), u: cut(j.u, 30), m: cut(j.m, 120), a: typeof j.a === "string" && j.a.startsWith("https://") && j.a.length < 400 ? j.a : "", gl: n(j.gl), fl: n(j.fl), md: j.md ? 1 : 0, h: /^(mod|vip|gift|fan)$/.test(j.h) ? j.h : "" };
      if (p.m) setPin(p, Math.max(0, Math.min(3600, Number(j.secs) || 0)));
    }
    else if (j.cmd === "unpin") setPin(null);
    else if (j.cmd === "mute") { // mins 0 = permanen
      const uid = String(j.uid || "").slice(0, 40), mins = Math.max(0, Math.min(525600, Math.floor(+j.mins) || 0));
      if (!uid) return;
      if (mutes.size >= 500 && !mutes.has(uid)) { s.send(JSON.stringify({ t: "msg", text: "Daftar mute penuh (maks 500). Buka sebagian dulu." })); return; }
      mutes.set(uid, { n: cut(j.u, 30), until: mins ? Date.now() + mins * 60000 : 0 }); save();
      hist = hist.filter(e => !(e.k === "chat" && e.uid === uid)); if (pin && pin.uid === uid) setPin(null);
      dockAll({ t: "mutes", list: muteList() }); log("Mute: " + cut(j.u, 30) + (mins ? " (" + mins + " menit)" : " (permanen)"));
    }
    else if (j.cmd === "unmute") { if (mutes.delete(String(j.uid || ""))) { save(); dockAll({ t: "mutes", list: muteList() }); } }
    else if (j.cmd === "vip") {
      const uid = String(j.uid || "").slice(0, 40); if (!uid) return;
      if (j.on) { if (vips.size >= 500 && !vips.has(uid)) return; vips.set(uid, cut(j.u, 30)); } else vips.delete(uid);
      save(); dockAll({ t: "vips", list: [...vips.keys()] });
    }
  });
});
function findBrowser() {
  if (C.browser && /[\\/]/.test(C.browser) && fs.existsSync(C.browser)) return C.browser; // boleh isi alamat lengkap chrome.exe
  const E = process.env, pf = E.ProgramFiles || "C:\\Program Files", pf86 = E["ProgramFiles(x86)"] || "C:\\Program Files (x86)", la = E.LOCALAPPDATA || "";
  const chrome = [pf, pf86, la].filter(Boolean).map(b => path.join(b, "Google", "Chrome", "Application", "chrome.exe"));
  const edge = [pf86, pf].map(b => path.join(b, "Microsoft", "Edge", "Application", "msedge.exe"));
  return (/edge/i.test(C.browser || "") ? [...edge, ...chrome] : [...chrome, ...edge]).find(p => fs.existsSync(p)) || "";
}
wss.on("error", () => {});
srv.on("upgrade", (rq, sk, hd) => { // satu pintu untuk dua WebSocket lokal: /dock (kontrol) dan /w (overlay Studio)
  const p = String(rq.url || "").split("?")[0];
  if (p === "/dock") wss.handleUpgrade(rq, sk, hd, w => wss.emit("connection", w, rq));
  else if (p === "/w" && STU) STU.upgrade(rq, sk, hd);
  else sk.destroy();
}); // error server sudah ditangani di atas
srv.listen(PORT, "127.0.0.1", () => {
  try { require("./hp.js")({ port: PORT, log }); } catch (e) { log("hp.js tidak ditemukan atau rusak: " + e.message); }
  cloud(); stu("start");
  const url = `http://127.0.0.1:${PORT}/`;
  log("Dock kontrol: " + url);
  if (process.platform !== "win32" || C.openDock === false || process.env.TA_RESTART) return; // saat nyala ulang, Dock lama menyambung sendiri
  const b = findBrowser();
  if (!b) { log("Chrome/Edge tidak ditemukan. Buka manual di browser: " + url); return; }
  spawn(b, ["--app=" + url, "--window-size=440,700"], { detached: true, stdio: "ignore" }).on("error", () => log("Buka manual di browser: " + url)).unref();
  if (onTop) winCtl("top", 25); if (alpha < 100) setTimeout(() => winCtl("alpha", alpha), 8000); // tunggu jendela Dock muncul (maks 25 detik) lalu pasang selalu-di-atas
});

// ---- TikTok (library memakai data v3: komentar = "content", gift = "gift") ----
const cut = (s, n) => { s = typeof s === "string" ? s : ""; return s.length <= n ? s : Array.from(s).slice(0, n).join(""); }; // aman untuk emoji
// emoji bawaan TikTok datang sebagai kode seperti [smile]; ubah ke emoji biasa (padanan terdekat), kode yang tidak dikenal dibiarkan
const EMO = { smile: "🙂", happy: "😄", smileface: "😀", laugh: "😆", joyful: "😂", wink: "😉", cool: "😎", shy: "😊", awkward: "😅", proud: "😏", complacent: "😌", angel: "😇", naughty: "😜", cutey: "🥰", love: "😍", lovely: "😘", loveface: "😘", hug: "🤗", thinking: "🤔", sleep: "😴", drool: "🤤", scowl: "😒", disdain: "🙄", speechless: "😶", pensive: "😔", embarrassed: "😳", surprised: "😲", wow: "😮", scream: "😱", stun: "😵", cry: "😢", sob: "😭", tears: "🥲", angry: "😠", rage: "😡", evil: "😈", clap: "👏", thumbsup: "👍", heart: "❤️", rose: "🌹" };
const emo = t => (typeof t === "string" ? t : "").replace(/\[([a-z_]{2,16})\]/gi, (x, k) => EMO[k.toLowerCase()] || x);
const whoU = u => cut(u && (u.nickname || u.displayId || u.uniqueId), 30), who = d => whoU(d.user);
// pilih alamat gambar yang bisa tampil di Chrome/OBS (utamakan https + webp/jpeg/png; format heic tidak tampil)
const pick = l => (Array.isArray(l) ? l : []).find(u => /^https:/.test(u) && /\.(webp|jpe?g|png)(\?|$)/i.test(u)) || (Array.isArray(l) ? l : []).find(u => /^https:/.test(u)) || (l && l[0]) || "";
const img = i => (i && (pick(i.urlList) || i.giftPictureUrl)) || "";
const pic = d => img(d.user && (d.user.avatarThumb || d.user.avatarMedium || d.user.avatarLarge));
// level gifter (user grade) dan level fan club; cadangan dari badgeList bila field utama kosong
const badgeLv = (u, sc) => { const b = ((u && u.badgeList) || []).find(x => x && x.sceneType === sc && x.privilegeLogExtra && Number(x.privilegeLogExtra.level) > 0); return b ? Number(b.privilegeLogExtra.level) : 0; };
const gifterLv = u => Number(u && u.payGrade && u.payGrade.level) || badgeLv(u, 8) || 0;
const clubLv = u => Number(u && u.fansClub && u.fansClub.data && u.fansClub.data.level) || Number(u && u.fansClubInfo && u.fansClubInfo.fansLevel) || badgeLv(u, 10) || 0;
const isMod = u => ((u && u.badgeList) || []).some(x => x && (x.sceneType === 1 || /moderator/i.test(String(x.badgeType || x.type || "")))); // lencana moderator
const uidOf = u => String((u && (u.idStr || u.userId)) || (u && (u.displayId || u.uniqueId || u.nickname)) || "").slice(0, 40); // id tetap pengguna (nama tampilan bisa kembar/berubah)
const modSeen = new Set();
// ---- peran moderator / fan club: diingat (state.json) supaya saat orang itu masuk live langsung dikenali, walau kabar "masuk" dari TikTok tidak membawa lencana ----
function noteRole(id, u, auth) { // auth = dari komentar (data lengkap): boleh mencabut peran; selain itu hanya menambah
  if (!id) return;
  const md = isMod(u) ? 1 : 0, fl = clubLv(u), r = roles.get(id);
  if (!md && !fl) { if (auth && r) { roles.delete(id); save(); } return; }
  const n = { n: whoU(u) || (r && r.n) || "", md: auth ? md : (md || (r ? r.md : 0)), fl: auth ? fl : (fl || (r ? r.fl : 0)) };
  if (r && r.md === n.md && r.fl === n.fl) return;
  if (!r && roles.size >= 400) roles.delete(roles.keys().next().value);
  roles.set(id, n); save();
}
const joinAt = new Map(); // uid -> kapan terakhir disorot (orang yang sama tidak disorot lagi dalam 10 menit)
function joinEv(d) { // moderator atau anggota fan club masuk: baris sorotan di Dock saja (tidak dikirim ke OBS)
  const u = d.user || {}, uid = uidOf(u), un = cut(u.displayId || u.uniqueId, 30);
  if (!uid || (un && username && un.toLowerCase() === username.toLowerCase()) || muted(uid)) return;
  const r = roles.get(uid), md = ((r && r.md) || isMod(u)) ? 1 : 0, fl = Math.max(r ? r.fl : 0, clubLv(u));
  if (!md && !fl) return;
  const name = who(d); sRole(uid, name, md, fl);
  const n = Date.now(), t = joinAt.get(uid); if (t && n - t < 600000) return;
  joinAt.set(uid, n); if (joinAt.size > 500) joinAt.clear();
  evt({ k: "joinhl", u: name, a: pic(d), md, fl, h: md ? "mod" : "fan" }, false, { uid, un });
}
// ---- daftar viewer (untuk absen): siapa saja yang terlihat di live ini ----
// TikTok tidak memberi daftar penonton lengkap. Daftar ini dibangun dari orang yang masuk, komentar, like, follow, share, gift,
// dan penonton teratas yang dikirim TikTok. Tidak ada kabar "keluar", jadi "aktif" = terlihat dalam 10 menit terakhir.
const VWF = path.join(__dirname, "viewers.json"), VMAX = 5000, vw = new Map(), vdirty = new Set(); // vw: uid -> { u nama, un username, t0 pertama terlihat, t1 terakhir terlihat, ch komentar, c koin, f follow, s share, l like, j masuk, ck sudah diabsen }
let vsaveD = 0;
const vNew = () => ({ a: "", u: "", un: "", t0: 0, t1: 0, ch: 0, c: 0, rp: 0, f: 0, s: 0, l: 0, j: 0, ck: 0 });
const vrow = (id, v) => ({ id, u: v.u, un: v.un, t0: v.t0, t1: v.t1, ch: v.ch, c: v.c, f: v.f, s: v.s, l: v.l, j: v.j, ck: v.ck });
const staleV = () => { let m = 0; for (const v of vw.values()) if (v.t1 > m) m = v.t1; return vw.size > 0 && Date.now() - m > 6 * 3600 * 1000; }; // daftar lama (live sebelumnya) dibersihkan
try {
  const j = JSON.parse(fs.readFileSync(VWF, "utf8")), n = x => Math.max(0, Math.floor(+x) || 0);
  if (Array.isArray(j)) for (const r of j.slice(0, VMAX)) {
    if (!Array.isArray(r) || typeof r[0] !== "string" || !r[0] || !r[1] || typeof r[1] !== "object") continue;
    const v = r[1]; vw.set(r[0].slice(0, 40), { u: cut(v.u, 30), un: cut(v.un, 30), t0: n(v.t0), t1: n(v.t1), ch: n(v.ch), c: n(v.c), rp: n(v.rp), f: v.f ? 1 : 0, s: n(v.s), l: n(v.l), j: v.j ? 1 : 0, ck: v.ck ? 1 : 0 });
  }
} catch (e) {}
if (staleV()) vw.clear();
function saveV() { vsaveD = 0; const tmp = VWF + ".tmp"; try { fs.writeFileSync(tmp, JSON.stringify([...vw].map(([k, { a, ...v }]) => [k, v]))); fs.renameSync(tmp, VWF); } catch (e) { log("Gagal menyimpan viewers.json: " + e.message); } }
function clearV() { vw.clear(); vdirty.clear(); vsaveD = 1; likeD = 1; dockAll({ t: "vw", reset: 1, rows: [] }); }
let SET = null; try { SET = require("./setia.js")({ fs, path, dir: __dirname, dockAll, log }); } catch (e) { log("setia.js tidak ditemukan atau rusak: penanda penonton setia mati (" + e.message + ")"); }
function seenV(u, f) { // f = fungsi kecil untuk menambah hitungan orang itu
  const id = uidOf(u); if (!id) return;
  const un = cut(u.displayId || u.uniqueId, 30); if (un && username && un.toLowerCase() === username.toLowerCase()) return; // akun host sendiri tidak dihitung
  if (!roles.has(id) && !noRole.has(id)) { noteRole(id, u); if (!roles.has(id)) { if (noRole.size > 3000) noRole.clear(); noRole.add(id); } } // sekali per orang: apakah mod/fan club?
  const now = Date.now(); let v = vw.get(id);
  if (!v) { if (vw.size >= VMAX) return; v = vNew(); v.t0 = now; vw.set(id, v); }
  v.t1 = now; const nm = whoU(u); if (nm) v.u = nm; if (un) v.un = un;
  if (!v.a) { const a = img(u.avatarThumb || u.avatarMedium || u.avatarLarge); if (a.startsWith("https://") && a.length < 400) v.a = a; } // foto profil untuk papan top like (tidak disimpan ke file)
  if (f) f(v);
  if (SET) SET.lihat(id, v.u);
  vdirty.add(id); vsaveD = 1;
}
setInterval(() => { // kirim perubahan ke dock tiap 2 detik (dikumpulkan, bukan satu per satu supaya laptop tetap ringan)
  if (!vdirty.size) return;
  if (!docks.size) { vdirty.clear(); return; }
  const rows = []; for (const id of vdirty) { const v = vw.get(id); if (v) rows.push(vrow(id, v)); }
  vdirty.clear(); if (rows.length) dockAll({ t: "vw", rows });
}, 2000);
setInterval(() => { if (vsaveD) saveV(); }, 20000);
// ---- leaderboard (overlay /overlay-leaderboard = top like, /overlay-topgift = top gift): 10 teratas per penonton, dikirim ke cloud hanya kalau berubah, paling cepat tiap 5 detik ----
let likeD = 1, bdLast = "";
function topViewers(key) { // yang dimute tidak ikut; urutan seri = yang lebih dulu terlihat
  const top = [];
  for (const [id, v] of vw) {
    if (v[key] <= 0 || (top.length === 10 && v[key] <= top[9][1][key]) || muted(id)) continue;
    top.push([id, v]); top.sort((a, b) => b[1][key] - a[1][key] || a[1].t0 - b[1].t0); if (top.length > 10) top.pop();
  }
  return top.map(([id, v]) => ({ i: id, u: v.u || v.un || "?", a: v.a || "", n: v[key] }));
}
setInterval(() => {
  if (!likeD) return; likeD = 0;
  const r = topViewers("l"), g = topViewers("c"), k = JSON.stringify([r, g].map(a => a.map(x => [x.i, x.u, x.n, x.a])));
  if (k === bdLast) return; bdLast = k; send({ k: "board", r, g });
}, 5000);
function viewersCsv() {
  const q = x => { x = String(x ?? ""); if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; return /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }; // aman dibuka di Excel
  const p = n => String(n).padStart(2, "0"), f = t => { const d = new Date(t); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  const head = ["No", "Username", "Nama", "Pertama terlihat", "Terakhir terlihat", "Masuk", "Komentar", "Koin", "Follow", "Share", "Like", "Sudah diabsen", "Platform", "Super Chat (Rp)"]; // kolom baru di paling kanan supaya tabel lama tidak bergeser
  const body = [...vw].sort((a, b) => a[1].t0 - b[1].t0).map(([id, v], i) => { const yt = id.startsWith("yt:"); return [i + 1, v.un, v.u, f(v.t0), f(v.t1), v.j ? "ya" : "", v.ch, yt ? 0 : v.c, v.f ? "ya" : "", v.s, v.l, v.ck ? "ya" : "", yt ? "YouTube" : "TikTok", yt ? v.rp : 0].map(q).join(","); }); // Koin = koin TikTok saja; Super Chat di kolom sendiri
  return { name: `absen-${username || "live"}-${f(Date.now()).slice(0, 10)}.csv`, text: "\ufeff" + [head.join(","), ...body].join("\r\n") };
}
function chatEv(d, m) { // komentar & stiker: cek mute, hitung sorotan, lalu kirim
  const u = d.user || {}, uid = uidOf(u);
  seenV(u, v => { v.ch++; }); // tetap dihitung hadir walau dimute
  if (uid && muted(uid)) { ST.mute++; return; }
  const o = { k: "chat", u: who(d), a: pic(d), m, gl: gifterLv(u), fl: clubLv(u) }; if (d.p) o.p = d.p;
  if (isMod(u)) { o.md = 1; if (uid && !modSeen.has(uid) && modSeen.size < 50) { modSeen.add(uid); log("Moderator terdeteksi: " + o.u); } }
  if (uid && vips.has(uid)) o.vp = 1;
  noteRole(uid, u, true); sChat(u, o.u, o.md ? 1 : 0, o.fl);
  const h = hlOf(o); if (h) o.h = h;
  evt(o, h ? hiOk() : chatOk(), { uid, un: cut(u.displayId || u.uniqueId, 30) }); // komentar tersorot punya batas sendiri (lebih longgar) supaya tidak hilang saat ramai
}
const gate = ms => { let t = 0; return () => { const n = Date.now(); if (n - t < ms) return false; t = n; return true; }; };
const ST = { chat: 0, dup: 0, mute: 0, empty: 0 }; // hitungan komentar (dicatat tiap 10 menit di jendela hitam)
const seen = new Map(); // id pesan yang sudah diproses (menahan pesan ganda saat TikTok mengirim ulang)
const dup = (d, alt) => { const id = (d.common && d.common.msgId) || alt; if (!id) return false; const n = Date.now(), t = seen.get(id); if (t !== undefined && (id !== alt || n - t < 3000)) return true; seen.set(id, n); if (seen.size > 400) [...seen.keys()].slice(0, 200).forEach(k => seen.delete(k)); return false; };
const chatOk = gate(500), hiOk = gate(200);
// Heart Me = gift bernama "Heart Me" (diketahui dari nama, atau id angka). Nama/id lain boleh ditambah di config.json: "heartMe": ["nama atau id"]
const HM = new Set(["heart me", ...(Array.isArray(C.heartMe) ? C.heartMe : []).map(x => String(x).trim().toLowerCase())]), seenG = new Set();
let likes = 0, likeUser = "", dbg = 0; const lk = new Set();
setInterval(() => { if (lk.size) { dockAll({ t: "lk", u: [...lk] }); lk.clear(); } }, 1500);
setInterval(() => { if (likes) { evt({ k: "like", u: likeUser, n: likes }); likes = 0; } }, 5000); // like ke overlay digabung per 5 detik

// ---- rekap live otomatis: selama live hanya menghitung angka dan beberapa daftar kecil (ringan); saat live selesai atau Stop disimpan ke folder rekap/ (.txt dan .json) dan ditampilkan di Dock ----
const RK = path.join(__dirname, "rekap"), RKMAX = 120, RKRUN = path.join(RK, "berjalan.json");
let S = null, lastRecap = null, rkNew = false;
const newS = () => { const n = Date.now(); return { t0: n, last: n, peak: 0, peakAt: 0, tl: [], tlAt: 0, tlStep: 60000, likes: 0, coin: 0, gifts: 0, hm: 0, follows: 0, shares: 0, chats: 0, drops: 0, down: 0, bk: new Map(), gf: new Map(), gn: new Map(), cm: new Map(), fo: [], mods: new Map(), fans: new Map(), ysc: 0, ysn: 0, ypeak: 0, cmN: 0, cmT: 0, bus: { t: 0, n: 0 } }; };
const sTouch = () => { if (S) S.last = Date.now(); };
const BKMS = 1800000; // rekap menyimpan hitungan per 30 menit supaya bisa dianalisis jam mana yang paling efektif (Tren dan laporan)
function sB(key, n, at) { if (!S) return; const k = Math.floor((at || Date.now()) / BKMS) * BKMS; let b = S.bk.get(k); if (!b) { b = { c: 0, f: 0, m: 0, l: 0, s: 0, vs: 0, vn: 0, vp: 0 }; S.bk.set(k, b); } b[key] += n; }
function sStart() { if (!S) { S = newS(); cnt.like = cnt.follow = cnt.share = cnt.coin = cnt.ysc = 0; pushCnt(); log("Rekap live dimulai"); }
  else if (downSince) S.down += Date.now() - downSince;
  sTouch(); } // sesi baru = hitungan like/follow/share/koin/Super Chat mulai dari nol lagi
function sGift(u, name, n, c, hm, rp) { // rp ada = Super Chat YouTube (dihitung terpisah dari koin TikTok; peringkat tetap memakai setara koin)
  if (!S) return; sTouch();
  if (rp === undefined) { S.gifts++; S.coin += c; sB("c", c); if (hm) S.hm += n; } else { S.ysn++; S.ysc += rp; }
  const id = uidOf(u) || "?"; let g = S.gf.get(id); if (!g && S.gf.size < 3000) { g = { u: "", c: 0 }; S.gf.set(id, g); } if (g) { g.u = whoU(u) || g.u; g.c += c; }
  let t = S.gn.get(name); if (!t && S.gn.size < 200) { t = { n: 0, c: 0 }; S.gn.set(name, t); } if (t) { t.n += n; t.c += c; }
}
function sRole(id, name, md, fl) { if (!S) return; if (md && (S.mods.size < 100 || S.mods.has(id))) S.mods.set(id, name); if (fl > 0 && (S.fans.size < 300 || S.fans.has(id))) S.fans.set(id, { u: name, l: fl }); }
function sChat(u, name, md, fl) {
  if (!S) return; const now = Date.now(); S.last = now; S.chats++; sB("m", 1);
  const id = uidOf(u) || name; let m = S.cm.get(id); if (!m && S.cm.size < 3000) { m = { u: name, n: 0 }; S.cm.set(id, m); } if (m) m.n++;
  const mi = Math.floor(now / 60000); if (mi !== S.cmT) { S.cmT = mi; S.cmN = 0; } if (++S.cmN > S.bus.n) S.bus = { t: mi * 60000, n: S.cmN }; // menit paling ramai
  sRole(id, name, md, fl);
}
function sView(v) { // contoh jumlah penonton paling cepat tiap 1 menit (maks 600 titik; kalau lebih, diperjarang)
  if (!S) return; const n = Date.now(); S.last = n; if (v > S.peak) { S.peak = v; S.peakAt = n; } sB("vs", v, n); sB("vn", 1, n); { const b = S.bk.get(Math.floor(n / BKMS) * BKMS); if (b && v > b.vp) b.vp = v; }
  if (n - S.tlAt >= S.tlStep) { S.tlAt = n; S.tl.push([n, v]); if (S.tl.length > 600) { S.tl = S.tl.filter((_, i) => i % 2 === 0); S.tlStep *= 2; } }
}
function buildRecap(s, end) {
  const top = (m, f, n) => [...m.values()].sort((a, b) => f(b) - f(a)).slice(0, n), p = n => String(n).padStart(2, "0"), d = new Date(s.t0);
  const tl = s.tl.map(([t, v]) => [Math.round((t - s.t0) / 1000), v]), avg = tl.length ? Math.round(tl.reduce((a, x) => a + x[1], 0) / tl.length) : 0;
  let seen = 0; for (const v of vw.values()) if (v.t1 >= s.t0) seen++;
  return { v: 2, id: `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`, user: username, start: s.t0, end, dur: Math.max(0, end - s.t0),
    peak: s.peak, peakAt: s.peakAt, avg, ypeak: s.ypeak, ysc: s.ysc, ysn: s.ysn, tl, likes: s.likes, coin: s.coin, gifts: s.gifts, hm: s.hm, follows: s.follows, shares: s.shares, chats: s.chats, chatters: s.cm.size, seen,
    topGifters: top(s.gf, x => x.c, 5).map(x => ({ u: x.u, c: x.c })), topGifts: [...s.gn].sort((a, b) => b[1].c - a[1].c).slice(0, 5).map(([g, x]) => ({ g, n: x.n, c: x.c })),
    topChatters: top(s.cm, x => x.n, 5).map(x => ({ u: x.u, n: x.n })), busy: s.bus, mods: [...s.mods.values()].slice(0, 30), modsN: s.mods.size,
    fans: [...s.fans.values()].sort((a, b) => b.l - a.l).slice(0, 30), fansN: s.fans.size, newFollowers: s.fo.slice(0, 50), drops: s.drops, down: s.down, mo: (s.mo || []).slice(0, 200).map(t => Math.round((t - s.t0) / 1000)),
    bk: [...s.bk].sort((a, b) => a[0] - b[0]).map(([t, b]) => [t, b.c, b.f, b.m, b.l, b.s, b.vn ? Math.round(b.vs / b.vn) : 0, b.vp]) }; // per 30 menit: [mulai, koin, follow, komentar, like, share, rata2 penonton, puncak penonton]
}
function recapText(R) { // ringkasan teks yang enak dibaca (juga untuk disalin dari Dock); tahan terhadap field yang kosong
  const N = n => Number(n || 0).toLocaleString("id-ID"), p = n => String(n).padStart(2, "0"), hm = t => { const d = new Date(t); return p(d.getHours()) + ":" + p(d.getMinutes()); };
  const du = ms => { const m = Math.round((Number(ms) || 0) / 60000), h = Math.floor(m / 60); return (h ? h + " jam " : "") + (m % 60) + " menit"; }, A = x => (Array.isArray(x) ? x : []), L = [];
  L.push("REKAP LIVE @" + (R.user || "-"));
  L.push(new Date(R.start).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + ", " + hm(R.start) + " - " + hm(R.end) + " (" + du(R.dur) + ")");
  if (R.cut) L.push("(dibuat dari data terakhir karena aplikasi tertutup tanpa Stop)");
  L.push("", "PENONTON", "- Puncak " + (R.ypeak ? "TikTok " : "") + N(R.peak) + (R.peak && R.peakAt ? " (pukul " + hm(R.peakAt) + ")" : "") + ", rata-rata " + N(R.avg), "- Orang yang terlihat di live: " + N(R.seen), ...(R.ypeak ? ["- Puncak penonton YouTube: " + N(R.ypeak)] : []), "",
    "PEROLEHAN", "- Koin TikTok: " + N(R.coin) + " dari " + N(R.gifts) + " gift" + (R.hm ? " (Heart Me " + N(R.hm) + "x)" : ""), ...(R.ysn ? ["- Super Chat YouTube: Rp" + N(R.ysc) + " dari " + N(R.ysn) + " Super Chat"] : []), "- Follow baru: " + N(R.follows) + ", share: " + N(R.shares) + ", like: " + N(R.likes), "- Komentar: " + N(R.chats) + " dari " + N(R.chatters) + " orang");
  if (R.busy && R.busy.n) L.push("- Paling ramai: pukul " + hm(R.busy.t) + " (" + N(R.busy.n) + " komentar dalam semenit)");
  const sec = (t, rows) => { if (rows.length) L.push("", t, ...rows.map((x, i) => (i + 1) + ". " + x)); };
  sec("TOP GIFTER", A(R.topGifters).map(x => x.u + " - " + N(x.c) + " koin"));
  sec("GIFT TERBANYAK", A(R.topGifts).map(x => x.g + " - " + N(x.n) + "x (" + N(x.c) + " koin)"));
  sec("TOP KOMENTATOR", A(R.topChatters).map(x => x.u + " - " + N(x.n) + " komentar"));
  if (A(R.mods).length) L.push("", "MODERATOR YANG HADIR (" + N(R.modsN) + ")", A(R.mods).join(", ") + (R.modsN > R.mods.length ? " dan lainnya" : ""));
  if (A(R.fans).length) L.push("", "FAN CLUB YANG HADIR (" + N(R.fansN) + ")", A(R.fans).map(x => x.u + " (Lv " + x.l + ")").join(", ") + (R.fansN > R.fans.length ? " dan lainnya" : ""));
  if (A(R.newFollowers).length) L.push("", "FOLLOW BARU", A(R.newFollowers).join(", ") + (R.follows > R.newFollowers.length ? " dan " + N(R.follows - R.newFollowers.length) + " lainnya" : ""));
  if (A(R.mo).length) { const t = x => p(Math.floor(x / 3600)) + ":" + p(Math.floor(x / 60) % 60) + ":" + p(x % 60); L.push("", "MOMEN YANG DITANDAI (" + R.mo.length + ")", A(R.mo).map(t).join(", ")); }
  if (R.drops) L.push("", "KONEKSI", "Terputus " + R.drops + " kali, total sekitar " + du(R.down));
  return L.join("\n");
}
function saveRecap(R) {
  try {
    fs.mkdirSync(RK, { recursive: true });
    const base = path.join(RK, "rekap-" + R.id), w = (f, t) => { const tmp = f + ".tmp"; fs.writeFileSync(tmp, t); fs.renameSync(tmp, f); };
    w(base + ".json", JSON.stringify(R)); w(base + ".txt", "\ufeff" + recapText(R).replace(/\n/g, "\r\n"));
    fs.readdirSync(RK).filter(f => /^rekap-\d{8}-\d{6}\.json$/.test(f)).sort().slice(0, -RKMAX).forEach(f => { for (const x of [f, f.replace(/\.json$/, ".txt")]) try { fs.unlinkSync(path.join(RK, x)); } catch (e) {} }); // simpan 60 terakhir
  } catch (e) { log("Gagal menyimpan rekap: " + e.message); }
}
const recapList = () => { try { return fs.readdirSync(RK).filter(f => /^rekap-\d{8}-\d{6}\.json$/.test(f)).sort().reverse().slice(0, 15).map(f => f.slice(6, -5)); } catch (e) { return []; } };
const recapMsg = (R, live) => ({ t: "recap", r: R, text: recapText(R), list: recapList(), live });
function recapGet(id) { if (!/^\d{8}-\d{6}$/.test(id)) return null; try { const R = JSON.parse(fs.readFileSync(path.join(RK, "rekap-" + id + ".json"), "utf8")); return R && typeof R.start === "number" && typeof R.end === "number" ? R : null; } catch (e) { return null; } }
let TREN = null; try { TREN = require("./tren.js"); } catch (e) { log("tren.js tidak ditemukan atau rusak: fitur Tren dan Laporan mati (" + e.message + ")"); }
const trendMsg = sample => { // analisis semua rekap (atau data contoh) untuk panel Tren di Dock
  if (!TREN) return { t: "trend", err: "Berkas tren.js tidak ditemukan di folder listener." };
  try { const now = Date.now(), T = TREN.analyze(sample ? TREN.sample(now) : TREN.loadAll(RK), now); return { t: "trend", tr: T, text: TREN.text(T, sample ? "contoh" : username), sample: sample ? 1 : 0 }; }
  catch (e) { log("Gagal membuat tren: " + e.message); return { t: "trend", err: "Gagal menganalisis rekap: " + e.message }; }
};
function reportHtml(sample) { // halaman laporan lengkap (dibuka dari Dock); laporan asli juga disimpan sebagai rekap/laporan-tren.html
  const now = Date.now(), T = TREN.analyze(sample ? TREN.sample(now) : TREN.loadAll(RK), now), h = TREN.html(T, sample ? "contoh" : username, sample);
  if (!sample) try { fs.mkdirSync(RK, { recursive: true }); fs.writeFileSync(path.join(RK, "laporan-tren.html"), h); } catch (e) {}
  return h;
}
function sEnd(why) {
  if (!S) return; const s = S; S = null;
  try { fs.unlinkSync(RKRUN); } catch (e) {}
  if (s.last - s.t0 < 30000 && !(s.chats + s.gifts + s.follows)) { log("Sesi terlalu singkat, rekap tidak dibuat"); return; }
  const R = buildRecap(s, s.last); saveRecap(R); lastRecap = R; rkNew = true;
  log("Rekap live disimpan (" + why + "): rekap\\rekap-" + R.id + ".txt");
  dockAll({ ...recapMsg(R, 0), fresh: 1 });
}
function sampleRecap() { // contoh untuk melihat tampilan (tombol Tes > Contoh rekap); tidak disimpan
  const now = Date.now(), t0 = now - 9000000, tl = []; for (let i = 0; i < 150; i++) tl.push([i * 60, Math.round(40 + 60 * Math.sin(i / 18) + i * 0.8)]);
  return { v: 1, id: "contoh", user: username || "contoh", start: t0, end: now, dur: now - t0, peak: 187, peakAt: t0 + 4200000, avg: 96, ypeak: 64, ysc: 150000, ysn: 3, tl, likes: 8421, coin: 5230, gifts: 74, hm: 6, follows: 31, shares: 12, chats: 640, chatters: 118, seen: 402,
    topGifters: [{ u: "Budi", c: 1800 }, { u: "Ani", c: 960 }, { u: "Citra", c: 410 }], topGifts: [{ g: "Rose", n: 40, c: 40 }, { g: "Lion", n: 2, c: 858 }], topChatters: [{ u: "Eko", n: 44 }, { u: "Gita", n: 31 }],
    busy: { t: t0 + 4300000, n: 38 }, mods: ["Pak Admin"], modsN: 1, fans: [{ u: "Gita", l: 5 }, { u: "Dewi", l: 2 }], fansN: 2, newFollowers: ["Ani", "Dedi", "Sari"], drops: 1, down: 95000 };
}
setInterval(() => { // simpan sementara tiap 1 menit: kalau jendela hitam tertutup tanpa Stop, rekap tetap bisa dibuat saat aplikasi dibuka lagi
  if (!S) return;
  try { fs.mkdirSync(RK, { recursive: true }); const tmp = RKRUN + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(buildRecap(S, S.last))); fs.renameSync(tmp, RKRUN); } catch (e) {}
}, 60000);
try { // sisa sesi yang belum sempat ditutup (aplikasi tertutup mendadak)
  if (fs.existsSync(RKRUN)) {
    const R = JSON.parse(fs.readFileSync(RKRUN, "utf8")); fs.unlinkSync(RKRUN);
    if (R && typeof R.start === "number" && typeof R.end === "number" && R.dur >= 30000 && /^\d{8}-\d{6}$/.test(R.id || "")) { R.cut = 1; saveRecap(R); lastRecap = R; rkNew = true; log("Rekap live sebelumnya (aplikasi tertutup tanpa Stop) dibuat dari data terakhir"); }
  }
} catch (e) {}
["SIGINT", "SIGHUP", "SIGBREAK"].forEach(sg => process.on(sg, () => { try { if (S) sEnd("ditutup"); } catch (e) {} process.exit(0); })); // jendela hitam ditutup: simpan rekap dulu

// penonton masuk: hanya dikirim ke dock sebagai teks 1 baris (tidak ke cloud, tidak disimpan)
function go() {
  if (conn || !want) return;
  const c = conn = new TikTokLiveConnection(username, signApiKey ? { signApiKey } : {});
  const on = (e, fn) => c.on(e, d => { if (conn === c) fn(d); });
  on(WebcastEvent.GIFT, d => {
    const g = d.gift || d.giftDetails || {};
    if (dup(d)) return;
    if ((g.type ?? g.giftType) === 1 && !d.repeatEnd) return; // streak masih jalan: tunggu hasil akhir
    const n = d.repeatCount || 1, nm = cut(g.name || g.giftName, 30), id = String(g.id ?? g.giftId ?? d.giftId ?? "");
    if (nm && !seenG.has(nm) && seenG.size < 200) { seenG.add(nm); log("Gift terlihat: " + nm + (id ? " (id " + id + ")" : "")); } // sekali per nama gift, untuk mengecek nama/id Heart Me
    if (HM.has(nm.trim().replace(/\s+/g, " ").toLowerCase()) || (id && HM.has(id))) { const c = (g.diamondCount || 1) * n; seenV(d.user, v => { v.c += c; }); likeD = 1; sGift(d.user, "Heart Me", n, c, 1); evt({ k: "heartme", u: who(d), a: pic(d), n, c }); return; }
    const c = (g.diamondCount || 0) * n; seenV(d.user, v => { v.c += c; }); likeD = 1; sGift(d.user, nm || "Gift", n, c, 0);
    evt({ k: "gift", u: who(d), a: pic(d), g: nm, gi: img(g.image || g.icon || g.giftImage), n, c });
  });
  on(WebcastEvent.FOLLOW, d => { if (dup(d)) return; seenV(d.user, v => { v.f = 1; }); if (S) { S.follows++; sTouch(); sB("f", 1); if (S.fo.length < 50) S.fo.push(who(d)); } evt({ k: "follow", u: who(d), a: pic(d) }); });
  on(WebcastEvent.SHARE, d => { if (dup(d)) return; seenV(d.user, v => { v.s++; }); if (S) { S.shares++; sTouch(); sB("s", 1); } evt({ k: "share", u: who(d), a: pic(d) }); });
  on(WebcastEvent.LIKE, d => {
    const n = Number(d.count ?? d.likeCount) || 1, t = Number(d.total ?? d.totalLikeCount) || 0;
    seenV(d.user, v => { v.l += n; }); likeD = 1; if (S) { S.likes += n; sTouch(); sB("l", n); }
    likes += n; likeUser = who(d); if (lk.size < 15) lk.add(likeUser); if (t > 0) cnt.like = t; else cnt.like += n; pushCnt(); stu("like", n, cnt.like);
  });
  on(WebcastEvent.CHAT, d => {
    ST.chat++;
    if (dup(d, "c|" + who(d) + "|" + cut(d.content, 60))) { ST.dup++; return; }
    const m = cut(emo(d.content), 120) || cut(emo(d.comment), 120);
    if (!m) ST.empty++;
    if (!m && dbg++ < 3) log("Komentar kosong, isi data: " + JSON.stringify(d).slice(0, 300));
    chatEv(d, m);
  });
  on(WebcastEvent.EMOTE, d => chatEv(d, "[stiker]"));
  on(WebcastEvent.STREAM_END, () => sEnd("live selesai"));
  on(WebcastEvent.MEMBER, d => { seenV(d.user, v => { v.j = 1; }); dockAll({ t: "join", u: who(d) }); joinEv(d); });
  on(WebcastEvent.ROOM_USER, d => {
    const v = Number(d.total ?? d.viewerCount ?? d.totalUser); if (v >= 0) { cnt.viewer = v; pushCnt(); sView(v); }
    const top = d.topViewers || d.ranksList || d.ranks; if (Array.isArray(top)) top.slice(0, 30).forEach(r => r && r.user && seenV(r.user)); // penonton teratas pasti sedang menonton
  });
  c.on(ControlEvent.ERROR, e => log("Error: " + ((e && e.message) || e)));
  c.on(ControlEvent.DISCONNECTED, () => { if (conn === c && S) S.drops++; log("Terputus."); lastWhy = "koneksi putus"; drop(c, 3000); }); // coba tersambung lagi lebih cepat (dulu 10 detik); jeda makin lama kalau gagal terus
  setStatus("connecting");
  c.connect().then(() => { if (conn === c) { try { sStart(); fails = 0; downSince = 0; wasLive = true; lastWhy = ""; setPin(null); setStatus("live"); log("Terhubung ke live @" + username); } catch (e) { log("Error setelah tersambung: " + e.message); } } })
    .catch(e => { const m = String((e && e.message) || e); lastWhy = /offline|not.*live|ended|finished|room.*(id|not)/i.test(m) ? "akun sedang tidak live" : cut(m, 70); if (S && lastWhy === "akun sedang tidak live") sEnd("live selesai"); log("Belum bisa tersambung: " + m + " (pastikan sedang live)"); drop(c, 15000); });
}
function drop(c, ms) {
  if (conn !== c) return;
  conn = null; try { c.disconnect(); } catch (e) {}
  if (want) { if (!downSince) downSince = Date.now(); waitMs = Math.min(60000, ms + 5000 * fails++); setStatus("retry"); timer = setTimeout(go, waitMs); } else { downSince = 0; setStatus("stopped"); } // makin sering gagal, makin lama jedanya (maks 60 detik)
}
function stopAll() {
  if (S) { sTouch(); sEnd("stop"); }
  ytStop();
  want = false; clearTimeout(timer); downSince = 0; wasLive = false;
  const c = conn; conn = null; if (c) { try { c.disconnect(); } catch (e) {} }
  setPin(null); setStatus("stopped"); if (vsaveD) saveV(); log("Dihentikan.");
}
if (C.autoStart && username) { want = true; go(); }
if (C.autoStart && ytSrc) { ytWant = true; if (!ytStart(ytSrc)) ytWant = false; }
setInterval(() => { if (conn && (ST.chat || ST.mute)) log("Komentar 10 menit terakhir: masuk " + ST.chat + ", dobel " + ST.dup + ", kosong " + ST.empty + ", dimute " + ST.mute); ST.chat = ST.dup = ST.mute = ST.empty = 0; }, 600000);
