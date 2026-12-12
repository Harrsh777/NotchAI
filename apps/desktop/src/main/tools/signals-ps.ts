/**
 * The PowerShell helpers behind Signals. Each runs as one long-lived process that prints a JSON line when something
 * changes (so nothing is spawned every few seconds, and a volume key shows up in the notch within a fraction of a
 * second). They only read: the sound level, the screen brightness, the battery, and Windows notifications.
 * String.raw keeps the Windows paths and COM GUIDs exactly as written.
 */

/** Volume (every 0.2 s), brightness (every ~1.4 s) and battery (every ~5 s). One line per change. */
export const SYS_PS = String.raw`
$ErrorActionPreference='SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume{int f();int g();int h();int i();int SetMasterVolumeLevelScalar(float l,Guid c);int j();int GetMasterVolumeLevelScalar(out float l);int k();int l();int m();int n();int SetMute([MarshalAs(UnmanagedType.Bool)]bool b,Guid c);int GetMute([MarshalAs(UnmanagedType.Bool)]out bool b);}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice{int Activate(ref Guid id,int ctx,IntPtr p,[MarshalAs(UnmanagedType.IUnknown)]out object o);}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator{int f();int GetDefaultAudioEndpoint(int flow,int role,out IMMDevice d);}
[ComImport,Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]class MMDevEnum{}
public static class NotchVol{
  public static bool Read(out float v,out bool m){
    v=-1;m=false;
    try{
      var e=(IMMDeviceEnumerator)new MMDevEnum();
      IMMDevice d;
      if(e.GetDefaultAudioEndpoint(0,1,out d)!=0)return false;
      var g=typeof(IAudioEndpointVolume).GUID;
      object o;
      d.Activate(ref g,23,IntPtr.Zero,out o);
      var a=(IAudioEndpointVolume)o;
      a.GetMasterVolumeLevelScalar(out v);
      a.GetMute(out m);
      Marshal.ReleaseComObject(a);Marshal.ReleaseComObject(d);Marshal.ReleaseComObject(e);
      return true;
    }catch{return false;}
  }
}
'@
function Emit($o){[Console]::Out.WriteLine(($o|ConvertTo-Json -Compress));[Console]::Out.Flush()}
$lastV=-9;$lastM=$null;$lastB=-9;$lastBat='';$noBatSent=$false;$t=0
while($true){
  $v=[single]0;$m=$false
  if([NotchVol]::Read([ref]$v,[ref]$m)){
    $r=[int][math]::Round($v*100)
    if($r -ne $lastV -or $m -ne $lastM){$lastV=$r;$lastM=$m;Emit @{k='vol';v=$r;m=$m}}
  }
  if($t % 7 -eq 0){
    $b=(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness
    if($b -ne $null -and [int]$b -ne $lastB){$lastB=[int]$b;Emit @{k='br';v=[int]$b}}
  }
  if($t % 25 -eq 0){
    $p=[System.Windows.Forms.SystemInformation]::PowerStatus
    $cs=[int]$p.BatteryChargeStatus
    if(($cs -band 128) -ne 0 -or $p.BatteryLifePercent -gt 1){
      if(-not $noBatSent){$noBatSent=$true;Emit @{k='nobat'}}
    } else {
      $pct=[int][math]::Round($p.BatteryLifePercent*100)
      $ac=([int]$p.PowerLineStatus -eq 1)
      $chg=(($cs -band 8) -ne 0)
      $sig="$pct/$ac/$chg"
      if($sig -ne $lastBat){$lastBat=$sig;Emit @{k='bat';p=$pct;ac=$ac;chg=$chg}}
    }
  }
  $t++
  Start-Sleep -Milliseconds 200
}
`;

/** New Windows notifications (WhatsApp, Netflix, ...). Whatever is already there when it starts is not announced. */
export const TOAST_PS = String.raw`
$ErrorActionPreference='SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.UI.Notifications.Management.UserNotificationListener,Windows.UI.Notifications,ContentType=WindowsRuntime]
[void][Windows.UI.Notifications.UserNotification,Windows.UI.Notifications,ContentType=WindowsRuntime]
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + "`" + String.raw`1'})[0]
function Await($op,$type){$t=$asTask.MakeGenericMethod($type).Invoke($null,@($op));[void]$t.Wait(8000);$t.Result}
function Emit($o){[Console]::Out.WriteLine(($o|ConvertTo-Json -Compress));[Console]::Out.Flush()}
$l=[Windows.UI.Notifications.Management.UserNotificationListener]::Current
$st=$l.GetAccessStatus()
if("$st" -ne 'Allowed'){
  $r=Await ($l.RequestAccessAsync()) ([Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus])
  if("$r" -ne 'Allowed'){Emit @{k='denied'};exit 0}
}
$seen=New-Object 'System.Collections.Generic.HashSet[uint32]'
$first=$true
while($true){
  $list=Await ($l.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]])
  foreach($n in $list){
    if(-not $seen.Add($n.Id)){continue}
    if($first){continue}
    $b=$n.Notification.Visual.GetBinding('ToastGeneric')
    if(-not $b){continue}
    $txt=@($b.GetTextElements()|ForEach-Object{$_.Text})
    Emit @{k='toast';id="$($n.Id)";app=$n.AppInfo.DisplayInfo.DisplayName;t=($txt|Select-Object -First 1);b=(($txt|Select-Object -Skip 1) -join ' ');at=$n.CreationTime.ToUnixTimeMilliseconds()}
  }
  $first=$false
  if($seen.Count -gt 2000){$seen.Clear();$first=$true}
  Start-Sleep -Milliseconds 1500
}
`;
