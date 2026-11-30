using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Management;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Web.Script.Serialization;
using System.Threading;
using System.Text;

// Finite local preparation actions. Avoid starting a PowerShell process for
// every process check and for ACLs on this application's own private folders.
static class RuntimeHost {
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  static string Text(Dictionary<string,object> value,string key){object item;return value.TryGetValue(key,out item)?item as string:null;}
  static void NoLinks(string file){for(string p=Path.GetFullPath(file);!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p))if((Directory.Exists(p)||File.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new IOException();}
  static bool Original(string file){
    string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"WindowsApps")+Path.DirectorySeparatorChar;
    string full=Path.GetFullPath(file);
    return full.StartsWith(root+"OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)&&full.EndsWith(@"_x64__2p2nqsd0c76g0\app\ChatGPT.exe",StringComparison.OrdinalIgnoreCase);
  }
  static object Inspect(Dictionary<string,object> input){
    int pid=Convert.ToInt32(input["pid"]);string app=Text(input,"appExe");
    if(pid<=0||!Original(app))throw new InvalidOperationException();
    try{
      using(var process=Process.GetProcessById(pid)){
        if(process.HasExited||!String.Equals(process.MainModule.FileName,app,StringComparison.OrdinalIgnoreCase))return null;
        using(var item=new ManagementObject("Win32_Process.Handle='"+pid+"'")){
          item.Get();DateTime born=process.StartTime.ToUniversalTime();
          if(!String.Equals(item["ExecutablePath"] as string,app,StringComparison.OrdinalIgnoreCase))return null;
          return new{path=app,commandLine=item["CommandLine"] as string,ticks=born.Ticks.ToString(CultureInfo.InvariantCulture),started=(long)(born-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds,created=ManagementDateTimeConverter.ToDateTime((string)item["CreationDate"]).ToUniversalTime().ToString("o"),session=process.SessionId,currentSession=Process.GetCurrentProcess().SessionId};
        }
      }
    }catch(ArgumentException){return null;}
  }
  sealed class Row {public int pid,parent;public string command;}
  static bool Private(Row row,Dictionary<int,Row> rows,HashSet<int> seen){
    if(!seen.Add(row.pid))return false;
    if((row.command??"").IndexOf("--user-data-dir",StringComparison.OrdinalIgnoreCase)>=0)return true;
    Row parent;return rows.TryGetValue(row.parent,out parent)&&Private(parent,rows,seen);
  }
  static Dictionary<int,Row> DefaultProcesses(string app){
    if(!Original(app))throw new InvalidOperationException();
    var all=new Dictionary<int,Row>();int session=Process.GetCurrentProcess().SessionId;
    using(var search=new ManagementObjectSearcher("SELECT ProcessId,ParentProcessId,ExecutablePath,CommandLine,SessionId FROM Win32_Process WHERE Name='ChatGPT.exe'"))
    using(var values=search.Get())foreach(ManagementObject item in values)using(item){
      if(Convert.ToInt32(item["SessionId"])!=session||!String.Equals(item["ExecutablePath"] as string,app,StringComparison.OrdinalIgnoreCase))continue;
      int pid=Convert.ToInt32(item["ProcessId"]);all.Add(pid,new Row{pid=pid,parent=Convert.ToInt32(item["ParentProcessId"]),command=item["CommandLine"] as string});
    }
    var normal=new Dictionary<int,Row>();foreach(var pair in all)if(!Private(pair.Value,all,new HashSet<int>()))normal.Add(pair.Key,pair.Value);
    return normal;
  }
  static object Inventory(Dictionary<string,object> input){
    var normal=DefaultProcesses(Text(input,"appExe"));
    var roots=new List<object>();foreach(var row in normal.Values)if(!normal.ContainsKey(row.parent))roots.Add(new{pid=row.pid});
    return new{present=normal.Count>0,roots=roots.ToArray()};
  }
  sealed class FamilyRow {public int pid,parent;public string file,created;}
  static bool Descendant(int pid,HashSet<int> roots,Dictionary<int,FamilyRow> all,HashSet<int> seen){
    if(roots.Contains(pid))return true;
    FamilyRow row;return seen.Add(pid)&&all.TryGetValue(pid,out row)&&Descendant(row.parent,roots,all,seen);
  }
  static object Family(Dictionary<string,object> input){
    string app=Text(input,"appExe");var normal=DefaultProcesses(app);var roots=new HashSet<int>();
    foreach(var row in normal.Values)if(!normal.ContainsKey(row.parent))roots.Add(row.pid);
    var all=new Dictionary<int,FamilyRow>();int session=Process.GetCurrentProcess().SessionId;
    using(var search=new ManagementObjectSearcher("SELECT ProcessId,ParentProcessId,ExecutablePath,CreationDate,SessionId FROM Win32_Process"))
    using(var values=search.Get())foreach(ManagementObject item in values)using(item){
      if(Convert.ToInt32(item["SessionId"])!=session)continue;
      if(item["CreationDate"] as string==null)continue;
      int pid=Convert.ToInt32(item["ProcessId"]);all[pid]=new FamilyRow{pid=pid,parent=Convert.ToInt32(item["ParentProcessId"]),file=item["ExecutablePath"] as string,created=ManagementDateTimeConverter.ToDateTime((string)item["CreationDate"]).ToUniversalTime().ToString("o")};
    }
    string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),appRoot=Path.GetDirectoryName(app)+Path.DirectorySeparatorChar;
    string nativeRoot=Path.Combine(local,"OpenAI","Codex","runtimes")+Path.DirectorySeparatorChar,menuRoot=Path.Combine(local,"Programs","CodexAccountMenuRuntime")+Path.DirectorySeparatorChar;
    string sessions=Path.Combine(local,"CodexAccountMenu","RuntimeSessions")+Path.DirectorySeparatorChar;
    int own=Process.GetCurrentProcess().Id,parent=all.ContainsKey(own)?all[own].parent:0;var result=new List<object>();
    foreach(var row in all.Values){
      if(row.pid==own||row.pid==parent||row.file==null||!Descendant(row.pid,roots,all,new HashSet<int>()))continue;
      bool component=row.file.StartsWith(appRoot,StringComparison.OrdinalIgnoreCase)||row.file.StartsWith(nativeRoot,StringComparison.OrdinalIgnoreCase)||row.file.StartsWith(menuRoot,StringComparison.OrdinalIgnoreCase)&&(Path.GetFileName(row.file)=="node.exe"||Path.GetFileName(row.file)=="RuntimeShim.exe")||row.file.StartsWith(sessions,StringComparison.OrdinalIgnoreCase)&&Path.GetFileName(row.file)=="RuntimeShim.exe";
      if(component)result.Add(new{pid=row.pid,created=row.created});
    }
    if(result.Count>128)throw new InvalidOperationException();return result.ToArray();
  }
  static object WaitFamily(Dictionary<string,object> input){
    int timeout=Convert.ToInt32(input["timeoutMs"]);if(timeout<100||timeout>12000)throw new InvalidOperationException();
    var entries=new List<KeyValuePair<int,DateTime>>();
    foreach(object value in (System.Collections.IEnumerable)input["processes"]){
      var row=(Dictionary<string,object>)value;int pid=Convert.ToInt32(row["pid"]);if(pid<=0||entries.Count>=128)throw new InvalidOperationException();
      entries.Add(new KeyValuePair<int,DateTime>(pid,DateTime.Parse((string)row["created"],CultureInfo.InvariantCulture,DateTimeStyles.RoundtripKind).ToUniversalTime()));
    }
    var clock=Stopwatch.StartNew();long quietSince=-1;
    while(true){
      int remaining=0;
      foreach(var row in entries)try{using(var p=Process.GetProcessById(row.Key)){if(!p.HasExited&&p.SessionId==Process.GetCurrentProcess().SessionId&&p.StartTime.ToUniversalTime().Ticks/10==row.Value.Ticks/10)remaining++;}}catch(ArgumentException){}
      if(remaining==0){if(quietSince<0)quietSince=clock.ElapsedMilliseconds;if(clock.ElapsedMilliseconds-quietSince>=400)return new{quiet=true,remaining=0};}else quietSince=-1;
      if(clock.ElapsedMilliseconds>=timeout)return new{quiet=false,remaining=remaining};
      Thread.Sleep(50);
    }
  }
  static object Grant(Dictionary<string,object> input){
    string file=Path.GetFullPath(Text(input,"path")),root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu");
    string sessions=Path.Combine(root,"RuntimeSessions"),parent=Path.GetDirectoryName(file),stage=parent==null?null:Path.GetFileName(parent);
    bool probe=stage!=null&&stage.StartsWith("session-",StringComparison.Ordinal)&&Path.GetDirectoryName(parent)==sessions&&Path.GetFileName(file)=="accounts";
    if(!String.Equals(file,sessions,StringComparison.OrdinalIgnoreCase)&&!String.Equals(file,Path.Combine(root,"Original"),StringComparison.OrdinalIgnoreCase)&&!probe)throw new InvalidOperationException();
    NoLinks(file);if(!Directory.Exists(file))throw new DirectoryNotFoundException();
    var current=WindowsIdentity.GetCurrent().User;
    var system=new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null);
    var inherit=InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit;
    var existing=Directory.GetAccessControl(file,AccessControlSections.Access);
    if(existing.AreAccessRulesProtected){
      var rules=existing.GetAccessRules(true,true,typeof(SecurityIdentifier));bool userAllowed=false,systemAllowed=false,valid=rules.Count==2;
      foreach(FileSystemAccessRule rule in rules){
        if(rule.AccessControlType!=AccessControlType.Allow||rule.FileSystemRights!=FileSystemRights.FullControl||rule.InheritanceFlags!=inherit||rule.PropagationFlags!=PropagationFlags.None||rule.IsInherited){valid=false;break;}
        if(rule.IdentityReference.Equals(current))userAllowed=true;
        else if(rule.IdentityReference.Equals(system))systemAllowed=true;
        else valid=false;
      }
      if(valid&&userAllowed&&systemAllowed)return new{ok=true,reused=true};
    }
    // Applying inheritable ACLs to a populated profile tree can be expensive.
    // Only establish them when the existing private descriptor is insufficient.
    var acl=new DirectorySecurity();acl.SetAccessRuleProtection(true,false);
    acl.AddAccessRule(new FileSystemAccessRule(current,FileSystemRights.FullControl,inherit,PropagationFlags.None,AccessControlType.Allow));
    acl.AddAccessRule(new FileSystemAccessRule(system,FileSystemRights.FullControl,inherit,PropagationFlags.None,AccessControlType.Allow));
    Directory.SetAccessControl(file,acl);return new{ok=true,reused=false};
  }
  static int Main(string[] args){
    if(args.Length!=1)return 2;
    try{
      Console.SetIn(new StreamReader(Console.OpenStandardInput(),new UTF8Encoding(false,true)));
      Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)){AutoFlush=true});
      var buffer=new char[16385];int length=0,count;
      while(length<buffer.Length&&(count=Console.In.Read(buffer,length,buffer.Length-length))>0)length+=count;
      if(length==buffer.Length)return 2;
      var input=Json.Deserialize<Dictionary<string,object>>(new string(buffer,0,length));object result;
      if(args[0]=="inspect-process")result=Inspect(input);
      else if(args[0]=="inventory")result=Inventory(input);
      else if(args[0]=="grant-private")result=Grant(input);
      else if(args[0]=="family")result=Family(input);
      else if(args[0]=="wait-family")result=WaitFamily(input);
      else return 2;
      Console.Write(Json.Serialize(result));return 0;
    }catch{return 1;}
  }
}
