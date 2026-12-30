// Tes parsing YouTube: nominal Super Chat, kurs, dan pembacaan jumlah penonton. Jalankan: npm test
const test = require("node:test"), assert = require("node:assert/strict");
const Y = require("../youtube.js");

test("nominal Super Chat dibaca benar untuk berbagai format", () => {
  assert.deepEqual(Y.parseAmount("Rp50.000"), { cur: "IDR", amount: 50000 });
  assert.deepEqual(Y.parseAmount("US$5.00"), { cur: "USD", amount: 5 });
  assert.deepEqual(Y.parseAmount("$1,000.50"), { cur: "USD", amount: 1000.5 });
  assert.deepEqual(Y.parseAmount("€2,00"), { cur: "EUR", amount: 2 });
  assert.equal(Y.parseAmount("").amount, 0);
});
test("rupiah dan setara koin", () => {
  assert.equal(Y.rupiahOf("Rp50.000"), 50000);
  assert.equal(Y.rupiahOf("US$5.00", { USD: 16000 }), 80000); // kurs bisa ditimpa
  assert.equal(Y.koinOf("Rp50.000", 100), 500);
  assert.equal(Y.koinOf("Rp1", 100), 1); // minimal 1 koin
});
test("sumber live dikenali", () => {
  assert.deepEqual(Y.parseSource("https://www.youtube.com/watch?v=abcdefghijk"), { liveId: "abcdefghijk" });
  assert.deepEqual(Y.parseSource("@namakanal"), { handle: "@namakanal" });
  assert.equal(Y.parseSource("bukan link"), null);
});
test("jumlah penonton: beberapa bentuk jawaban YouTube", () => {
  const wrap = r => ({ actions: [{ updateViewershipAction: { viewCount: { videoViewCountRenderer: r } } }] });
  assert.equal(Y.findViews(wrap({ isLive: true, originalViewCount: "1234", viewCount: { simpleText: "1.234 watching now" } }), 0), 1234);
  assert.equal(Y.findViews(wrap({ isLive: true, viewCount: { runs: [{ text: "87" }, { text: " sedang menonton" }] } }), 0), 87);
  assert.equal(Y.findViews(wrap({ isLive: false, originalViewCount: "500" }), 0), -1); // live selesai = bukan yang sedang menonton
  assert.equal(Y.findViews({}, 0), -1);
  assert.equal(Y.findViews(null, 0), -1);
});
