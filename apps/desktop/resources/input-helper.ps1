# NotchAI smart recording: reports mouse button presses and "the user is typing" on stdout.
#   D x y L|R|M   button down     U x y L|R|M   button up     K   keyboard (or wheel) activity
# Buttons are read by polling the mouse-button state; typing is inferred from the system's last-input time.
# No hooks are installed and no key is ever read. Coordinates are physical screen pixels.
# Exits when its parent closes stdin or goes away.
Add-Type -TypeDefinition @'
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
public static class InputWatch {
  [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct LII { public uint size; public uint time; }
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LII p);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
  public static void Run(int parentPid) {
    SetProcessDPIAware();
    var o = Console.Out;
    var watch = new Thread(() => { try { while (Console.In.Read() >= 0) { } } catch { } Environment.Exit(0); });
    watch.IsBackground = true; watch.Start();
    int[] vks = { 1, 2, 4 }; string[] names = { "L", "R", "M" }; bool[] was = new bool[3];
    uint seen = 0; PT last; GetCursorPos(out last); long lastBtn = 0; int n = 0;
    while (true) {
      Thread.Sleep(15);
      PT p; GetCursorPos(out p);
      for (int i = 0; i < 3; i++) {
        bool d = Down(vks[i]);
        if (d != was[i]) { was[i] = d; lastBtn = Environment.TickCount; o.WriteLine((d ? "D " : "U ") + p.x + " " + p.y + " " + names[i]); o.Flush(); }
      }
      var li = new LII(); li.size = 8;
      if (GetLastInputInfo(ref li) && li.time != seen) {
        bool moved = p.x != last.x || p.y != last.y;
        if (seen != 0 && !moved && Environment.TickCount - lastBtn > 250) { o.WriteLine("K"); o.Flush(); }
        seen = li.time;
      }
      last = p;
      if (++n % 130 == 0) { try { Process.GetProcessById(parentPid); } catch { return; } }
    }
  }
}
'@
$parent = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
[InputWatch]::Run([int]$parent)
