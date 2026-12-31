# WhyPen Mini System Tray Helper (Zero Console Window, Zero External Dependencies)
# Runs `bridge/server.mjs` silently in the background with a clean Windows Tray Icon.

param(
  [int]$Port = 3876,
  [string]$NotebooksDir = "",
  [switch]$NoBrowser
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = "SilentlyContinue"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Split-Path -Parent $ScriptDir
$ServerScript = Join-Path $RootDir "bridge\server.mjs"
$VbsLauncher = Join-Path $ScriptDir "WhyPen_Helper.vbs"
$AppUrl = "http://127.0.0.1:$Port"

if (-not $NotebooksDir) {
  $NotebooksDir = Join-Path $env:USERPROFILE "WhyPen-Notebooks"
}
if (-not (Test-Path $NotebooksDir)) {
  New-Item -ItemType Directory -Path $NotebooksDir -Force | Out-Null
}

# Single-instance guard: if already running, just open WhyPen in browser!
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Global\WhyPenMiniTrayHelper_v1", [ref]$createdNew)
if (-not $createdNew) {
  if (-not $NoBrowser) {
    Start-Process $AppUrl
  }
  exit 0
}

function Find-NodeExe {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd -and (Test-Path $cmd.Source)) { return $cmd.Source }
  $candidates = @(
    "C:\Program Files\nodejs\node.exe",
    "C:\Program Files (x86)\nodejs\node.exe",
    (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe")
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path $c)) { return $c }
  }
  return $null
}

function New-WhyPenTrayIcon {
  $bmp = New-Object System.Drawing.Bitmap(32, 32)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 28, 25, 23))
  $g.FillEllipse($bgBrush, 1, 1, 30, 30)
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 245, 158, 11), 2.6)
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $pts = @(
    (New-Object System.Drawing.PointF(8, 22)),
    (New-Object System.Drawing.PointF(11.5, 11.5)),
    (New-Object System.Drawing.PointF(16, 18.5)),
    (New-Object System.Drawing.PointF(20.5, 11.5)),
    (New-Object System.Drawing.PointF(24, 22))
  )
  $g.DrawLines($pen, $pts)
  $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 250, 248, 244))
  $g.FillEllipse($dotBrush, 14, 6.5, 4, 4)
  $g.Dispose()
  $bgBrush.Dispose()
  $pen.Dispose()
  $dotBrush.Dispose()
  return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}

function Get-StartupShortcutPath {
  $startup = [Environment]::GetFolderPath("Startup")
  return (Join-Path $startup "WhyPen Helper.lnk")
}

function Set-AutoStart([bool]$enable) {
  $lnkPath = Get-StartupShortcutPath
  if ($enable) {
    $ws = New-Object -ComObject WScript.Shell
    $sc = $ws.CreateShortcut($lnkPath)
    $sc.TargetPath = "wscript.exe"
    $sc.Arguments = "`"$VbsLauncher`" --no-browser"
    $sc.WorkingDirectory = $RootDir
    $sc.Description = "WhyPen Local CLI & Markdown Helper"
    $sc.Save()
  } else {
    if (Test-Path $lnkPath) { Remove-Item $lnkPath -Force }
  }
}

$nodeExe = Find-NodeExe
if (-not $nodeExe) {
  [System.Windows.Forms.MessageBox]::Show(
    "Node.js was not found on this PC.`nPlease install Node.js 18+ (https://nodejs.org) and double-click WhyPen_Helper.vbs again.",
    "WhyPen Helper",
    [System.Windows.Forms.MessageBoxButtons]::OK,
    [System.Windows.Forms.MessageBoxIcon]::Warning
  ) | Out-Null
  $mutex.ReleaseMutex()
  exit 1
}

# Start hidden Node.js bridge process (only if port isn't already alive)
$bridgeProc = $null
$alreadyAlive = $false
try {
  $probe = Invoke-RestMethod -Uri "$AppUrl/api/health" -TimeoutSec 1 -ErrorAction Stop
  if ($probe.ok -and $probe.app -eq "whypen-bridge") { $alreadyAlive = $true }
} catch {}

if (-not $alreadyAlive) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $nodeExe
  $psi.Arguments = "`"$ServerScript`" --tray --port $Port --dir `"$NotebooksDir`""
  $psi.WorkingDirectory = $RootDir
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
  $bridgeProc = [System.Diagnostics.Process]::Start($psi)
  Start-Sleep -Milliseconds 650
}

# Query health for CLI summary
$cliSummary = "Ready"
try {
  $h = Invoke-RestMethod -Uri "$AppUrl/api/health" -TimeoutSec 2 -ErrorAction Stop
  if ($h.clis -and $h.clis.Count -gt 0) {
    $names = ($h.clis | ForEach-Object { $_.command }) -join ", "
    $cliSummary = "CLIs: $names"
  } else {
    $cliSummary = "No local CLI (API / OpenRouter / Demo ready)"
  }
} catch {}

# Build Tray Icon & Context Menu
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = New-WhyPenTrayIcon
$tray.Text = "WhyPen Helper ($Port) - $cliSummary".Substring(0, [Math]::Min(63, "WhyPen Helper ($Port) - $cliSummary".Length))
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$miStatus = New-Object System.Windows.Forms.ToolStripMenuItem("WhyPen Helper · $cliSummary")
$miStatus.Enabled = $false
$menu.Items.Add($miStatus) | Out-Null

$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null

$miOpen = New-Object System.Windows.Forms.ToolStripMenuItem("Open WhyPen in Browser")
$miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
$miOpen.Add_Click({ Start-Process $AppUrl })
$menu.Items.Add($miOpen) | Out-Null

$miFolder = New-Object System.Windows.Forms.ToolStripMenuItem("Open Notebooks Folder (.md)")
$miFolder.Add_Click({ Start-Process explorer.exe $NotebooksDir })
$menu.Items.Add($miFolder) | Out-Null

$miAutoStart = New-Object System.Windows.Forms.ToolStripMenuItem("Start Automatically on Login")
$miAutoStart.CheckOnClick = $true
$miAutoStart.Checked = Test-Path (Get-StartupShortcutPath)
$miAutoStart.Add_Click({
  Set-AutoStart ([bool]$miAutoStart.Checked)
})
$menu.Items.Add($miAutoStart) | Out-Null

$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null

$miQuit = New-Object System.Windows.Forms.ToolStripMenuItem("Quit WhyPen Helper")
$miQuit.Add_Click({
  $tray.Visible = $false
  if ($bridgeProc -and -not $bridgeProc.HasExited) {
    try { $bridgeProc.Kill() } catch {}
  }
  [System.Windows.Forms.Application]::Exit()
})
$menu.Items.Add($miQuit) | Out-Null

$tray.ContextMenuStrip = $menu
$tray.Add_DoubleClick({ Start-Process $AppUrl })

if (-not $NoBrowser) {
  Start-Process $AppUrl
} else {
  $tray.BalloonTipTitle = "WhyPen Helper Running"
  $tray.BalloonTipText = "Local CLI & Markdown sync ready on 127.0.0.1:$Port ($cliSummary)."
  $tray.ShowBalloonTip(2600)
}

try {
  [System.Windows.Forms.Application]::Run()
} finally {
  $tray.Visible = $false
  $tray.Dispose()
  if ($bridgeProc -and -not $bridgeProc.HasExited) {
    try { $bridgeProc.Kill() } catch {}
  }
  try { $mutex.ReleaseMutex() } catch {}
}
