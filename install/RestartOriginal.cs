using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// Runs as the ordinary user. Restart Manager is only allowed to request a
// normal shutdown of the exact registered processes, never a forced shutdown.
internal static class RestartOriginal {
  [StructLayout(LayoutKind.Sequential)] struct UniqueProcess {
    public uint Pid;
    public System.Runtime.InteropServices.ComTypes.FILETIME Started;
  }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct ProcessInfo {
    public UniqueProcess Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string Name;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=64)] public string Service;
    public uint Kind, Status, Session;
    [MarshalAs(UnmanagedType.Bool)] public bool Restartable;
  }
  [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)] static extern int RmStartSession(out uint session, uint flags, StringBuilder key);
  [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)] static extern int RmRegisterResources(uint session, uint files, string[] names, uint count, UniqueProcess[] processes, uint services, string[] serviceNames);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint session, out uint needed, ref uint count, [In,Out] ProcessInfo[] processes, ref uint reboot);
  [DllImport("rstrtmgr.dll")] static extern int RmShutdown(uint session, uint flags, IntPtr callback);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint session);
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
  static void Check(bool valid, string reason) { if(!valid)throw new InvalidOperationException(reason); }
  static UniqueProcess Identity(Process p) {
    long stamp=p.StartTime.ToUniversalTime().ToFileTimeUtc();
    return new UniqueProcess { Pid=(uint)p.Id, Started=new System.Runtime.InteropServices.ComTypes.FILETIME { dwLowDateTime=unchecked((int)stamp),dwHighDateTime=(int)(stamp>>32) } };
  }
  static void Shutdown(Process[] processes) {
    if(processes.Length==0)return;
    UniqueProcess[] identities=processes.Select(Identity).ToArray();
    uint session;int code=RmStartSession(out session,0,new StringBuilder(33));
    if(code!=0)throw new Win32Exception(code);
    try {
      code=RmRegisterResources(session,0,null,(uint)identities.Length,identities,0,null);
      if(code!=0)throw new Win32Exception(code);
      uint needed,count=0,reboot=0;
      code=RmGetList(session,out needed,ref count,null,ref reboot);
      Check(code==0||code==234,"Cannot inspect the shutdown scope");
      var list=new ProcessInfo[needed]; count=needed;
      code=RmGetList(session,out needed,ref count,list,ref reboot);
      if(code!=0)throw new Win32Exception(code);
      var allowed=new HashSet<uint>(identities.Select(p=>p.Pid));
      Check(reboot==0&&list.Take((int)count).All(p=>allowed.Contains(p.Process.Pid)),"Shutdown scope includes another application");
      // Restart Manager may terminate a background process even without its
      // force flag. Only a main GUI application can participate in this flow.
      Check(list.Take((int)count).All(p=>p.Kind==1),"The app has no main window open. Open the original app before installing.");
      // No RmForceShutdown flag, process killing, broadcast, service or file registration.
      code=RmShutdown(session,0,IntPtr.Zero);
      if(code!=0)throw new Win32Exception(code,"The application did not accept a normal restart. No force was used.");
      foreach(var p in processes)Check(p.WaitForExit(15000),"The application has not finished exiting");
    } finally { RmEndSession(session); }
  }
  static Process[] FindOriginal(string planFile,bool runtime=false,bool targetOnly=false) {
    var plan=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(planFile));
    Check(!targetOnly||(runtime&&plan.ContainsKey("autoTarget")),"Missing automatic shutdown target");
    string package=(string)plan["package"],root=Path.GetFullPath((string)plan["root"]),stage=Path.GetDirectoryName(Path.GetFullPath(planFile));
    string expected=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"WindowsApps",package,"app");
    string privateRoot=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu",runtime?"RuntimeSessions":"OriginalPatch");
    Check(package.StartsWith("OpenAI.Codex_",StringComparison.Ordinal)&&package.EndsWith("_x64__2p2nqsd0c76g0",StringComparison.Ordinal),"Invalid package identity");
    Check(String.Equals(root,expected,StringComparison.OrdinalIgnoreCase),"Invalid original app path");
    Check(String.Equals(Path.GetDirectoryName(stage),privateRoot,StringComparison.OrdinalIgnoreCase)&&Path.GetFileName(stage).StartsWith(runtime?"session-":"pending-",StringComparison.Ordinal)&&Path.GetFileName(planFile)==(runtime?"runtime-plan.json":"plan.json"),"Invalid plan");
    Check((string)plan["sid"]==WindowsIdentity.GetCurrent().User.Value,"Wrong Windows user");
    var found=new Dictionary<uint,Process>();var parents=new Dictionary<uint,uint>();
    using(var search=new ManagementObjectSearcher("SELECT ProcessId,ParentProcessId,ExecutablePath,CommandLine,CreationDate FROM Win32_Process WHERE Name='ChatGPT.exe'"))
    using(var items=search.Get())foreach(ManagementObject item in items)using(item){
      if(!String.Equals(item["ExecutablePath"] as string,Path.Combine(root,"ChatGPT.exe"),StringComparison.OrdinalIgnoreCase))continue;
      if(runtime&&plan.ContainsKey("probe")&&Convert.ToBoolean(plan["probe"])){
        // An anonymous test's cleanup is never a shutdown scope for another
        // original window, even though both have the same signed executable.
        if(Convert.ToInt32(item["ProcessId"])!=Convert.ToInt32(plan["guiPid"]))continue;
        string command=item["CommandLine"] as string??"";
        Check(command.Contains("--user-data-dir")&&command.Contains(Path.Combine(stage,"ui")),"Probe profile changed");
        Check(ManagementDateTimeConverter.ToDateTime((string)item["CreationDate"]).ToUniversalTime().ToString("o")==((string)plan["guiCreated"]),"Probe identity changed");
      }
      if(runtime&&!(plan.ContainsKey("probe")&&Convert.ToBoolean(plan["probe"]))&&(item["CommandLine"] as string??"").Contains("--user-data-dir"))continue;
      uint id=(uint)item["ProcessId"];var p=Process.GetProcessById((int)id);
      Check(p.SessionId==Process.GetCurrentProcess().SessionId,"Application belongs to another Windows session");
      found.Add(id,p);parents.Add(id,(uint)item["ParentProcessId"]);
    }
    var roots=found.Where(p=>!found.ContainsKey(parents[p.Key])).Select(p=>p.Value).ToArray();
    foreach(var p in found.Values.Except(roots))p.Dispose();
    if(runtime&&plan.ContainsKey("autoTarget")){
      var target=(Dictionary<string,object>)plan["autoTarget"];
      int pid=Convert.ToInt32(target["pid"]);long ticks=Int64.Parse((string)target["ticks"]);
      if(targetOnly){var wanted=roots.Where(p=>p.Id==pid).ToArray();foreach(var other in roots.Where(p=>p.Id!=pid))other.Dispose();roots=wanted;if(roots.Length==0)return roots;}
      // Automatic attachment may close only the exact newly opened main GUI.
      // Multiple originals, old GUI sessions and PID reuse are refused.
      Check(roots.Length==1&&roots[0].Id==pid&&roots[0].StartTime.ToUniversalTime().Ticks==ticks&&(DateTime.UtcNow-roots[0].StartTime.ToUniversalTime()).TotalSeconds<=30,"Automatic restart target changed or is no longer new");
    }
    return roots;
  }
  sealed class Fixture : Form {
    readonly bool refuse;
    public Fixture(bool refuse,bool mainWindow) { this.refuse=refuse;ShowInTaskbar=mainWindow;StartPosition=FormStartPosition.Manual;Location=new System.Drawing.Point(-32000,-32000);Text="Account Menu restart self-test"; }
    protected override void OnFormClosing(FormClosingEventArgs e) { if(refuse)e.Cancel=true;base.OnFormClosing(e); }
    protected override void WndProc(ref Message m) {
      if(m.Msg==0x11){m.Result=refuse?IntPtr.Zero:new IntPtr(1);return;}
      if(m.Msg==0x16&&m.WParam!=IntPtr.Zero){Close();return;}
      base.WndProc(ref m);
    }
  }
  [STAThread] static int Main(string[] args) {
    if(args.Length!=2)return 2;
    try {
      if(args[0]=="--fixture"||args[0]=="--fixture-refuse"||args[0]=="--fixture-background") {
        string ready=Path.GetFullPath(args[1]);Check(Path.GetFileName(ready).StartsWith("restart-self-test-",StringComparison.Ordinal),"Invalid fixture marker");
        using(var form=new Fixture(args[0]=="--fixture-refuse",args[0]!="--fixture-background")){form.Shown+=delegate{File.WriteAllText(ready,"ready");};Application.Run(form);}return 0;
      }
      if(args[0]=="--self-test") {
        string report=Path.GetFullPath(args[1]);Check(Path.GetFileName(report).StartsWith("restart-self-test-",StringComparison.Ordinal),"Invalid report");
        string ready=report+".ready";
        foreach(string mode in new[]{"--fixture","--fixture-refuse","--fixture-background"}) {
          if(File.Exists(ready))File.Delete(ready);
          bool refuse=mode!="--fixture";
          using(var p=Process.Start(new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName,mode+" \""+ready+"\""){UseShellExecute=false,CreateNoWindow=true})) {
            try {
              for(int i=0;i<100&&!File.Exists(ready)&&!p.HasExited;i++)Thread.Sleep(50);
              Check(File.Exists(ready),"Fixture did not start");
              bool rejected=false;try{Shutdown(new[]{p});}catch(Win32Exception){rejected=true;}catch(InvalidOperationException){rejected=true;}
              Check(refuse?rejected&&!p.HasExited:!rejected&&p.HasExited,"Shutdown fixture failed: veto="+refuse+", rejected="+rejected+", exited="+p.HasExited);
            } finally { if(!p.HasExited){p.Kill();p.WaitForExit();} }
          }
        }
        File.Delete(ready);File.WriteAllText(report,"{\"normalShutdown\":true,\"vetoRespected\":true,\"backgroundLeftRunning\":true,\"originalAppTouched\":false}");return 0;
      }
      Check(args[0]=="--close"||args[0]=="--close-runtime"||args[0]=="--close-auto-target","Unknown operation");
      var originals=FindOriginal(args[1],args[0]!="--close",args[0]=="--close-auto-target");try{Shutdown(originals);}finally{foreach(var p in originals)p.Dispose();}return 0;
    } catch(Exception error) { Console.Error.WriteLine(error.Message);return 1; }
  }
}
