using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Management;
using System.Web.Script.Serialization;
using Microsoft.Win32;

// A per-user sign-in companion, not a Windows service. Never edits the app or
// launches it at sign-in: only a newly opened original GUI can trigger a handoff.
internal static class RuntimeWatcher {
  const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
  const string RunName="CodexAccountMenu";
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  static readonly Dictionary<int,long> Attempted=new Dictionary<int,long>();
  delegate void WinEvent(IntPtr hook,uint eventType,IntPtr window,int objectId,int childId,uint thread,uint time);
  [System.Runtime.InteropServices.DllImport("user32.dll")]static extern IntPtr SetWinEventHook(uint first,uint last,IntPtr module,WinEvent callback,uint process,uint thread,uint flags);
  [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool UnhookWinEvent(IntPtr hook);
  [System.Runtime.InteropServices.DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr window,out uint process);
  [System.Runtime.InteropServices.DllImport("user32.dll")]static extern IntPtr GetWindow(IntPtr window,uint command);
  [System.Runtime.InteropServices.DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr window);
  [System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]static extern int GetClassName(IntPtr window,System.Text.StringBuilder text,int count);
  static readonly Dictionary<int,DateTime> Wakes=new Dictionary<int,DateTime>();
  static readonly Dictionary<int,KeyValuePair<long,bool>> PrivateProfiles=new Dictionary<int,KeyValuePair<long,bool>>();
  static bool PrivateProfile(Process process){
    long ticks=process.StartTime.ToUniversalTime().Ticks;KeyValuePair<long,bool> cached;
    if(PrivateProfiles.TryGetValue(process.Id,out cached)&&cached.Key==ticks)return cached.Value;
    using(var value=new ManagementObject("Win32_Process.Handle='"+process.Id+"'")){value.Get();bool privateProfile=(value["CommandLine"] as string??"").Contains("--user-data-dir");PrivateProfiles[process.Id]=new KeyValuePair<long,bool>(ticks,privateProfile);return privateProfile;}
  }
  static bool KnownManaged(Process process){
    try{
      string sessions=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","RuntimeSessions"),activeFile=Path.Combine(sessions,"active.json");NoLinks(activeFile);
      var active=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(activeFile));string file=Path.GetFullPath((string)active["plan"]);
      if(Path.GetDirectoryName(Path.GetDirectoryName(file))!=sessions||Path.GetFileName(file)!="runtime-plan.json")return false;NoLinks(file);
      var plan=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
      return !Convert.ToBoolean(plan["probe"])&&Convert.ToInt32(plan["guiPid"])==process.Id&&String.Equals((string)plan["appExe"],process.MainModule.FileName,StringComparison.OrdinalIgnoreCase)&&SameCreation(DateTime.Parse((string)plan["guiCreated"],CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.RoundtripKind).ToUniversalTime(),process.StartTime.ToUniversalTime());
    }catch{return false;}
  }
  static bool SameCreation(DateTime serialized,DateTime actual){return serialized.Ticks/10==actual.Ticks/10;}
  static readonly object AttemptLock=new object();
  static readonly Dictionary<int,long> InFlight=new Dictionary<int,long>();
  static readonly Dictionary<int,DateTime> RetryAfter=new Dictionary<int,DateTime>();
  static bool FinishDispatch(int pid,long ticks,int exitCode) {
    lock(AttemptLock){
      long current;
      if(!InFlight.TryGetValue(pid,out current)||current!=ticks)return false;
      InFlight.Remove(pid);
      if(exitCode!=75)return false;
      if(Attempted.TryGetValue(pid,out current)&&current==ticks)Attempted.Remove(pid);
      Wakes.Remove(pid);RetryAfter[pid]=DateTime.UtcNow.AddSeconds(2);
      return true;
    }
  }
  static void Dispatch(Process process,string launcher,string root){
    DispatchIdentity(process.Id,process.StartTime.ToUniversalTime().Ticks,launcher,root);
  }
  static void DispatchIdentity(int pid,long ticks,string launcher,string root,bool repeat=false){
    lock(AttemptLock){long previous;DateTime last;
      if(InFlight.TryGetValue(pid,out previous)&&previous==ticks)return;
      if(RetryAfter.TryGetValue(pid,out last)&&DateTime.UtcNow<last)return;
      if(repeat){if(Wakes.TryGetValue(pid,out last)&&(DateTime.UtcNow-last).TotalSeconds<3)return;Wakes[pid]=DateTime.UtcNow;}else if(Attempted.TryGetValue(pid,out previous)&&previous==ticks)return;
      Attempted[pid]=ticks;InFlight[pid]=ticks;
    }
    var start=new ProcessStartInfo(launcher,"--auto "+pid.ToString(CultureInfo.InvariantCulture)+" "+ticks.ToString(CultureInfo.InvariantCulture)){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root};
    try {
      var child=Process.Start(start);
      System.Threading.ThreadPool.QueueUserWorkItem(_=>{try{child.WaitForExit();FinishDispatch(pid,ticks,child.ExitCode);}catch{FinishDispatch(pid,ticks,1);}finally{child.Dispose();}});
    }catch{FinishDispatch(pid,ticks,1);throw;}
  }
  static string Command(string exe){return "\""+exe+"\"";}
  static bool Enabled(string settings){try{var s=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(settings));return Convert.ToInt32(s["format"])==1&&Convert.ToBoolean(s["enabled"]);}catch{return false;}}
  static bool Registered(string exe){using(var key=Registry.CurrentUser.OpenSubKey(RunKey)){return key!=null&&String.Equals(key.GetValue(RunName) as string,Command(exe),StringComparison.OrdinalIgnoreCase);}}
  static bool Candidate(string exe,string programs,int session,int expectedSession,DateTime started,DateTime now,bool attempted){
    string prefix=Path.Combine(programs,"WindowsApps","OpenAI.Codex_");
    return !attempted&&session==expectedSession&&exe.StartsWith(prefix,StringComparison.OrdinalIgnoreCase)&&exe.EndsWith(@"_x64__2p2nqsd0c76g0\app\ChatGPT.exe",StringComparison.OrdinalIgnoreCase)&&now>=started&&(now-started).TotalSeconds<=30;
  }
  static void NoLinks(string file){for(string p=Path.GetFullPath(file);!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p))if((File.Exists(p)||Directory.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new IOException("Redirected runtime");}
  static int SelfTest(string report){
    try{
      string programs=Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),exe=Path.Combine(programs,@"WindowsApps\OpenAI.Codex_26.1120.6357.0_x64__2p2nqsd0c76g0\app\ChatGPT.exe");
      DateTime now=DateTime.UtcNow;
      var microsecond=new DateTime(now.Ticks-now.Ticks%10,DateTimeKind.Utc);
      if(!SameCreation(microsecond,microsecond.AddTicks(9))||SameCreation(microsecond,microsecond.AddTicks(10)))throw new Exception();
      if(!Candidate(exe,programs,1,1,now.AddSeconds(-2),now,false)||Candidate(exe,programs,2,1,now,now,false)||Candidate(exe,programs,1,1,now.AddSeconds(-31),now,false)||Candidate(exe,programs,1,1,now,now,true)||Candidate(exe.Replace("OpenAI.Codex_","Other.Codex_"),programs,1,1,now,now,false)||Candidate(exe,programs,1,1,now.AddSeconds(1),now,false))throw new Exception();
      Attempted[123]=456;InFlight[123]=456;
      if(!FinishDispatch(123,456,75)||Attempted.ContainsKey(123)||InFlight.ContainsKey(123)||!RetryAfter.ContainsKey(123))throw new Exception();
      Attempted[123]=456;InFlight[123]=456;
      if(FinishDispatch(123,456,1)||!Attempted.ContainsKey(123))throw new Exception();
      InFlight[123]=789;if(FinishDispatch(123,456,75)||InFlight[123]!=789)throw new Exception();
      File.WriteAllText(report,"{\"ok\":true,\"recentOriginalOnly\":true,\"otherSessionRejected\":true,\"noRepeatForSameProcess\":true,\"busyDispatchRetried\":true,\"realFailureNotRetried\":true,\"pidReuseRejected\":true,\"originalAppTouched\":false}");return 0;
    }catch{return 1;}
  }
  static int Main(string[] args){
    if(args.Length==2&&args[0]=="--self-test")return SelfTest(Path.GetFullPath(args[1]));
    if(args.Length==3&&args[0]=="--probe-events")return ProbeEvents(args[1],args[2]);
    if(args.Length!=0)return 2;
    try{
      string root=Path.GetDirectoryName(AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar));
      string exe=Path.Combine(root,"bin","RuntimeWatcher.exe"),launcher=Path.Combine(root,"CodexAccountMenu.exe");
      string expected=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","CodexAccountMenuRuntime");
      if(!String.Equals(Path.GetDirectoryName(root),expected,StringComparison.OrdinalIgnoreCase))return 2;
      NoLinks(exe);NoLinks(launcher);
      string settings=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","integration.json");
      using(var mutex=new Mutex(false,@"Local\CodexAccountMenuRuntimeWatcher")){
        if(!mutex.WaitOne(12000))return 0;
        try{
          int session=Process.GetCurrentProcess().SessionId;string programs=Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
          // Normal user-level window events cover restoring an old GUI after
          // polling's new-process window has elapsed. No privileged process
          // tracing or elevated event namespace is required.
          WinEvent callback=(hook,eventType,window,objectId,childId,thread,time)=>{
            try{
              if(window==IntPtr.Zero||eventType==0x8002&&(objectId!=0||childId!=0)||!Registered(exe)||!Enabled(settings))return;
              uint owner;GetWindowThreadProcessId(window,out owner);
              using(var process=Process.GetProcessById((int)owner)){
                if(process.SessionId!=session||GetWindow(window,4)!=IntPtr.Zero)return;
                var name=new System.Text.StringBuilder(128);GetClassName(window,name,128);
                if(name.ToString()!="Chrome_WidgetWin_1"||!IsWindowVisible(window))return;
                bool managed=KnownManaged(process);
                if(!Candidate(process.MainModule.FileName,programs,session,session,process.StartTime.ToUniversalTime(),DateTime.UtcNow,false)&&!managed)return;
                if(PrivateProfile(process))return;
                DispatchIdentity(process.Id,process.StartTime.ToUniversalTime().Ticks,launcher,root,managed);
              }
            }catch{}
          };
          IntPtr foreground=SetWinEventHook(3,3,IntPtr.Zero,callback,0,0,0),shown=SetWinEventHook(0x8002,0x8002,IntPtr.Zero,callback,0,0,0);
          DateTime nextPoll=DateTime.MinValue;
          try{
          while(Registered(exe)&&File.Exists(launcher)){
            System.Windows.Forms.Application.DoEvents();
            if(DateTime.UtcNow<nextPoll){Thread.Sleep(25);continue;}
            nextPoll=DateTime.UtcNow.AddSeconds(1);
            if(Enabled(settings)){
              var live=new HashSet<int>();
              foreach(var process in Process.GetProcessesByName("ChatGPT"))using(process){
                try{
                  live.Add(process.Id);long ticks=process.StartTime.ToUniversalTime().Ticks,old;
                  lock(AttemptLock)if(Attempted.TryGetValue(process.Id,out old)&&old==ticks)continue;
                  if(!Candidate(process.MainModule.FileName,programs,process.SessionId,session,process.StartTime.ToUniversalTime(),DateTime.UtcNow,false)||process.MainWindowHandle==IntPtr.Zero)continue;
                  // Mark before launch: a declined/incompatible launch is never
                  // retried against the same GUI, preventing restart loops.
                  if(!PrivateProfile(process))Dispatch(process,launcher,root);
                }catch{}
              }
              lock(AttemptLock)foreach(int pid in new List<int>(Attempted.Keys))if(!live.Contains(pid)){Attempted.Remove(pid);Wakes.Remove(pid);PrivateProfiles.Remove(pid);RetryAfter.Remove(pid);}
            }
            Thread.Sleep(25);
          }
          }finally{if(foreground!=IntPtr.Zero)UnhookWinEvent(foreground);if(shown!=IntPtr.Zero)UnhookWinEvent(shown);GC.KeepAlive(callback);}
        }finally{mutex.ReleaseMutex();}
      }
      return 0;
    }catch{return 1;}
  }
  static int ProbeEvents(string planFile,string report){
    try{
      planFile=Path.GetFullPath(planFile);NoLinks(planFile);
      string sessions=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","RuntimeSessions");
      if(Path.GetDirectoryName(Path.GetDirectoryName(planFile))!=sessions||Path.GetFileName(planFile)!="runtime-plan.json")return 2;
      var plan=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(planFile));
      if(!Convert.ToBoolean(plan["probe"]))return 2;
      int pid=Convert.ToInt32(plan["guiPid"]);string ui=Path.Combine(Path.GetDirectoryName(planFile),"ui");
      using(var value=new ManagementObject("Win32_Process.Handle='"+pid+"'")){
        value.Get();if((value["ExecutablePath"] as string)!=(string)plan["appExe"]||ManagementDateTimeConverter.ToDateTime((string)value["CreationDate"]).ToUniversalTime().ToString("o")!=(string)plan["guiCreated"]||!(value["CommandLine"] as string??"").Contains("--user-data-dir=\""+ui+"\""))return 2;
      }
      if(File.Exists(Path.Combine(Path.GetDirectoryName(planFile),"home","auth.json")))return 2;
      bool received=false;
      WinEvent callback=(hook,type,window,objectId,childId,thread,time)=>{uint owner;GetWindowThreadProcessId(window,out owner);if(owner==(uint)pid&&window!=IntPtr.Zero&&(type==3||objectId==0&&childId==0)&&IsWindowVisible(window))received=true;};
      IntPtr foreground=SetWinEventHook(3,3,IntPtr.Zero,callback,0,0,0),shown=SetWinEventHook(0x8002,0x8002,IntPtr.Zero,callback,0,0,0);
      if(foreground==IntPtr.Zero||shown==IntPtr.Zero)return 1;
      try{
        File.WriteAllText(report,"{\"watching\":true}");DateTime deadline=DateTime.UtcNow.AddSeconds(15);
        while(!received&&DateTime.UtcNow<deadline){System.Windows.Forms.Application.DoEvents();Thread.Sleep(25);}
        File.WriteAllText(report,Json.Serialize(new{ok=received,userLevelWindowEvent=received,anonymousProbe=true,productionWindowsTouched=false}));return received?0:1;
      }finally{UnhookWinEvent(foreground);UnhookWinEvent(shown);GC.KeepAlive(callback);}
    }catch{return 1;}
  }
}
