using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;

// Verify only the bounded local CDP listener. No traffic or process command
// lines are read, and no process/window is modified.
static class ListenerIdentity {
  [DllImport("iphlpapi.dll", SetLastError=true)]
  static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int family, int tableClass, uint reserved);
  static int Main() {
    IntPtr table = IntPtr.Zero;
    try {
      var buffer = new char[8193];
      int length = 0, count;
      while (length < buffer.Length && (count = Console.In.Read(buffer, length, buffer.Length-length)) > 0) length += count;
      if (length == buffer.Length) return 1;
      var request = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(new string(buffer, 0, length));
      int port = Convert.ToInt32(request["port"]), pid = Convert.ToInt32(request["pid"]);
      if (port < 1024 || port > 65535 || pid <= 0) return 1;
      using (var process = Process.GetProcessById(pid)) {
        if (process.HasExited || !String.Equals(Path.GetFullPath(process.MainModule.FileName), Path.GetFullPath((string)request["appExe"]), StringComparison.OrdinalIgnoreCase)) return 1;
        object born;
        if (request.TryGetValue("created", out born) && born != null && !String.IsNullOrEmpty((string)born)) {
          var expected = DateTime.Parse((string)born, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind).ToUniversalTime();
          // Win32_Process.CreationDate serializes microseconds, not 100ns ticks.
          if (process.StartTime.ToUniversalTime().Ticks/10 != expected.Ticks/10) return 1;
        }
        int size = 0;
        uint result = GetExtendedTcpTable(IntPtr.Zero, ref size, true, 2, 3, 0);
        if (result != 122 || size < 4 || size > 32*1024*1024) return 1;
        table = Marshal.AllocHGlobal(size);
        if (GetExtendedTcpTable(table, ref size, true, 2, 3, 0) != 0) return 1;
        int rows = Marshal.ReadInt32(table), matches = 0;
        if (rows < 0 || rows > (size-4)/24) return 1;
        bool owned = false;
        for (int i=0; i<rows; i++) {
          var row = IntPtr.Add(table, 4+i*24);
          int actualPort = (Marshal.ReadByte(row, 8)<<8) | Marshal.ReadByte(row, 9);
          if (actualPort != port) continue;
          matches++;
          owned = Marshal.ReadInt32(row, 4) == 0x0100007f && Marshal.ReadInt32(row, 20) == pid;
        }
        return matches == 1 && owned && !process.HasExited ? 0 : 1;
      }
    } catch { return 1; }
    finally { if (table != IntPtr.Zero) Marshal.FreeHGlobal(table); }
  }
}
