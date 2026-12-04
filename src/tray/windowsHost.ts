// The Windows tray host: a PowerShell NotifyIcon (WinForms ships with Windows: no dependency). It only displays: it
// reads one TrayView JSON per stdin line and writes `click <id>` lines; stdin closing (Node gone) ends it.
export const WINDOWS_HOST_PS1 = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8

# The dashboard's logo: Tabler's "anchor" outline (24 units, MIT) in white on a rounded square whose colour is the
# state (its SVG arc as a GDI+ arc). Drawn at 64 px, Windows scales it down to the tray size.
function New-AnchorIcon([string]$from, [string]$to) {
  $size = 64
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $square = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = 28
  $square.AddArc(0, 0, $r, $r, 180, 90)
  $square.AddArc($size - $r - 1, 0, $r, $r, 270, 90)
  $square.AddArc($size - $r - 1, $size - $r - 1, $r, $r, 0, 90)
  $square.AddArc(0, $size - $r - 1, $r, $r, 90, 90)
  $square.CloseFigure()
  $fill = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point $size, $size),
    ([System.Drawing.ColorTranslator]::FromHtml($from)), ([System.Drawing.ColorTranslator]::FromHtml($to))
  $g.FillPath($fill, $square)

  $anchor = New-Object System.Drawing.Drawing2D.GraphicsPath
  $anchor.StartFigure(); $anchor.AddEllipse(9, 3, 6, 6)
  $anchor.StartFigure(); $anchor.AddLine(12, 9, 12, 21)
  $anchor.StartFigure(); $anchor.AddArc(4, 5, 16, 16, 180, -180)
  $anchor.StartFigure(); $anchor.AddLine(19, 13, 21, 13)
  $anchor.StartFigure(); $anchor.AddLine(3, 13, 5, 13)
  $g.TranslateTransform(8, 8)
  $g.ScaleTransform(2, 2)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 2.2
  $pen.StartCap = 'Round'
  $pen.EndCap = 'Round'
  $pen.LineJoin = 'Round'
  $g.DrawPath($pen, $anchor)
  $g.Dispose()
  [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
$icons = @{ ok = New-AnchorIcon '#2da44e' '#1a7f37'; warn = New-AnchorIcon '#d4a72c' '#bf8700'; down = New-AnchorIcon '#8c959f' '#6e7781' }

function Send([string]$line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $icons.down
$tray.Text = 'porlocal'
$tray.ContextMenuStrip = New-Object System.Windows.Forms.ContextMenuStrip
$tray.Visible = $true
$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Send 'click dashboard' } })

function Apply($view) {
  $tray.Icon = $icons[$view.icon]
  $tray.Text = $view.tooltip
  $menu = $tray.ContextMenuStrip
  $menu.Items.Clear()
  foreach ($item in $view.items) {
    if ($item.label -eq '-') { [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)); continue }
    $mi = New-Object System.Windows.Forms.ToolStripMenuItem $item.label
    $mi.Tag = $item.id
    if ($item.enabled -eq $false) { $mi.Enabled = $false }
    $mi.add_Click({ param($s, $e) Send ('click ' + $s.Tag); if ($s.Tag -eq 'quit') { [System.Windows.Forms.Application]::Exit() } })
    [void]$menu.Items.Add($mi)
  }
  foreach ($b in $view.balloons) { $tray.ShowBalloonTip(5000, $b.title, $b.text, [System.Windows.Forms.ToolTipIcon]::Info) }
}

# Stdin is read asynchronously and checked by a UI timer: a blocking read would freeze the message loop (clicks
# unanswered). Not [Console]::In: its ReadLineAsync blocks (a synchronized reader); a StreamReader's does not.
$stdin = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), ([Text.Encoding]::UTF8)
$pending = $stdin.ReadLineAsync()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.add_Tick({
  while ($pending.IsCompleted) {
    $line = $pending.Result
    if ($null -eq $line) { [System.Windows.Forms.Application]::Exit(); return }
    try { Apply ($line | ConvertFrom-Json) } catch { [Console]::Error.WriteLine("tray host: $_") }
    $script:pending = $stdin.ReadLineAsync()
  }
})
$timer.Start()
[System.Windows.Forms.Application]::Run()
$tray.Visible = $false
$tray.Dispose()
`
