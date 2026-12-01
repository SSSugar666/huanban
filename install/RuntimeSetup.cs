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
[assembly: AssemblyFileVersion("0.6.0.13")]
[assembly: AssemblyInformationalVersion("0.6.0-preview.13")]

internal sealed class RuntimeSetup : Form {
  const string Version="0.6.0-preview.13";
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool CreateHardLink(string file,string existing,IntPtr reserved);
  static bool selfTesting,installOnly;
  Label status=new Label(),heading=new Label(),explanation=new Label();
  Button finish=new Button(),open=new Button(),repair=new Button();
  ProgressBar progress=new ProgressBar();bool busy=true;string installedRoot;
  sealed class InstallationState {
    public string root,version;public bool complete,enabled,startup,background;
  }
  [STAThread] static int Main(string[] args) {
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    if(args.Length==2&&(args[0]=="--install-self-test"||args[0]=="--install-self-test-fresh"))return InstallSelfTest(args[1],args[0]=="--install-self-test");
    if(args.Length==2&&args[0]=="--install-only") {
      installOnly=true;
      try{string root=Install();WriteReport(args[1],new{ok=true,installedRoot=root,version=Version,originalRestarted=false});return 0;}
      catch(Exception error){WriteReport(args[1],new{ok=false,error=error.GetType().Name,code=error.HResult,message=error.Message,originalRestarted=false});return 1;}
    }
    if(args.Length==2&&args[0]=="--feedback-self-test")return FeedbackSelfTest(args[1]);
    if(args.Length==2&&args[0]=="--status-report"){
      try{WriteReport(args[1],ReadInstallation());return 0;}catch{return 1;}
    }
    if(args.Length==2&&args[0]=="--self-test") {
      try {selfTesting=true;var bytes=Payload();using(var memory=new MemoryStream(bytes))using(var zip=new ZipArchive(memory,ZipArchiveMode.Read)){if(zip.GetEntry("bin/RuntimeWindow.exe")==null||zip.GetEntry("bin/RuntimeWatcher.exe")==null||zip.GetEntry("src/auto-start.cjs")==null||zip.GetEntry("src/runtime-launch.cjs")==null||zip.GetEntry("bin/RuntimeShim.exe")==null||zip.GetEntry("bin/RuntimeAlias.exe")==null||zip.GetEntry("bin/RestartOriginal.exe")==null||zip.GetEntry("CodexAccountMenu.exe")==null||zip.GetEntry("runtime/node.exe")==null)throw new Exception("Missing payload");foreach(var entry in zip.Entries)ValidateRelative(entry.FullName);}using(var form=new RuntimeSetup()){form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-32000,-32000);form.ShowInTaskbar=false;form.Opacity=0;form.Show();Application.DoEvents();using(var bitmap=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(bitmap,new Rectangle(Point.Empty,form.Size));bitmap.Save(Path.ChangeExtension(Path.GetFullPath(args[1]),".png"));}form.busy=false;}File.WriteAllText(args[1],"{\"verified\":true,\"version\":\""+Version+"\",\"originalChanged\":false}");return 0;}catch{return 1;}
    }
    try{using(var form=new RuntimeSetup())Application.Run(form);return 0;}
    catch(Exception error){try{WriteReport(SetupReport(),new{ok=false,installed=false,error=error.GetType().Name,code=error.HResult});}catch{}MessageBox.Show("安装程序未能完成。\r\n错误码："+(error.HResult&0xffff)+"\r\n记录位置："+SetupReport(),"Codex 账号菜单安装",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
  }
  RuntimeSetup() {
    Text="换班 · 安装与状态";ClientSize=new Size(540,352);Font=new Font("Microsoft YaHei UI",9F);StartPosition=FormStartPosition.CenterScreen;FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;BackColor=Color.White;
    heading.Text="换班";heading.Font=new Font(Font.FontFamily,21F,FontStyle.Bold);heading.Location=new Point(24,20);heading.Size=new Size(490,44);Controls.Add(heading);
    explanation.Text="ChatGPT 头像账号菜单\r\n安装一次，后台辅助程序随当前用户登录启动。";explanation.Location=new Point(26,76);explanation.Size=new Size(490,48);explanation.ForeColor=Color.DimGray;Controls.Add(explanation);
    status.Location=new Point(26,143);status.Size=new Size(490,108);status.Text="正在检查安装状态…";Controls.Add(status);
    progress.Location=new Point(26,263);progress.Size=new Size(488,5);progress.Style=ProgressBarStyle.Marquee;Controls.Add(progress);
    open.Text="打开 ChatGPT";open.Location=new Point(26,296);open.Size=new Size(142,32);open.Visible=false;open.Click+=async delegate{await OpenInstalled();};Controls.Add(open);
    repair.Text="修复安装";repair.Location=new Point(180,296);repair.Size=new Size(110,32);repair.Visible=false;repair.Click+=async delegate{await InstallVisible();};Controls.Add(repair);
    finish.Text="关闭";finish.Location=new Point(414,296);finish.Size=new Size(100,32);finish.Enabled=false;finish.Click+=delegate{Close();};Controls.Add(finish);AcceptButton=finish;
    if(!selfTesting)Shown+=async delegate {
      Activate();BringToFront();
      var state=await Task.Run(()=>ReadInstallation());
      if(state.complete&&state.version==Version){ShowInstalled(state);return;}
      await InstallVisible();
    };
    FormClosing+=delegate(object s,FormClosingEventArgs e){if(busy){e.Cancel=true;status.Text="正在完成当前安全步骤，请稍候。";}};
  }
  void Complete(string text){status.Text=text;busy=false;finish.Enabled=true;progress.Visible=false;open.Enabled=true;repair.Enabled=true;}
  void BeginWork(string text){busy=true;finish.Enabled=false;open.Enabled=false;repair.Enabled=false;progress.Visible=true;status.Text=text;}
  static string ComponentParent(){return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","CodexAccountMenuRuntime");}
  static InstallationState ReadInstallation(){
    var state=new InstallationState();
    try{
      using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexAccountMenu")){
        if(key==null)return state;state.version=key.GetValue("DisplayVersion") as string;
        if(String.IsNullOrEmpty(state.version)||state.version.IndexOfAny(new[]{'/', '\\', ':'})>=0)return state;
        string parent=ComponentParent();if(!String.Equals(key.GetValue("InstallLocation") as string,parent,StringComparison.OrdinalIgnoreCase))return state;
        state.root=Path.Combine(parent,state.version);NoLinks(state.root);
      }
      foreach(string relative in new[]{"CodexAccountMenu.exe","bin/RuntimeWatcher.exe","runtime/node.exe","src/runtime-launch.cjs","src/runtime-entry.cjs","src/menu.js"})if(!File.Exists(Path.Combine(state.root,relative)))return state;
      state.complete=true;
      string settings=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","integration.json");NoLinks(settings);
      try{var value=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(settings));state.enabled=Convert.ToInt32(value["format"])==1&&Convert.ToBoolean(value["enabled"]);}catch{}
      string watcher=Path.Combine(state.root,"bin","RuntimeWatcher.exe");
      using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))state.startup=key!=null&&String.Equals(key.GetValue("CodexAccountMenu") as string,"\""+watcher+"\"",StringComparison.OrdinalIgnoreCase);
      foreach(var process in Process.GetProcessesByName("RuntimeWatcher"))using(process)try{if(process.SessionId==Process.GetCurrentProcess().SessionId&&String.Equals(process.MainModule.FileName,watcher,StringComparison.OrdinalIgnoreCase))state.background=true;}catch{}
    }catch{state.complete=false;}
    return state;
  }
  void ShowInstalled(InstallationState state){
    installedRoot=state.root;heading.Text="换班已安装";
    explanation.Text="这是头像菜单的后台辅助程序。\r\n关闭这个窗口，后台仍可继续工作。";
    open.Visible=true;repair.Visible=true;
    Complete("版本："+state.version+"\r\n功能："+(state.enabled?"已启用":"未启用，可点“修复安装”")+"    后台："+(state.background?"正在运行":"未检测到运行，可点“修复安装”")+"\r\n登录启动："+(state.startup?"已登记":"未登记")+"\r\n账号菜单是否已接入，请在 ChatGPT 头像中查看。");
  }
  async Task InstallVisible(){
    BeginWork("正在安装或检查组件，请稍候…");bool installed=false;
    try{
      installedRoot=await Task.Run(()=>Install());installed=true;
      var state=await Task.Run(()=>ReadInstallation());ShowInstalled(state);
      heading.Text="安装完成";status.Text="已安装 "+Version+"\r\n后台："+(state.background?"正在运行":"正在启动，稍后可再次打开查看")+"    登录启动："+(state.startup?"已登记":"未登记")+"\r\n点击“打开 ChatGPT”检查头像菜单。\r\n以后照常使用 ChatGPT；此文件用于安装、更新和查看状态。";
    }catch(Exception error){try{WriteReport(SetupReport(),new{ok=false,installed=installed,version=Version,error=error.GetType().Name,code=error.HResult});}catch{}Complete((installed?"组件已安装，但状态检查未完成":"安装未完成")+"（错误码 "+(error.HResult&0xffff)+"）。\r\n可以关闭窗口，保留本地安装记录供排查。");}
  }
  async Task OpenInstalled(){
    if(String.IsNullOrEmpty(installedRoot))return;
    BeginWork("组件已安装，正在检查并打开 ChatGPT…\r\n已有任务或原版拒绝正常退出时，将停止接入。");
    try{
      int? code=await Task.Run<int?>(()=>{using(var p=Process.Start(new ProcessStartInfo(Path.Combine(installedRoot,"CodexAccountMenu.exe")){UseShellExecute=false,CreateNoWindow=true})){return p.WaitForExit(120000)?(int?)p.ExitCode:null;}});
      Complete(!code.HasValue?"组件已安装；打开请求仍在后台处理。\r\n请查看 ChatGPT 或启动提示，不用反复点击。":code.Value==0?"ChatGPT 打开流程已完成。\r\n请点击左下角头像查看账号；安装状态和菜单接入是两项检查。":code.Value==75?"组件已安装；另一个打开请求正在处理。\r\n请稍候，不用重新安装。":"组件已安装，但这次打开未完成。\r\n请查看启动提示，无需反复安装。");
    }catch{Complete("组件已安装，但打开请求未能发出。\r\n可以关闭窗口后重试，或查看本地启动记录。");}
  }
  static string SetupReport(){return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","runtime-setup-result.json");}
  static int FeedbackSelfTest(string report){
    try{
      selfTesting=true;
      using(var form=new RuntimeSetup()){
        form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-32000,-32000);form.ShowInTaskbar=false;form.Show();Application.DoEvents();
        if(!form.busy||form.finish.Enabled||!form.progress.Visible)throw new Exception("Initial progress feedback unavailable");
        form.Complete("安装完成（"+Version+"）\r\n以后照常打开 ChatGPT，无需重复安装。");Application.DoEvents();
        if(!form.Visible||form.busy||!form.finish.Enabled||!form.status.Text.StartsWith("安装完成"))throw new Exception("Completion feedback unavailable");
        using(var bitmap=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(bitmap,new Rectangle(Point.Empty,form.Size));bitmap.Save(Path.ChangeExtension(Path.GetFullPath(report),".png"));}
        form.ShowInstalled(new InstallationState{root=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(report)),"synthetic-install"),version=Version,complete=true,enabled=true,startup=true,background=true});Application.DoEvents();
        if(form.busy||!form.finish.Enabled||!form.open.Visible||!form.repair.Visible||form.progress.Visible||form.heading.Text!="换班已安装"||!form.status.Text.Contains("正在运行")||!form.status.Text.Contains(Version))throw new Exception("Already installed feedback unavailable");
        using(var bitmap=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(bitmap,new Rectangle(Point.Empty,form.Size));bitmap.Save(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(report)),Path.GetFileNameWithoutExtension(report)+"-installed.png"));}
        form.ShowInstalled(new InstallationState{root=form.installedRoot,version=Version,complete=true,enabled=false,startup=false,background=false});Application.DoEvents();
        if(!form.status.Text.Contains("未启用")||!form.status.Text.Contains("未检测到运行")||!form.status.Text.Contains("未登记"))throw new Exception("Stopped or disabled state misreported");
        form.finish.PerformClick();Application.DoEvents();if(form.Visible)throw new Exception("Finish did not close installer");
      }
      WriteReport(report,new{ok=true,initialProgressVisible=true,completionVisible=true,alreadyInstalledVisible=true,openAndRepairAvailable=true,stoppedOrDisabledNotMisreported=true,finishButtonCloses=true,noAutomaticClose=true,originalAppTouched=false});return 0;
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
      try{
        string root=InstallAt(ComponentParent(),true);
        // Every successful production installation, including install-only,
        // updates the same versioned receipt. A stale GUI run is not the source
        // of truth for the status page.
        WriteReport(SetupReport(),new{ok=true,installed=true,version=Version,installedRoot=root,mode=installOnly?"install-only":"interactive",installedAtUtc=DateTime.UtcNow.ToString("o"),launchRequested=false,originalRestarted=false});
        return root;
      }finally{mutex.ReleaseMutex();}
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
        key.SetValue("DisplayName","换班（ChatGPT 账号菜单）");key.SetValue("DisplayVersion",Version);key.SetValue("Publisher","Codex Account Menu Community");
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
