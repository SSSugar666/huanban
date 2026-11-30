using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Web.Script.Serialization;
internal static class RuntimeWindow {
  [DllImport("user32.dll")]static extern bool ShowWindowAsync(IntPtr window,int command);
  [DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")]static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")]static extern bool IsHungAppWindow(IntPtr window);
  [DllImport("user32.dll")]static extern bool IsWindow(IntPtr window);
  delegate bool WindowCallback(IntPtr window,IntPtr argument);
  [DllImport("user32.dll")]static extern bool EnumWindows(WindowCallback callback,IntPtr argument);
  [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr window,out uint process);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr window,StringBuilder text,int count);
  [DllImport("user32.dll")]static extern int GetWindowTextLength(IntPtr window);
  [DllImport("user32.dll")]static extern IntPtr GetWindow(IntPtr window,uint command);
  static int Main(string[] args){
    bool inspect=args.Length==2&&args[0]=="--inspect";
    if(args.Length!=1&&!inspect)return 2;
    try{
      string file=Path.GetFullPath(args[inspect?1:0]),sessions=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","RuntimeSessions");
      if(Path.GetDirectoryName(Path.GetDirectoryName(file))!=sessions||Path.GetFileName(file)!="runtime-plan.json"||!Path.GetFileName(Path.GetDirectoryName(file)).StartsWith("session-",StringComparison.Ordinal))return 2;
      for(string p=file;!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p))if((File.Exists(p)||Directory.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)return 2;
      var plan=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
      if((string)plan["sid"]!=WindowsIdentity.GetCurrent().User.Value)return 2;
      string app=Path.GetFullPath((string)plan["appExe"]),expected=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"WindowsApps",(string)plan["package"],"app","ChatGPT.exe");
      if(!String.Equals(app,expected,StringComparison.OrdinalIgnoreCase)||!((string)plan["package"]).StartsWith("OpenAI.Codex_",StringComparison.Ordinal))return 2;
      int pid=Convert.ToInt32(plan["guiPid"]);bool verified=false;
      using(var search=new ManagementObjectSearcher("SELECT ExecutablePath,CreationDate FROM Win32_Process WHERE ProcessId="+pid))
      using(var items=search.Get())foreach(ManagementObject item in items)using(item){
        string born=ManagementDateTimeConverter.ToDateTime((string)item["CreationDate"]).ToUniversalTime().ToString("o");
        verified=String.Equals(item["ExecutablePath"] as string,app,StringComparison.OrdinalIgnoreCase)&&born==(string)plan["guiCreated"];
      }
      if(!verified)return 2;
      using(var process=Process.GetProcessById(pid)){
        if(process.SessionId!=Process.GetCurrentProcess().SessionId)return 2;
        var windows=new List<IntPtr>();
        EnumWindows((candidate,unused)=>{uint owner;GetWindowThreadProcessId(candidate,out owner);if(owner==(uint)pid&&GetWindow(candidate,4)==IntPtr.Zero&&GetWindowTextLength(candidate)>0){var name=new StringBuilder(128);GetClassName(candidate,name,128);if(name.ToString()=="Chrome_WidgetWin_1")windows.Add(candidate);}return true;},IntPtr.Zero);
        // Electron can have more than one top-level window. Prefer the actual
        // visible main window; never guess among several hidden windows.
        IntPtr window=process.MainWindowHandle;
        if(!windows.Contains(window)){
          var visible=windows.FindAll(w=>IsWindowVisible(w));
          if(visible.Count==1)window=visible[0];
          else if(windows.Count==1)window=windows[0];
          else return 3;
        }
        if(IsHungAppWindow(window))return 5;
        if(inspect)return IsWindowVisible(window)&&!IsIconic(window)?0:6;
        ShowWindowAsync(window,IsIconic(window)?9:5);
        bool foreground=SetForegroundWindow(window);
        for(int attempt=0;attempt<20;attempt++){
          if(IsWindow(window)&&IsWindowVisible(window)&&!IsIconic(window)&&!IsHungAppWindow(window))return foreground?0:4;
          System.Threading.Thread.Sleep(50);
        }
        return 6;
      }
    }catch{return 1;}
  }
}
