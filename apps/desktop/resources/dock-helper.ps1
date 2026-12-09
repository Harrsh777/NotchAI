# Helper for the NotchAI dock (main/tools/dock.ts). Modes:
#   pins                -> JSON list of the apps pinned to the Windows taskbar, in taskbar order
#   icons <json file>   -> JSON { key: base64 png } for [{key, parse}] (shell items: exe, .lnk, shell:AppsFolder\AUMID, ...)
#   focus <hwnd>        -> restore + bring a window to the front
#   close <hwnd>        -> ask a window to close
param([string]$Mode, [string]$Arg)
$ErrorActionPreference = 'SilentlyContinue'

if ($Mode -eq 'pins') {
  $dir = "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
  $f = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Taskband').Favorites
  $items = @{}
  $add = { param($key, $off, $item) if (-not $items.ContainsKey($key) -or $items[$key].off -gt $off) { $item.off = $off; $items[$key] = $item } }
  $files = @(Get-ChildItem $dir -Filter *.lnk)
  $sh = New-Object -ComObject WScript.Shell
  if ($f) {
    foreach ($o in 0, 1) {
      $n = $f.Length - $o; $n -= $n % 2
      $t = [Text.Encoding]::Unicode.GetString($f, $o, $n)
      foreach ($file in $files) {
        $i = $t.IndexOf($file.Name)
        if ($i -ge 0) { & $add $file.FullName ($i * 2 + $o) @{ k = 'lnk'; id = $file.FullName; name = $file.BaseName } }
      }
      foreach ($m in [regex]::Matches($t, '[A-Za-z0-9][\w.\-]*_[a-z0-9]{13}![\w.\-]+')) {
        & $add $m.Value ($m.Index * 2 + $o) @{ k = 'aumid'; id = $m.Value; name = '' }
      }
    }
  }
  if (-not $items.Count) { $i = 0; foreach ($file in ($files | Sort-Object Name)) { $items[$file.FullName] = @{ k = 'lnk'; id = $file.FullName; name = $file.BaseName; off = $i++ } } }
  $apps = $null
  $out = foreach ($it in ($items.Values | Sort-Object { $_.off })) {
    $target = ''
    if ($it.k -eq 'lnk') { $target = [string]$sh.CreateShortcut($it.id).TargetPath }
    else {
      if (-not $apps) { $apps = Get-StartApps }
      $a = $apps | Where-Object { $_.AppID -eq $it.id } | Select-Object -First 1
      if (-not $a) { continue }
      $it.name = $a.Name
    }
    [pscustomobject]@{ k = $it.k; id = $it.id; name = $it.name; target = $target }
  }
  ConvertTo-Json -Compress -InputObject @($out)
  return
}

if ($Mode -eq 'icons') {
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices;
public static class Ico {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }
  [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int bmType, bmWidth, bmHeight, bmWidthBytes; public short bmPlanes, bmBitsPixel; public IntPtr bmBits; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHCreateItemFromParsingName(string p, IntPtr pbc, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int cb, out BITMAP b);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  public static string Png(string parse, int px) {
    Guid g = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b");
    IShellItemImageFactory f; SHCreateItemFromParsingName(parse, IntPtr.Zero, ref g, out f);
    IntPtr hbm; if (f.GetImage(new SIZE { cx = px, cy = px }, 0x4, out hbm) != 0) return "";
    try {
      BITMAP bm; GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), out bm);
      /* the shell hands back a bottom-up bitmap: read the rows from the last one up with a negative stride */
      using (var bmp = new Bitmap(bm.bmWidth, bm.bmHeight, -bm.bmWidthBytes, PixelFormat.Format32bppPArgb, new IntPtr(bm.bmBits.ToInt64() + (long)bm.bmWidthBytes * (bm.bmHeight - 1))))
      using (var ms = new MemoryStream()) { bmp.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
    } finally { DeleteObject(hbm); }
  }
}
'@
  $res = @{}
  foreach ($r in (Get-Content -Raw -LiteralPath $Arg | ConvertFrom-Json)) {
    try { $res[$r.key] = [Ico]::Png($r.parse, 128) } catch { $res[$r.key] = '' }
  }
  ConvertTo-Json -Compress -InputObject $res
  return
}

if ($Mode -eq 'focus' -or $Mode -eq 'close') {
  if ($Arg -notmatch '^\d{1,20}$') { return }
  Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);' -Name W -Namespace N
  $h = [IntPtr][int64]$Arg
  if ($Mode -eq 'close') { [void][N.W]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero); return }
  if ([N.W]::IsIconic($h)) { [void][N.W]::ShowWindowAsync($h, 9) }
  [void][N.W]::SetForegroundWindow($h)
}
