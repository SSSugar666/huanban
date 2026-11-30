using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

internal static class PatchWorker {
  static string Step = "initializing";
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024 };
  [StructLayout(LayoutKind.Sequential)] struct Luid { public uint Low; public int High; }
  [StructLayout(LayoutKind.Sequential)] struct Privileges { public uint Count; public Luid Id; public uint Attributes; }
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr process, uint access, out SafeFileHandle token);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool LookupPrivilegeValue(string system, string name, out Luid luid);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool AdjustTokenPrivileges(SafeFileHandle token, bool disable, ref Privileges privileges, uint length, IntPtr previous, IntPtr returned);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern SafeFileHandle CreateFile(string file, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
  static string Hash(byte[] bytes) { using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant(); }
  static string Text(Dictionary<string,object> d,string key) { return (string)d[key]; }
  static Dictionary<string,object> Dict(Dictionary<string,object> d,string key) { return (Dictionary<string,object>)d[key]; }
  static void Assert(bool value,string message) { if(!value)throw new InvalidOperationException(message); }
  static bool Same(string a,string b) { return String.Equals(a,b,StringComparison.OrdinalIgnoreCase); }
  static void NoLinks(string file) {
    string p=Path.GetFullPath(file);
    while(!String.IsNullOrEmpty(p)) { if(File.Exists(p)||Directory.Exists(p))Assert((File.GetAttributes(p)&FileAttributes.ReparsePoint)==0,"Redirected paths are not supported");p=Path.GetDirectoryName(p); }
  }
  static void Enable(string name) {
    SafeFileHandle token;
    if(!OpenProcessToken(Process.GetCurrentProcess().Handle,0x20|0x8,out token))throw new Win32Exception();
    using(token) { Luid id;if(!LookupPrivilegeValue(null,name,out id))throw new Win32Exception();var p=new Privileges{Count=1,Id=id,Attributes=2};if(!AdjustTokenPrivileges(token,false,ref p,0,IntPtr.Zero,IntPtr.Zero)||Marshal.GetLastWin32Error()!=0)throw new Win32Exception(); }
  }
  static FileStream Open(string path) {
    var handle=CreateFile(path,0xC0000000,1,IntPtr.Zero,3,0x02000000,IntPtr.Zero);
    if(handle.IsInvalid){int code=Marshal.GetLastWin32Error();handle.Dispose();throw new Win32Exception(code,"Cannot open "+Path.GetFileName(path)+" for this operation (Windows error "+code+").");}
    return new FileStream(handle,FileAccess.ReadWrite);
  }
  static void Write(FileStream stream,byte[] bytes) { stream.Position=0;stream.Write(bytes,0,bytes.Length);stream.SetLength(bytes.Length);stream.Flush(true); }
  static byte[] Read(FileStream stream) { stream.Position=0;using(var mem=new MemoryStream()){stream.CopyTo(mem);return mem.ToArray();} }
  static string Acl(string file) { return File.GetAccessControl(file,AccessControlSections.Access|AccessControlSections.Owner|AccessControlSections.Group).GetSecurityDescriptorSddlForm(AccessControlSections.Access|AccessControlSections.Owner|AccessControlSections.Group); }
  static void Save(string file,object value) {
    string temp=file+".new-"+Guid.NewGuid().ToString("N");
    using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.Read))using(var writer=new StreamWriter(stream)){writer.Write(Json.Serialize(value));writer.Flush();stream.Flush(true);}
    if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);
  }
  static bool Running(string root) {
    foreach(var process in Process.GetProcessesByName("ChatGPT"))using(process){try{if(Same(process.MainModule.FileName,Path.Combine(root,"ChatGPT.exe")))return true;}catch{throw new InvalidOperationException("Cannot establish whether the official app is closed");}}
    return false;
  }
  static string ActivePackage() {
    var info=new ProcessStartInfo("powershell.exe","-NoProfile -NonInteractive -Command \"(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).PackageFullName\""){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
    using(var process=Process.Start(info)){string output=process.StandardOutput.ReadToEnd();process.StandardError.ReadToEnd();process.WaitForExit();Assert(process.ExitCode==0,"Cannot verify the active installed package");return output.Trim();}
  }
  static void WaitClosed(string root,string stage,bool restoring) {
    for(int i=0;i<300;i++) { if(!restoring&&File.Exists(Path.Combine(stage,"cancel")))throw new OperationCanceledException();if(!Running(root))return;Thread.Sleep(1000); }
    throw new InvalidOperationException("The original app is still running; no files were changed");
  }
  static void Apply(string planFile,bool restore,bool probe=false) {
    Step="verify-administrator";
    Assert(new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator),"Administrator authorization is required");
    Step="validate-plan";
    var plan=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(planFile));
    Assert(Convert.ToInt32(plan["format"])==1&&Text(plan,"mode")=="original","Invalid patch plan");
    Assert(Text(plan,"sid")==WindowsIdentity.GetCurrent().User.Value,"The authorized Windows account must match the preparing account");
    string root=Path.GetFullPath(Text(plan,"root")),stage=Path.GetFullPath(Text(plan,"stage"));
    string package=Text(plan,"package"),basePath=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"WindowsApps");
    Assert(package.StartsWith("OpenAI.Codex_",StringComparison.Ordinal)&&package.EndsWith("_x64__2p2nqsd0c76g0",StringComparison.Ordinal),"Unsupported application identity");
    Assert(Same(root,Path.Combine(basePath,package,"app")),"Invalid original application boundary");
    if(!restore)Assert(ActivePackage()==package,"The installed app was updated; prepare a new patch");
    string stateRoot=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","OriginalPatch");
    Assert(Same(Path.GetDirectoryName(stage),stateRoot)&&Path.GetFileName(stage).StartsWith("pending-",StringComparison.Ordinal),"Invalid staging boundary");
    Assert(Same(Path.GetFullPath(planFile),Path.Combine(stage,"plan.json")),"Invalid plan location");
    NoLinks(root);NoLinks(stage);
    string[] targets={Path.Combine(root,"resources","app.asar"),Path.Combine(root,"ChatGPT.exe")};
    string[] names={"app.asar","ChatGPT.exe"},keys={"asar","exe"};
    var original=Dict(plan,"originals");var patched=Dict(plan,"patched");
    string backup=Path.Combine(stage,"backup"),receipt=Path.Combine(stage,"receipt.json");
    bool recovering=false;
    if(restore&&File.Exists(receipt)){
      NoLinks(receipt);
      var prior=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(receipt));
      string state=Text(prior,"state");
      recovering=state=="installing"||state=="restoring"||state=="recovery-required";
    }
    byte[][] source=new byte[2][], desired=new byte[2][];
    string[] acl=new string[2];
    for(int i=0;i<2;i++) {
      Step="validate-"+names[i];
      NoLinks(targets[i]);
      string input=Path.Combine(restore?backup:stage,names[i]);NoLinks(input);
      desired[i]=File.ReadAllBytes(input);
      Assert(Hash(desired[i])==Text(restore?original:patched,keys[i]),"Prepared or backup file hash mismatch");
      source[i]=File.ReadAllBytes(targets[i]);
      string current=Hash(source[i]);
      Assert(current==Text(restore?patched:original,keys[i])||(restore&&(current==Text(original,keys[i])||recovering)),"Original application changed; refusing to overwrite it");
      acl[i]=Acl(targets[i]);
    }
    Step="enable-backup-privilege";Enable("SeBackupPrivilege");
    Step="enable-restore-privilege";Enable("SeRestorePrivilege");
    // Test the archive handle before requesting any application shutdown.
    // Opening and disposing a handle performs no write and changes no ACL.
    Step="probe-app.asar-write-handle";
    using(var archive=Open(targets[0])){}
    if(probe) {
      Step="probe-original-files-unchanged";
      for(int i=0;i<2;i++)Assert(Hash(File.ReadAllBytes(targets[i]))==Hash(source[i])&&Acl(targets[i])==acl[i],"The original files changed during the access probe");
      return;
    }
    Step="await-app-close";
    Save(Path.Combine(stage,"worker-result.json"),new{ok=true,phase="ready-for-app-close"});
    WaitClosed(root,stage,restore);
    if(!restore)Assert(ActivePackage()==package,"The installed app was updated while waiting");
    Step="open-original-transaction";
    using(var archive=Open(targets[0]))using(var executable=Open(targets[1])) {
      var handles=new[]{archive,executable};
      for(int i=0;i<2;i++)Assert(Hash(Read(handles[i]))==Hash(source[i]),"Application changed before the transaction");
      if(!restore) {
        Step="write-private-backup";
        Assert(!Directory.Exists(backup),"A backup already exists; use its restore action first");
        Directory.CreateDirectory(backup);
        for(int i=0;i<2;i++){
          string backupFile=Path.Combine(backup,names[i]);
          using(var durable=new FileStream(backupFile,FileMode.CreateNew,FileAccess.Write,FileShare.Read)){durable.Write(source[i],0,source[i].Length);durable.Flush(true);}
          Assert(Hash(File.ReadAllBytes(backupFile))==Text(original,keys[i]),"Backup validation failed");
        }
      }
      Save(receipt,new{format=1,state=restore?"restoring":"installing",startedAt=DateTime.UtcNow.ToString("o")});
      try {
        Step="write-original-files";
        for(int i=0;i<2;i++)Write(handles[i],desired[i]);
        for(int i=0;i<2;i++){Assert(Hash(Read(handles[i]))==Hash(desired[i]),"Written file validation failed");Assert(Acl(targets[i])==acl[i],"File permissions changed unexpectedly");}
        Save(receipt,new{format=1,state=restore?"restored":"installed",completedAt=DateTime.UtcNow.ToString("o"),permissionsUnchanged=true});
      } catch {
        bool recovered=true;
        for(int i=0;i<2;i++)try{Write(handles[i],source[i]);if(Hash(Read(handles[i]))!=Hash(source[i]))recovered=false;}catch{recovered=false;}
        Save(receipt,new{format=1,state=recovered?"rolled-back":"recovery-required",at=DateTime.UtcNow.ToString("o")});
        throw;
      }
    }
    Step="transaction-complete";
  }
  [STAThread] static int Main(string[] args) {
    if(args.Length!=2)return 2;
    if(args[0]=="--self-test") {
      string file=Path.GetFullPath(args[1]),dir=Path.GetDirectoryName(file);
      Assert(Path.GetFileName(file).StartsWith("worker-self-test-",StringComparison.Ordinal),"Invalid self-test filename");
      File.WriteAllBytes(file,new byte[]{1,2,3});
      var before=Acl(file);
      using(var stream=Open(file)){Write(stream,new byte[]{4,5});Assert(Read(stream).SequenceEqual(new byte[]{4,5}),"Write validation failed");Write(stream,new byte[]{1,2,3});}
      Assert(Hash(File.ReadAllBytes(file))==Hash(new byte[]{1,2,3})&&Acl(file)==before,"Self-test recovery failed");
      File.Delete(file);Save(file+".json",new{passed=true,permissionsUnchanged=true});return 0;
    }
    string result=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(args[1])),args[0]=="--probe"?"access-probe.json":"worker-result.json");
    Mutex transaction=null;bool ownsTransaction=false;
    try {
      transaction=new Mutex(false,"Local\\CodexAccountMenuPatch-"+WindowsIdentity.GetCurrent().User.Value);
      ownsTransaction=transaction.WaitOne(0);
      Assert(ownsTransaction,"Another account-menu file transaction is running");
      Assert(args[0]=="--apply"||args[0]=="--apply-guarded"||args[0]=="--restore"||args[0]=="--probe","Invalid operation");
      Apply(args[1],args[0]=="--restore",args[0]=="--probe");
      if(args[0]=="--probe"){Save(result,new{ok=true,phase="archive-write-handle-available",filesUnchanged=true,executableWriteNotProbed=true});return 0;}
      if(args[0]=="--apply-guarded"){
        string stage=Path.GetDirectoryName(Path.GetFullPath(args[1]));
        Save(result,new{ok=true,phase="files-patched",at=DateTime.UtcNow.ToString("o")});
        bool healthy=false;
        for(int i=0;i<90;i++){
          if(File.Exists(Path.Combine(stage,"startup-ok"))){healthy=true;break;}
          if(File.Exists(Path.Combine(stage,"startup-failed")))break;
          Thread.Sleep(1000);
        }
        if(!healthy){Apply(args[1],true);Save(result,new{ok=false,phase="restored-after-startup-failure"});return 1;}
      }
      Save(result,new{ok=true,phase="complete",operation=args[0]});return 0;
    }
    catch(Exception error){var native=error as Win32Exception;Save(result,new{ok=false,phase=Step,error=error.Message,type=error.GetType().Name,windowsError=native==null?(int?)null:native.NativeErrorCode});return 1;}
    finally { if(ownsTransaction)transaction.ReleaseMutex();if(transaction!=null)transaction.Dispose(); }
  }
}
