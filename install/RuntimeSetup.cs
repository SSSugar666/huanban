using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Drawing;
using System.Threading;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
using Microsoft.Win32;
[assembly: AssemblyTitle("Codex Account Menu Runtime Setup")]
[assembly: AssemblyProduct("Codex Account Menu")]
[assembly: AssemblyVersion("0.6.0.0")]
[assembly: AssemblyFileVersion("0.6.0.12")]
[assembly: AssemblyInformationalVersion("0.6.0-preview.12")]

internal sealed class RuntimeSetup : Form {
  const string Version="0.6.0-preview.12";
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool CreateHardLink(string file,string existing,IntPtr reserved);
  static bool selfTesting,installOnly;
  Label status=new Label();Button finish=new Button();bool busy=true;
  [STAThread] static int Main(string[] args) {
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    if(args.Length==2&&(args[0]=="--install-self-test"||args[0]=="--install-self-test-fresh"))return InstallSelfTest(args[1],args[0]=="--install-self-test");
    if(args.Length==2&&args[0]=="--install-only") {
      installOnly=true;
      try{string root=Install();WriteReport(args[1],new{ok=true,installedRoot=root,originalRestarted=false});return 0;}
      catch(Exception error){WriteReport(args[1],new{ok=false,error=error.GetType().Name,code=error.HResult,message=error.Message,originalRestarted=false});return 1;}
    }
    if(args.Length==2&&args[0]=="--feedback-self-test")return FeedbackSelfTest(args[1]);
    if(args.Length==2&&args[0]=="--self-test") {
      try {selfTesting=true;var bytes=Payload();using(var memory=new MemoryStream(bytes))using(var zip=new ZipArchive(memory,ZipArchiveMode.Read)){if(zip.GetEntry("bin/RuntimeWindow.exe")==null||zip.GetEntry("bin/RuntimeWatcher.exe")==null||zip.GetEntry("src/auto-start.cjs")==null||zip.GetEntry("src/runtime-launch.cjs")==null||zip.GetEntry("bin/RuntimeShim.exe")==null||zip.GetEntry("bin/RuntimeAlias.exe")==null||zip.GetEntry("bin/RestartOriginal.exe")==null||zip.GetEntry("CodexAccountMenu.exe")==null||zip.GetEntry("runtime/node.exe")==null)throw new Exception("Missing payload");foreach(var entry in zip.Entries)ValidateRelative(entry.FullName);}using(var form=new RuntimeSetup()){form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-32000,-32000);form.ShowInTaskbar=false;form.Opacity=0;form.Show();Application.DoEvents();using(var bitmap=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(bitmap,new Rectangle(Point.Empty,form.Size));bitmap.Save(Path.ChangeExtension(Path.GetFullPath(args[1]),".png"));}form.busy=false;}File.WriteAllText(args[1],"{\"verified\":true,\"version\":\""+Version+"\",\"originalChanged\":false}");return 0;}catch{return 1;}
    }
    try{using(var form=new RuntimeSetup())Application.Run(form);return 0;}
    catch(Exception error){try{WriteReport(SetupReport(),new{ok=false,installed=false,error=error.GetType().Name,code=error.HResult});}catch{}MessageBox.Show("安装程序未能完成。\r\n错误码："+(error.HResult&0xffff)+"\r\n记录位置："+SetupReport(),"Codex 账号菜单安装",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
  }
  RuntimeSetup() {
    Text="Codex 账号菜单 · 安装或更新";ClientSize=new Size(520,270);Font=new Font("Microsoft YaHei UI",9F);StartPosition=FormStartPosition.CenterScreen;FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;BackColor=Color.White;
    Controls.Add(new Label{Text="启用头像账号菜单",Font=new Font(Font.FontFamily,19F,FontStyle.Bold),Location=new Point(24,22),Size=new Size(470,42)});
    Controls.Add(new Label{Text="安装后照常打开原版，后台自动接入头像菜单。\r\n首次接入可能正常重开一次；不修改原版程序文件。",Location=new Point(26,77),Size=new Size(470,44),ForeColor=Color.DimGray});
    status.Location=new Point(26,137);status.Size=new Size(470,75);status.Text="正在安装或检查已有组件…";Controls.Add(status);
    finish.Text="完成";finish.Location=new Point(394,224);finish.Size=new Size(100,30);finish.Enabled=false;finish.Click+=delegate{Close();};Controls.Add(finish);AcceptButton=finish;
    if(!selfTesting)Shown+=async delegate {
      bool installed=false;
      try {
        Activate();BringToFront();
        string root=await Task.Run(()=>Install());
        installed=true;WriteReport(SetupReport(),new{ok=true,installed=true,version=Version,installedRoot=root,launchPending=true});
        status.Text="已安装接入组件，正在检查兼容性并打开原版…";
        int code=await Task.Run(()=>{
          using(var p=Process.Start(new ProcessStartInfo(Path.Combine(root,"CodexAccountMenu.exe")){UseShellExecute=false,CreateNoWindow=true})){p.WaitForExit();return p.ExitCode;}
        });
        Complete(code==0?"安装完成（"+Version+"）\r\n以后照常从原图标打开 Codex，无需再运行这个安装器。":"组件已安装，但本次客户端接入未完成。\r\n请查看启动提示；无需反复重新安装。");
        WriteReport(SetupReport(),new{ok=code==0,installed=true,version=Version,installedRoot=root,launchPending=false,launchExitCode=code});
      } catch(Exception error){try{WriteReport(SetupReport(),new{ok=false,installed=installed,version=Version,error=error.GetType().Name,code=error.HResult,message=error.Message});}catch{}Complete((installed?"组件已安装，启动接入未完成":"安装未完成")+"（错误码 "+(error.HResult&0xffff)+"）。\r\n记录：%LOCALAPPDATA%\\CodexAccountMenu\\runtime-setup-result.json");}
      finally{busy=false;finish.Enabled=true;}
    };
    FormClosing+=delegate(object s,FormClosingEventArgs e){if(busy){e.Cancel=true;status.Text="正在完成当前安全步骤，请稍候。";}};
  }
  void Complete(string text){status.Text=text;busy=false;finish.Enabled=true;}
  static string SetupReport(){return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","runtime-setup-result.json");}
  static int FeedbackSelfTest(string report){
    try{
      selfTesting=true;
      using(var form=new RuntimeSetup()){
        form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-32000,-32000);form.ShowInTaskbar=false;form.Show();Application.DoEvents();
        form.Complete("安装完成（"+Version+"）\r\n以后照常从原图标打开 Codex，无需再运行这个安装器。");Application.DoEvents();
        if(!form.Visible||form.busy||!form.finish.Enabled||!form.status.Text.StartsWith("安装完成"))throw new Exception("Completion feedback unavailable");
        using(var bitmap=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(bitmap,new Rectangle(Point.Empty,form.Size));bitmap.Save(Path.ChangeExtension(Path.GetFullPath(report),".png"));}
        form.finish.PerformClick();Application.DoEvents();if(form.Visible)throw new Exception("Finish did not close installer");
      }
      WriteReport(report,new{ok=true,completionVisible=true,finishButtonCloses=true,noAutomaticClose=true,originalAppTouched=false});return 0;
    }catch(Exception error){WriteReport(report,new{ok=false,error=error.GetType().Name});return 1;}
  }
  static byte[] Payload() {
    var assembly=Assembly.GetExecutingAssembly();byte[] bytes;
    using(var stream=assembly.GetManifestResourceStream("Payload.zip"))using(var memory=new MemoryStream()){stream.CopyTo(memory);bytes=memory.ToArray();}
    string expected;using(var reader=new StreamReader(assembly.GetManifestResourceStream("Payload.sha256")))expected=reader.ReadToEnd().Trim();
    using(var hash=SHA256.Create())if(!String.Equals(BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-",""),expected,StringComparison.OrdinalIgnoreCase))throw new Exception("安装包完整性校验失败。");return bytes;
  }
  static void ValidateRelative(string relative) {if(relative.Contains("\\")||relative.StartsWith("/")||relative.Split('/').AnyUnsafe())throw new Exception("安装路径无效。");}
  static string Install() {
    using(var mutex=new Mutex(false,"Local\\CodexAccountMenuRuntimeSetup")){
      if(!mutex.WaitOne(0))throw new IOException("安装器已经在运行，请勿重复打开。");
      try{return InstallAt(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","CodexAccountMenuRuntime"),true);}finally{mutex.ReleaseMutex();}
    }
  }
  static string InstallAt(string parent,bool createShortcut) {
    parent=Path.GetFullPath(parent);string root=Path.Combine(parent,Version);
    NoLinks(root);
    byte[] bytes=Payload();Directory.CreateDirectory(parent);
    if(!Directory.Exists(root)) {
      string stage=Path.Combine(parent,"staging-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(stage);
      using(var memory=new MemoryStream(bytes))using(var zip=new ZipArchive(memory,ZipArchiveMode.Read))foreach(var entry in zip.Entries){ValidateRelative(entry.FullName);string target=Path.GetFullPath(Path.Combine(stage,entry.FullName));if(!target.StartsWith(stage+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new Exception("安装边界无效。");if(String.IsNullOrEmpty(entry.Name)){Directory.CreateDirectory(target);continue;}Directory.CreateDirectory(Path.GetDirectoryName(target));if(!ReuseUnchangedRuntime(parent,entry,target))entry.ExtractToFile(target,false);}
      VerifyFiles(stage,bytes);
      MoveWithRetry(()=>{NoLinks(stage);NoLinks(root);Directory.Move(stage,root);},Thread.Sleep);
    }
    // Compare every installed file with the immutable embedded payload before
    // running it, including when this is a repeated invocation.
    VerifyFiles(root,bytes);
    if(createShortcut){
      string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu");
      NoLinks(data);Directory.CreateDirectory(data);string settings=Path.Combine(data,"integration.json");NoLinks(settings);
      WriteLocalSettings(settings);
      using(var key=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexAccountMenu")){
        key.SetValue("DisplayName","Codex 头像账号菜单");key.SetValue("DisplayVersion",Version);key.SetValue("Publisher","Codex Account Menu Community");
        key.SetValue("InstallLocation",parent);key.SetValue("DisplayIcon",Path.Combine(root,"CodexAccountMenu.exe"));
        key.SetValue("UninstallString","\""+Path.Combine(root,"CodexAccountMenu.exe")+"\" --uninstall");
        key.SetValue("NoModify",1,RegistryValueKind.DWord);key.SetValue("NoRepair",1,RegistryValueKind.DWord);
      }
      string watcher=Path.Combine(root,"bin","RuntimeWatcher.exe");
      using(var key=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))key.SetValue("CodexAccountMenu","\""+watcher+"\"");
      if(!installOnly)using(Process.Start(new ProcessStartInfo(watcher){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root})){}
    }
    string desktop=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),shortcut=Path.Combine(desktop,"Codex（头像账号菜单）.lnk");
    if(createShortcut) {
      Type shellType=Type.GetTypeFromProgID("WScript.Shell");dynamic shell=Activator.CreateInstance(shellType);dynamic link=shell.CreateShortcut(shortcut);
      if(File.Exists(shortcut)){string existing=Path.GetFullPath((string)link.TargetPath);if(Path.GetFileName(existing)!="CodexAccountMenu.exe"||!String.Equals(Path.GetDirectoryName(Path.GetDirectoryName(existing)),parent,StringComparison.OrdinalIgnoreCase))return root;}
      link.TargetPath=Path.Combine(root,"CodexAccountMenu.exe");link.WorkingDirectory=root;link.Description="通过本地控制桥打开已安装的原版 Codex";link.Save();
    }
    return root;
  }
  static void WriteLocalSettings(string settings){NoLinks(settings);Directory.CreateDirectory(Path.GetDirectoryName(settings));string temporary=settings+"."+Guid.NewGuid().ToString("N")+".tmp";File.WriteAllText(temporary,"{\"format\":1,\"enabled\":true}",new UTF8Encoding(false));if(File.Exists(settings))File.Replace(temporary,settings,null);else File.Move(temporary,settings);}
  static void VerifyFiles(string root,byte[] bytes){using(var memory=new MemoryStream(bytes))using(var zip=new ZipArchive(memory,ZipArchiveMode.Read))foreach(var entry in zip.Entries){if(String.IsNullOrEmpty(entry.Name))continue;ValidateRelative(entry.FullName);string file=Path.Combine(root,entry.FullName);NoLinks(file);using(var hash=SHA256.Create())using(var source=entry.Open())using(var installed=File.OpenRead(file))if(!Equal(hash.ComputeHash(source),hash.ComputeHash(installed)))throw new InvalidDataException("已安装文件校验失败，请保留目录并排查。");}}
  // An unchanged bundled Node executable can share disk blocks with an older
  // verified installation. It is never modified; every file is verified again
  // after installation. Failure to link falls back to normal extraction.
  static bool ReuseUnchangedRuntime(string parent,ZipArchiveEntry entry,string target){
    if(entry.FullName!="runtime/node.exe")return false;
    foreach(string directory in Directory.GetDirectories(parent,"0.*")){
      string candidate=Path.Combine(directory,"runtime","node.exe");if(!File.Exists(candidate))continue;
      try{NoLinks(candidate);if(new FileInfo(candidate).Length!=entry.Length)continue;using(var hash=SHA256.Create())using(var source=entry.Open())using(var installed=File.OpenRead(candidate))if(!Equal(hash.ComputeHash(source),hash.ComputeHash(installed)))continue;if(CreateHardLink(target,candidate,IntPtr.Zero))return true;}catch(IOException){}catch(UnauthorizedAccessException){}
    }return false;
  }
  // A newly extracted executable may still be held by a background file scan.
  // Retry only access/sharing failures, for a bounded period; never change ACLs.
  static void MoveWithRetry(Action move,Action<int> delay){for(int attempt=0;;attempt++){try{move();return;}catch(Exception error){int code=error.HResult&0xffff;if(attempt>=9||(!(error is IOException)&&!(error is UnauthorizedAccessException))||(code!=5&&code!=32&&code!=33))throw;delay(Math.Min(1000,200*(attempt+1)));}}}
  sealed class TestMoveException:IOException{public TestMoveException(int code){HResult=unchecked((int)0x80070000)|code;}}
  static void WriteReport(string file,object value){file=Path.GetFullPath(file);Directory.CreateDirectory(Path.GetDirectoryName(file));File.WriteAllText(file,new JavaScriptSerializer().Serialize(value),new UTF8Encoding(false));}
  static int InstallSelfTest(string report,bool reuse){
    string parent=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(report)),"runtime-install-check-"+Guid.NewGuid().ToString("N"));
    try{
      // Exercise the same verified-runtime reuse used by an update, without
      // requiring another full Node copy just for the temporary test install.
      string production=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","CodexAccountMenuRuntime");
      bool seeded=false;
      if(reuse&&Directory.Exists(production))foreach(string previous in Directory.GetDirectories(production,"0.*")){
        string candidate=Path.Combine(previous,"runtime","node.exe");if(!File.Exists(candidate))continue;NoLinks(candidate);
        string seed=Path.Combine(parent,"0.0-test-seed","runtime","node.exe");Directory.CreateDirectory(Path.GetDirectoryName(seed));
        if(CreateHardLink(seed,candidate,IntPtr.Zero)){seeded=true;break;}
      }
      int transientCalls=0;MoveWithRetry(()=>{if(++transientCalls<4)throw new TestMoveException(5);},ms=>{});if(transientCalls!=4)throw new Exception("Transient retry failed");
      int boundedCalls=0;bool bounded=false;try{MoveWithRetry(()=>{boundedCalls++;throw new TestMoveException(32);},ms=>{});}catch(IOException){bounded=boundedCalls==10;}if(!bounded)throw new Exception("Retry did not stop");
      int otherCalls=0;bool rejected=false;try{MoveWithRetry(()=>{otherCalls++;throw new TestMoveException(112);},ms=>{});}catch(IOException){rejected=otherCalls==1;}if(!rejected)throw new Exception("Unrelated error retried");
      string root=InstallAt(parent,false);if(InstallAt(parent,false)!=root)throw new Exception("Repeat installation failed");
      string testSettings=Path.Combine(parent,"private-user","integration.json");WriteLocalSettings(testSettings);WriteLocalSettings(testSettings);var local=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(testSettings));if(Convert.ToInt32(local["format"])!=1||!Convert.ToBoolean(local["enabled"]))throw new Exception("Standalone feature setting failed");
      string license=Path.Combine(root,"LICENSE");byte[] original=File.ReadAllBytes(license);bool tamperRejected=false;try{File.WriteAllText(license,"test modification");try{InstallAt(parent,false);}catch(InvalidDataException){tamperRejected=true;}}finally{File.WriteAllBytes(license,original);}if(!tamperRejected)throw new Exception("Modified file accepted");
      WriteReport(report,new{ok=true,freshInstall=true,repeatInstall=true,runtimeReused=seeded,standaloneSetting=true,personalPluginRequired=false,transientAccessRetried=true,retriesBounded=true,unrelatedErrorNotRetried=true,modifiedFileRejected=true,originalRestarted=false});return 0;
    }catch(Exception error){WriteReport(report,new{ok=false,error=error.GetType().Name,code=error.HResult,message=error.Message,originalRestarted=false});return 1;}
    finally{try{string expectedParent=Path.GetDirectoryName(Path.GetFullPath(report));if(Path.GetDirectoryName(parent)==expectedParent&&Path.GetFileName(parent).StartsWith("runtime-install-check-")){NoLinks(parent);if(Directory.Exists(parent))Directory.Delete(parent,true);}}catch{}}
  }
  static bool Equal(byte[] a,byte[] b){if(a.Length!=b.Length)return false;int v=0;for(int i=0;i<a.Length;i++)v|=a[i]^b[i];return v==0;}
  static void NoLinks(string file){for(string p=Path.GetFullPath(file);!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p))if((File.Exists(p)||Directory.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new Exception("安装路径不能是重定向路径。");}
}
internal static class PathParts {public static bool AnyUnsafe(this string[] parts){foreach(string part in parts)if(part==".."||part=="."||part.Contains(":"))return true;return false;}}
