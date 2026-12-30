# Jendela chat untuk main game: latar transparan, tulisan tetap jelas, klik tembus.
# Ctrl+Alt+K = buka/pasang kunci. Ctrl+Alt+X = tutup. Saat terbuka: geser, tarik pojok, putar roda mouse (gelap latar).
param([int]$Port = 8787, [switch]$Cek)
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type -Name N -Namespace M -MemberDefinition '[DllImport("user32.dll")]public static extern int GetWindowLong(System.IntPtr h,int i);[DllImport("user32.dll")]public static extern int SetWindowLong(System.IntPtr h,int i,int v);[DllImport("user32.dll")]public static extern short GetAsyncKeyState(int k);'
[xml]$x = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
 Title="MONPLAY Game" Width="360" Height="460" Left="20" Top="80" WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ResizeMode="CanResizeWithGrip">
 <Border x:Name="bg" CornerRadius="8" Padding="10" BorderThickness="2">
  <DockPanel TextElement.Foreground="White" TextElement.FontSize="16" TextElement.FontWeight="SemiBold">
   <DockPanel.Effect><DropShadowEffect BlurRadius="4" ShadowDepth="1" Color="Black" Opacity="1"/></DockPanel.Effect>
   <TextBlock x:Name="stat" DockPanel.Dock="Top" TextWrapping="Wrap" Foreground="#FFD966"/>
   <TextBlock x:Name="info" DockPanel.Dock="Bottom" TextWrapping="Wrap" Foreground="#9FE8FF"/>
   <Grid ClipToBounds="True"><Canvas x:Name="area" ClipToBounds="True"><StackPanel x:Name="chat"/></Canvas></Grid>
  </DockPanel>
 </Border>
</Window>
'@
$w = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $x))
$bg = $w.FindName('bg'); $stat = $w.FindName('stat'); $info = $w.FindName('info'); $chat = $w.FindName('chat'); $area = $w.FindName('area')
if ($Cek) { exit 0 }
$file = Join-Path $PSScriptRoot 'overlay-game.json'
$s = @{ x = 20; y = 80; w = 360; h = 460; a = 90 }
try { $j = Get-Content $file -Raw -ErrorAction Stop | ConvertFrom-Json; foreach ($k in @($s.Keys)) { if ($null -ne $j.$k) { $s[$k] = [double]$j.$k } } } catch {}
$w.Left = $s.x; $w.Top = $s.y; $w.Width = $s.w; $w.Height = $s.h
$script:lock = $true; $script:down = $false
function Terapkan {
  $h = (New-Object System.Windows.Interop.WindowInteropHelper $w).Handle
  $e = [M.N]::GetWindowLong($h, -20) -bor 0x80000
  if ($script:lock) { $e = $e -bor 0x20; $bg.BorderBrush = [Windows.Media.Brushes]::Transparent }
  else { $e = $e -band (-bnot 0x20); $bg.BorderBrush = [Windows.Media.Brushes]::Gold }
  [void][M.N]::SetWindowLong($h, -20, $e)
  $bg.Background = New-Object Windows.Media.SolidColorBrush ([Windows.Media.Color]::FromArgb([byte][Math]::Max(1, $s.a), 0, 0, 0))
}
function Simpan { $s.x = $w.Left; $s.y = $w.Top; $s.w = $w.ActualWidth; $s.h = $w.ActualHeight; $s | ConvertTo-Json | Set-Content $file }
function Baris($t, $warna) {
  $b = New-Object Windows.Controls.TextBlock; $b.Text = $t; $b.TextWrapping = 'Wrap'; $b.Margin = '0,2,0,0'
  if ($warna) { $b.Foreground = $warna }
  [void]$chat.Children.Add($b); while ($chat.Children.Count -gt 40) { $chat.Children.RemoveAt(0) }
}
function Acara($e) {
  switch ($e.k) {
    'chat'   { Baris "$($e.u): $($e.m)" $null }
    'gift'   { Baris "$($e.u) kirim $($e.g) x$($e.n)" '#FF9ECF' }
    'follow' { Baris "$($e.u) follow" '#8CFF9E' }
    'share'  { Baris "$($e.u) share" '#8CFF9E' }
  }
}
function Angka($c) { if ($c) { $stat.Text = "Penonton $($c.viewer)  |  Like $($c.like)  |  Follow $($c.follow)  |  Share $($c.share)  |  Koin $($c.coin)" } }
function Pesan($m) {
  $j = $m | ConvertFrom-Json
  switch ($j.t) {
    'hello' { $chat.Children.Clear(); foreach ($e in $j.hist) { Acara $e }; Angka $j.cnt }
    'ev'    { Acara $j.ev; Angka $j.cnt }
    'cnt'   { Angka $j.cnt }
    'join'  { $info.Text = "$($j.u) bergabung" }
    'lk'    { $info.Text = "$(@($j.u)[-1]) menyukai live" }
  }
}
$ct = [Threading.CancellationToken]::None
$buf = New-Object byte[] 65536; $seg = New-Object 'System.ArraySegment[byte]' (, $buf)
$ms = New-Object IO.MemoryStream; $script:ws = $null
function Sambung {
  $script:ws = New-Object Net.WebSockets.ClientWebSocket
  $script:open = $script:ws.ConnectAsync([Uri]"ws://127.0.0.1:$Port/dock", $ct); $script:rx = $null; $ms.SetLength(0); $script:sejak = Get-Date
}
$t = New-Object Windows.Threading.DispatcherTimer; $t.Interval = [TimeSpan]::FromMilliseconds(100)
$t.Add_Tick({
  $ctrl = ([M.N]::GetAsyncKeyState(0x11) -band 0x8000) -and ([M.N]::GetAsyncKeyState(0x12) -band 0x8000)
  $k = $ctrl -and ([M.N]::GetAsyncKeyState(0x4B) -band 0x8000)
  if ($k -and -not $script:down) { $script:lock = -not $script:lock; Terapkan; Simpan }
  $script:down = [bool]$k
  if ($ctrl -and ([M.N]::GetAsyncKeyState(0x58) -band 0x8000)) { $w.Close(); return }
  try {
    for ($i = 0; $i -lt 50; $i++) {
      if (-not $script:open.IsCompleted) { break }
      if ($script:ws.State -ne 'Open') { if (((Get-Date) - $script:sejak).TotalSeconds -gt 3) { $script:ws.Dispose(); Sambung }; break }
      if (-not $script:rx) { $script:rx = $script:ws.ReceiveAsync($seg, $ct) }
      if (-not $script:rx.IsCompleted) { break }
      $r = $script:rx.Result; $script:rx = $null; $ms.Write($buf, 0, $r.Count)
      if ($r.EndOfMessage) { $m = [Text.Encoding]::UTF8.GetString($ms.ToArray()); $ms.SetLength(0); Pesan $m }
    }
  } catch { $script:ws.Dispose(); Sambung }
  $chat.Width = $area.ActualWidth
  [Windows.Controls.Canvas]::SetTop($chat, $area.ActualHeight - $chat.ActualHeight)
})
$bg.Add_MouseLeftButtonDown({ $w.DragMove(); Simpan })
$w.Add_MouseWheel({ param($o, $ev) $s.a = [Math]::Max(0, [Math]::Min(230, $s.a + $ev.Delta / 12)); Terapkan })
$w.Add_SourceInitialized({ Terapkan })
$w.Add_Closing({ Simpan })
Sambung; $t.Start(); [void]$w.ShowDialog()
