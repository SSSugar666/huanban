using System;
using System.IO;
using System.Text;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

// Standard CreateProcess activation of the registered AppExecLink. Only NUL
// handles and a private stderr file are inherited. The GUI must never retain
// an installer's result pipes; early JavaScript errors must still be recorded.
internal static class RuntimeAlias {
  [StructLayout(LayoutKind.Sequential)] struct Security {public uint Size;public IntPtr Descriptor;[MarshalAs(UnmanagedType.Bool)]public bool Inherit;}
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct Startup {public uint Size;public IntPtr Reserved,Desktop,Title;public uint X,Y,Width,Height,CharsX,CharsY,Fill,Flags;public ushort Show,ReservedSize;public IntPtr ReservedBytes,Input,Output,Error;}
  [StructLayout(LayoutKind.Sequential)] struct StartupEx {public Startup Startup;public IntPtr Attributes;}
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {public IntPtr Process,Thread;public uint Pid,Tid;}
  [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern SafeFileHandle CreateFile(string name,uint access,uint share,ref Security security,uint disposition,uint flags,IntPtr template);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,uint flags,ref IntPtr size);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr key,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
  [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CreateProcess(string application,StringBuilder command,IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr environment,string directory,ref StartupEx startup,out ProcessInfo process);
  static int Main(string[] args) {
    if(args.Length!=1)return 2;
    IntPtr attributes=IntPtr.Zero,handleList=IntPtr.Zero,environment=IntPtr.Zero;bool attributesReady=false;
    try {
      var json=new JavaScriptSerializer();var p=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(args[0]));
      if((string)p["sid"]!=WindowsIdentity.GetCurrent().User.Value)throw new Exception("Wrong Windows user");
      string alias=Path.GetFullPath((string)p["alias"]),stage=Path.GetDirectoryName(Path.GetFullPath(args[0]));
      string aliases=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Microsoft","WindowsApps");
      if(!String.Equals(Path.GetDirectoryName(alias),aliases,StringComparison.OrdinalIgnoreCase)||Path.GetFileName(alias)!="chatgpt-desktop.exe")throw new Exception("Invalid official alias");
      int port=Convert.ToInt32(p["debugPort"]);if(port<1024||port>65535)throw new Exception("Invalid local port");
      bool probe=p.ContainsKey("probe")&&Convert.ToBoolean(p["probe"]);
      var variables=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);
      foreach(DictionaryEntry entry in Environment.GetEnvironmentVariables())variables[(string)entry.Key]=(string)entry.Value;
      variables["CODEX_CLI_PATH"]=Path.Combine(stage,"RuntimeShim.exe");variables["CAM_RUNTIME_PLAN"]=Path.GetFullPath(args[0]);variables.Remove("NODE_OPTIONS");variables.Remove("NODE_PATH");
      string command="\""+alias+"\" --remote-debugging-address=127.0.0.1 --remote-debugging-port="+port;
      if(probe){string home=Path.Combine(stage,"home"),ui=Path.Combine(stage,"ui");Directory.CreateDirectory(home);Directory.CreateDirectory(ui);variables["CODEX_HOME"]=home;variables["CODEX_SQLITE_HOME"]=home;variables["CODEX_ELECTRON_USER_DATA_PATH"]=ui;command+=" --user-data-dir=\""+ui+"\"";foreach(string key in new[]{"OPENAI_API_KEY","CODEX_API_KEY","CODEX_ACCESS_TOKEN"})variables.Remove(key);}
      var block=new StringBuilder();foreach(var item in variables)block.Append(item.Key).Append('=').Append(item.Value).Append('\0');block.Append('\0');environment=Marshal.StringToHGlobalUni(block.ToString());
      var security=new Security{Size=(uint)Marshal.SizeOf(typeof(Security)),Inherit=true};
      using(var nullHandle=CreateFile("NUL",0xC0000000,3,ref security,3,0,IntPtr.Zero)) {
      using(var errorHandle=CreateFile(Path.Combine(stage,"original-startup.log"),4,7,ref security,4,0x80,IntPtr.Zero)) {
        if(nullHandle.IsInvalid)throw new Win32Exception();
        if(errorHandle.IsInvalid)throw new Win32Exception();
        IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);attributes=Marshal.AllocHGlobal(size);
        if(!InitializeProcThreadAttributeList(attributes,1,0,ref size))throw new Win32Exception();attributesReady=true;
        handleList=Marshal.AllocHGlobal(IntPtr.Size*2);Marshal.WriteIntPtr(handleList,nullHandle.DangerousGetHandle());Marshal.WriteIntPtr(handleList,IntPtr.Size,errorHandle.DangerousGetHandle());
        if(!UpdateProcThreadAttribute(attributes,0,new IntPtr(0x20002),handleList,new IntPtr(IntPtr.Size*2),IntPtr.Zero,IntPtr.Zero))throw new Win32Exception();
        // The helper itself is hidden, but its original GUI must be shown.
        // Do not inherit the helper's hidden startup state through activation.
        var startup=new StartupEx{Attributes=attributes,Startup=new Startup{Size=(uint)Marshal.SizeOf(typeof(StartupEx)),Flags=0x101,Show=1,Input=nullHandle.DangerousGetHandle(),Output=nullHandle.DangerousGetHandle(),Error=errorHandle.DangerousGetHandle()}};
        ProcessInfo child;
        if(!CreateProcess(null,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,true,0x08000000|0x80000|0x400,environment,null,ref startup,out child))throw new Win32Exception();
        CloseHandle(child.Thread);CloseHandle(child.Process);Console.WriteLine(json.Serialize(new{pid=child.Pid}));
      }
      }
      return 0;
    } catch(Exception error){var native=error as Win32Exception;Console.Error.WriteLine(native==null?"Official alias launch failed.":"Official alias launch failed (Windows "+native.NativeErrorCode+").");return 1;}
    finally{if(attributesReady)DeleteProcThreadAttributeList(attributes);if(attributes!=IntPtr.Zero)Marshal.FreeHGlobal(attributes);if(handleList!=IntPtr.Zero)Marshal.FreeHGlobal(handleList);if(environment!=IntPtr.Zero)Marshal.FreeHGlobal(environment);}
  }
}
