"use strict";
// Penonton setia: berapa hari seseorang hadir di live. Disimpan di setia.json (hanya di laptop ini), ditulis paling sering tiap 30 detik.
const MAKS = 5000;
module.exports = function setia({ fs, path, dir, dockAll, log, now = () => Date.now() }) {
  const F = path.join(dir, "setia.json"), hari = () => Math.floor((now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  let data = {}, kotor = false; // id -> [jumlah hari hadir, hari terakhir, jeda hari sebelumnya, nama]
  try { data = JSON.parse(fs.readFileSync(F, "utf8")) || {}; } catch (e) { if (e.code !== "ENOENT") log("setia.json rusak, mulai dari kosong"); }
  const adaLama = () => { const h = hari(); return Object.values(data).some(v => v[1] < h); }; // tanpa riwayat, semua orang "baru": tidak usah ditandai
  let lama = adaLama();
  const label = id => {
    const v = data[id]; if (!v || v[1] !== hari()) return "";
    if (v[2] >= 14) return "lama tak muncul";
    return v[0] > 1 ? "hadir " + v[0] + " hari" : lama ? "baru" : "";
  };
  function simpan() {
    if (!kotor) return; kotor = false;
    const L = Object.entries(data); if (L.length > MAKS) data = Object.fromEntries(L.sort((a, b) => b[1][1] - a[1][1]).slice(0, MAKS));
    try { fs.writeFileSync(F + ".tmp", JSON.stringify(data)); fs.renameSync(F + ".tmp", F); } catch (e) { log("Gagal menyimpan setia.json: " + e.message); }
  }
  setInterval(simpan, 30000).unref();
  return {
    label, simpan,
    lihat(id, nama) {
      const h = hari(), v = data[id];
      if (v && v[1] === h && v[3] === nama) return;
      if (!v) data[id] = [1, h, 0, nama];
      else if (v[1] !== h) data[id] = [v[0] + 1, h, h - v[1], nama];
      else v[3] = nama;
      kotor = true; lama = lama || adaLama();
      const l = label(id); if (l && nama) dockAll({ t: "setia", m: { [nama]: l } });
    },
    semua() { const m = {}; for (const id in data) { const l = label(id); if (l) m[data[id][3]] = l; } return { t: "setia", m }; }
  };
};
