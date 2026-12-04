// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
// The Windows tray host: a PowerShell NotifyIcon (WinForms ships with Windows: nothing to install). It only displays:
// one JSON message per stdin line (`icon` first, then `view` / `notify`), `click <id>` lines on stdout; stdin closing
// (its Node parent gone) ends it. Kept a string in a module, not a .ps1 file: a build (tsc, a bundle) copies no .ps1.
// ASCII only: Windows PowerShell reads a .ps1 without BOM in the ANSI code page.
export const TRAY_HOST_PS1 = String.raw`param([string]$Preview)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Send([string]$line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }

# The glyph: figures of absolute M / L / C / Z segments in a 24-unit box (svgPath.mjs turned the SVG paths into them).
function New-Glyph($figures) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  foreach ($figure in $figures) {
    $path.StartFigure()
    [single]$x = 0; [single]$y = 0
    foreach ($s in $figure) {
      $n = @($s | Select-Object -Skip 1 | ForEach-Object { [single]$_ })
      switch -CaseSensitive ($s[0]) {
        'M' { $x = $n[0]; $y = $n[1] }
        'L' { $path.AddLine($x, $y, $n[0], $n[1]); $x = $n[0]; $y = $n[1] }
        'C' { $path.AddBezier($x, $y, $n[0], $n[1], $n[2], $n[3], $n[4], $n[5]); $x = $n[4]; $y = $n[5] }
        'Z' { $path.CloseFigure() }
      }
    }
  }
  $path
}

# A rounded square filled with a diagonal gradient, the glyph stroked in white on it. Drawn at 64 px: Windows scales
# it to the tray size.
function New-StateBitmap($glyph, [string]$from, [string]$to, [single]$stroke, [string]$badge) {
  $size = 64
  $bitmap = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bitmap)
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
  $g.TranslateTransform(8, 8)
  $g.ScaleTransform(2, 2)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), $stroke
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $g.DrawPath($pen, $glyph)
  if ($badge) {
    # A dot in the bottom-right corner, ringed in white so it reads on any state's colour (a dev instance's mark).
    $g.ResetTransform()
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)), 34, 34, 30, 30)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($badge))), 38, 38, 22, 22)
  }
  $g.Dispose()
  $bitmap
}

$script:icons = @{}
$script:defaultId = ''
$script:balloonId = ''
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.ContextMenuStrip = New-Object System.Windows.Forms.ContextMenuStrip
$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left -and $script:defaultId) { Send ('click ' + $script:defaultId) } })
$tray.add_BalloonTipClicked({ if ($script:balloonId) { Send ('click ' + $script:balloonId) } })

function Limit([string]$text, [int]$max) { if ($text.Length -gt $max) { $text.Substring(0, $max) } else { $text } }

function Set-Icon($message) {
  $glyph = New-Glyph $message.figures
  foreach ($state in $message.states.PSObject.Properties) {
    $bitmap = New-StateBitmap $glyph $state.Value[0] $state.Value[1] ([single]$message.stroke) ([string]$message.badge)
    if ($Preview) { $bitmap.Save("$Preview-$($state.Name).png", [System.Drawing.Imaging.ImageFormat]::Png) }
    $script:icons[$state.Name] = [System.Drawing.Icon]::FromHandle($bitmap.GetHicon())
  }
  if ($Preview) { [System.Windows.Forms.Application]::Exit(); return }
  $tray.Icon = $script:icons['idle']
  $tray.Text = Limit $message.name 63
  $tray.Visible = $true
}

function Set-View($view) {
  if ($script:icons.ContainsKey($view.state)) { $tray.Icon = $script:icons[$view.state] }
  $tray.Text = Limit $view.tooltip 63
  $script:defaultId = [string]$view.defaultId
  $menu = $tray.ContextMenuStrip
  $menu.Items.Clear()
  if ($view.status) {
    $status = New-Object System.Windows.Forms.ToolStripMenuItem (Limit $view.status 120)
    $status.Enabled = $false
    [void]$menu.Items.Add($status)
    [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
  }
  foreach ($item in $view.items) {
    if ($item.separator) { [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)); continue }
    $mi = New-Object System.Windows.Forms.ToolStripMenuItem ([string]$item.label)
    $mi.Tag = [string]$item.id
    $mi.Enabled = -not $item.disabled
    $mi.Checked = [bool]$item.checked
    if ($item.bold) { $mi.Font = New-Object System.Drawing.Font $mi.Font, ([System.Drawing.FontStyle]::Bold) }
    $mi.add_Click({ param($s, $e) Send ('click ' + $s.Tag) })
    [void]$menu.Items.Add($mi)
  }
}

function Show-Notice($notice) {
  $script:balloonId = [string]$notice.id
  $level = @{ info = 'Info'; warning = 'Warning'; error = 'Error' }[[string]$notice.level]
  if (-not $level) { $level = 'Info' }
  $tray.ShowBalloonTip(8000, [string]$notice.title, [string]$notice.text, [System.Windows.Forms.ToolTipIcon]$level)
}

# Stdin is read asynchronously and polled by a UI timer: a blocking read would freeze the message loop (clicks
# unanswered). Not [Console]::In: its ReadLineAsync blocks (a synchronized reader); a StreamReader's does not.
$stdin = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), (New-Object System.Text.UTF8Encoding $false)
$script:pending = $stdin.ReadLineAsync()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.add_Tick({
  while ($script:pending.IsCompleted) {
    $line = $script:pending.Result
    if ($null -eq $line) {
      $timer.Stop()
      [System.Windows.Forms.Application]::Exit()
      return
    }
    if ($line.Trim()) {
      try {
        $message = $line | ConvertFrom-Json
        switch ($message.type) {
          'icon' { Set-Icon $message }
          'view' { Set-View $message }
          'notify' { Show-Notice $message }
        }
      } catch { [Console]::Error.WriteLine("tray host: $_") }
    }
    $script:pending = $stdin.ReadLineAsync()
  }
})
$timer.Start()
[System.Windows.Forms.Application]::Run()
$tray.Visible = $false
$tray.Dispose()
`
