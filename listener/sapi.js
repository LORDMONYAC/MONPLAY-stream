// Suara SAPI Windows (mis. Microsoft Ardi/Gadis Online) yang tidak terbaca oleh browser OBS.
// Satu proses PowerShell dipakai ulang, baru dinyalakan saat diperlukan, dan ditutup setelah 30 menit menganggur.
const { spawn } = require("child_process");
const PS = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
$oc=$null
try{
 Add-Type -AssemblyName System.Runtime.WindowsRuntime
 $null=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
 $as=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1'})[0]
 $oc=New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
}catch{$oc=$null}
while(($l=[Console]::In.ReadLine()) -ne $null){
 try{
  $j=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($l))|ConvertFrom-Json
  if($j.list){
   $n=@($s.GetInstalledVoices()|Where-Object{$_.Enabled}|ForEach-Object{@{name=$_.VoiceInfo.Name;lang=$_.VoiceInfo.Culture.Name}})
   if($oc){$n+=@([Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices|ForEach-Object{@{name='oc:'+$_.DisplayName;lang=$_.Language}})}
   $b=[Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $n -Compress))
  }elseif(([string]$j.voice).StartsWith('oc:')){
   $oc.Voice=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices|Where-Object{'oc:'+$_.DisplayName -eq $j.voice}|Select-Object -First 1
   $oc.Options.SpeakingRate=[Math]::Max(0.5,[Math]::Pow(3,[int]$j.rate/10))
   $k=$as.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null,@($oc.SynthesizeTextToStreamAsync([string]$j.text)))
   $m=New-Object IO.MemoryStream;[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($k.Result).CopyTo($m);$b=$m.ToArray()
  }elseif($j.direct){
   $s.SelectVoice([string]$j.voice);$s.Rate=[int]$j.rate;$s.Volume=[int]$j.vol;$s.SetOutputToDefaultAudioDevice()
   if([int]$j.pitch){
    $t=[Security.SecurityElement]::Escape([string]$j.text);$h='{0:+0;-0}%' -f [int]$j.pitch
    $s.SpeakSsml("<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$($s.Voice.Culture.Name)'><prosody pitch='$h'>$t</prosody></speak>")
   }else{$s.Speak([string]$j.text)}
   $b=[byte[]](1)
  }else{
   $s.Volume=100;$s.SelectVoice([string]$j.voice);$s.Rate=[int]$j.rate
   $m=New-Object IO.MemoryStream;$s.SetOutputToWaveStream($m);$s.Speak([string]$j.text);$s.SetOutputToNull();$b=$m.ToArray()
  }
  [Console]::Out.WriteLine([Convert]::ToBase64String($b))
 }catch{[Console]::Out.WriteLine('!'+($_.Exception.Message -replace '\\s+',' '))}
}`;
let p = null, buf = "", cur = null, idle = 0;
const q = [];
function done(err, data) {
  const c = cur; if (!c) return;
  cur = null; clearTimeout(c.t); c.cb(err, data); next();
}
function stop() { const x = p; p = null; buf = ""; if (x) x.kill(); }
function start() {
  const x = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(PS, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const mati = () => { if (p !== x) return; p = null; buf = ""; done(new Error("PowerShell berhenti")); };
  x.on("error", mati); x.on("exit", mati); x.stdin.on("error", () => {});
  x.stdout.on("data", d => {
    if (p !== x) return;
    buf += d;
    const i = buf.indexOf("\n"); if (i < 0) return;
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (line.startsWith("!")) done(new Error(line.slice(1))); else done(null, Buffer.from(line, "base64"));
  });
  p = x;
}
function next() {
  if (cur) return;
  clearTimeout(idle);
  if (!q.length) { idle = setTimeout(stop, 1800000); idle.unref(); return; }
  cur = q.shift();
  if (!p) start();
  cur.t = setTimeout(() => { stop(); done(new Error("waktu habis")); }, cur.job.direct ? 45000 : 20000);
  p.stdin.write(Buffer.from(JSON.stringify(cur.job), "utf8").toString("base64") + "\n");
}
// hentikan ucapan langsung: proses ditutup lalu dinyalakan lagi supaya siap
function batal() {
  for (let i = q.length - 1; i >= 0; i--) if (q[i].job.direct) q.splice(i, 1)[0].cb(new Error("dibatalkan"));
  if (cur && cur.job.direct) { stop(); start(); done(new Error("dibatalkan")); }
}
function run(job, cb) {
  if (process.platform !== "win32") return cb(new Error("hanya untuk Windows"));
  if (q.length >= 8) return cb(new Error("antrean penuh"));
  q.push({ job, cb }); next();
}
// POST /sapi  {list:1} -> daftar suara (JSON)  |  {voice,text,rate} -> audio WAV
exports.http = (rq, rs) => {
  if (rq.method !== "POST" || !/^(127\.0\.0\.1|localhost):\d+$/.test(rq.headers.host || "") || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(rq.headers.origin || "")) { rs.writeHead(403); return rs.end(); }
  const parts = []; let n = 0;
  rq.on("data", d => { n += d.length; if (n > 4000) rq.destroy(); else parts.push(d); });
  rq.on("end", () => {
    let j; try { j = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch (e) { rs.writeHead(400); return rs.end(); }
    if (j && j.stop) { batal(); rs.writeHead(204); return rs.end(); }
    const job = j && j.list ? { list: 1 } : { voice: String((j && j.voice) || "").slice(0, 100), text: String((j && j.text) || "").slice(0, 300), rate: Math.max(-10, Math.min(10, Math.round(+(j && j.rate) || 0))) };
    if (j && j.direct && !job.list) Object.assign(job, { direct: 1, vol: Math.max(0, Math.min(100, Math.round(+j.vol || 0))), pitch: Math.max(-50, Math.min(50, Math.round(+j.pitch || 0))) });
    run(job, (err, data) => {
      if (err) { rs.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }); return rs.end(err.message); }
      rs.writeHead(200, { "Content-Type": job.list ? "application/json; charset=utf-8" : "audio/wav", "Cache-Control": "no-store" }); rs.end(data);
    });
  });
};
