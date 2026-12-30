// Pemeriksaan kecocokan library TikTok dengan listener.js (dipakai update.bat; boleh dijalankan sendiri).
// Cara pakai: node cek-library.js [folder yang berisi node_modules]
// Tidak menyambung ke TikTok sama sekali: hanya memastikan library bisa dimuat dan semua yang dipakai listener.js masih ada.
const fs = require("fs"), path = require("path");
const VER = process.argv[2] === "--versi"; // node cek-library.js --versi [folder] -> hanya mencetak versi library terpasang ("-" kalau tidak ada)
const dir = path.resolve((VER ? process.argv[3] : process.argv[2]) || __dirname);
const verOf = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, "node_modules", "tiktok-live-connector", "package.json"), "utf8")).version || "-"; } catch (e) { return "-"; } };
if (VER) { console.log(verOf()); process.exit(0); }
const out = [], bad = [];
const ok = t => out.push("  [OK] " + t), no = t => { bad.push(t); out.push("  [GAGAL] " + t); };
try {
  const major = Number(process.versions.node.split(".")[0]);
  major >= 20 ? ok("Node.js " + process.versions.node) : no("Node.js " + process.versions.node + " terlalu lama (butuh 20 ke atas)");
  let lib, ver = "?";
  try {
    const p = require.resolve("tiktok-live-connector", { paths: [dir] });
    ver = verOf();
    lib = require(p);
    ok("library terbaca, versi " + ver);
  } catch (e) { no("library tidak bisa dimuat: " + (e && e.message || e)); }
  try { require(require.resolve("ws", { paths: [dir] })); ok("ws terbaca"); } catch (e) { no("ws tidak bisa dimuat: " + (e && e.message || e)); }
  if (lib) {
    // nama yang dipakai listener.js dibaca langsung dari file itu, jadi pemeriksaan ikut bertambah kalau listener ditambah fitur
    const src = fs.readFileSync(path.join(__dirname, "listener.js"), "utf8");
    const need = (obj, name) => [...new Set([...src.matchAll(new RegExp("\\b" + obj + "\\.(\\w+)", "g"))].map(m => m[1]))].forEach(k => {
      const o = lib[obj]; o && o[k] !== undefined ? 0 : no(obj + "." + k + " tidak ada lagi di library");
    });
    typeof lib.TikTokLiveConnection === "function" ? ok("TikTokLiveConnection ada") : no("TikTokLiveConnection tidak ada lagi di library");
    if (lib.WebcastEvent) { need("WebcastEvent"); } else no("WebcastEvent tidak ada lagi di library");
    if (lib.ControlEvent) { need("ControlEvent"); } else no("ControlEvent tidak ada lagi di library");
    if (!bad.length) ok("semua nama event yang dipakai listener.js masih ada");
    try {
      const c = new lib.TikTokLiveConnection("cek", {});
      ["connect", "disconnect", "on"].forEach(m => typeof c[m] === "function" ? 0 : no("metode " + m + "() tidak ada lagi"));
      if (!bad.length) ok("objek koneksi bisa dibuat (tanpa menyambung)");
    } catch (e) { no("objek koneksi tidak bisa dibuat: " + (e && e.message || e)); }
  }
  out.unshift(bad.length ? "Hasil pemeriksaan: ADA MASALAH" : "Hasil pemeriksaan: AMAN, versi " + ver + " cocok dengan listener");
} catch (e) { out.unshift("Hasil pemeriksaan: ADA MASALAH"); no("pemeriksaan berhenti: " + (e && e.message || e)); }
console.log(out.join("\n"));
process.exit(bad.length ? 1 : 0);
