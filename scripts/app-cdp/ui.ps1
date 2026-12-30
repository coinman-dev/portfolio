param([string]$Action, [string]$A1, [string]$A2)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public class U {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int hh, bool repaint);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(int f, int dx, int dy, int d, int e);
  public struct RECT { public int L, T, R, B; }
}
'@
$p = Get-Process coinman-portfolio -ErrorAction Stop | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
$h = $p.MainWindowHandle
[U]::SetForegroundWindow($h) | Out-Null
$r = New-Object U+RECT; [U]::GetWindowRect($h, [ref]$r) | Out-Null
switch ($Action) {
  'place' { [U]::MoveWindow($h, 0, 0, 1400, 900, $true) | Out-Null; "placed" }
  'shot' {
    Start-Sleep -Milliseconds 400
    $bmp = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
    $bmp.Save("D:\Development\portfolio\tmp\$A1.png"); "$($r.L),$($r.T) $($bmp.Width)x$($bmp.Height)"
  }
  'click' {
    [U]::SetCursorPos($r.L + [int]$A1, $r.T + [int]$A2) | Out-Null; Start-Sleep -Milliseconds 100
    [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0); "clicked $A1,$A2"
  }
  'type' { Start-Sleep -Milliseconds 150; [System.Windows.Forms.SendKeys]::SendWait($A1); "typed" }
  'scroll' {
    [U]::SetCursorPos($r.L + [int]$A1, $r.T + [int]$A2) | Out-Null
    [U]::mouse_event(0x0800, 0, 0, -600, 0); "scrolled"
  }
}
