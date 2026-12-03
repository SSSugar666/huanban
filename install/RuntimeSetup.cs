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
using System.Drawing.Drawing2D;
using System.Threading;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
using Microsoft.Win32;
[assembly: AssemblyTitle("换班 · 安装与状态")]
[assembly: AssemblyProduct("换班")]
[assembly: AssemblyVersion("0.6.0.0")]
[assembly: AssemblyFileVersion("0.6.0.23")]
[assembly: AssemblyInformationalVersion("0.6.0-preview.23")]

internal sealed class RuntimeSetup : Form {
  const string Version="0.6.0-preview.23";
#if CONTROL
  static readonly bool ControlBuild=true;
#else
  static readonly bool ControlBuild=false;
#endif
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool CreateHardLink(string file,string existing,IntPtr reserved);
  static bool selfTesting,installOnly;
  Label status=new Label(),heading=new Label(),explanation=new Label(),stateTitle=new Label(),badge=new Label(),backgroundValue=new Label(),startupValue=new Label(),versionValue=new Label();
  readonly System.Collections.Generic.List<Control> detailControls=new System.Collections.Generic.List<Control>();
  Button finish=new QuietButton(),open=new QuietButton(),repair=new QuietButton(),toggle=new QuietButton(),dismiss=new QuietButton();
  ProgressBar progress=new ProgressBar();bool busy=true,featureEnabled;string installedRoot;
  sealed class InstallationState {
    public string root,version;public bool complete,enabled,startup,background;
  }
  sealed class ConnectionResult {public bool ok;public string code,mode;}
  Func<InstallationState> readConnectionState=ReadInstallation;
  Func<string,ConnectionResult> connectOriginal=EnsureConnection;
  Func<string,bool> ensureBackground=root=>SetFeatureEnabled(root,true);
  const int ConnectMessage=0x8000+74;
  [STAThread] static int Main(string[] args) {
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    if(ControlBuild&&args.Length==2&&args[0]=="--open-existing-report"){
      var watch=Stopwatch.StartNew();int code=RestoreExisting(AppDomain.CurrentDomain.BaseDirectory);
      WriteReport(args[1],new{code=code,elapsedMs=watch.ElapsedMilliseconds,existingOnly=true,originalRestarted=false});return code==0||code==4?0:1;
    }
    if(ControlBuild&&args.Length==0){
      using(var mutex=new Mutex(false,"Local\\HuanbanStatus-"+Version)){
        if(!mutex.WaitOne(0)){RestoreStatusWindow();return 0;}
        try{using(var form=new RuntimeSetup())Application.Run(form);return 0;}finally{mutex.ReleaseMutex();}
      }
    }
    if(args.Length==2&&args[0]=="--connection-self-test")return ConnectionSelfTest(args[1]);
    if(ControlBuild&&!(args.Length==2&&(args[0]=="--feedback-self-test"||args[0]=="--status-report")))return 2;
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
      try {selfTesting=true;var bytes=Payload();using(var memory=new MemoryStream(bytes))using(var zip=new ZipArchive(memory,ZipArchiveMode.Read)){if(zip.GetEntry("RuntimeControl.exe")==null||zip.GetEntry("bin/RuntimeWindow.exe")==null||zip.GetEntry("bin/RuntimeWatcher.exe")==null||zip.GetEntry("src/auto-start.cjs")==null||zip.GetEntry("src/runtime-launch.cjs")==null||zip.GetEntry("bin/RuntimeShim.exe")==null||zip.GetEntry("bin/RuntimeAlias.exe")==null||zip.GetEntry("bin/RestartOriginal.exe")==null||zip.GetEntry("CodexAccountMenu.exe")==null||zip.GetEntry("runtime/node.exe")==null)throw new Exception("Missing payload");foreach(var entry in zip.Entries)ValidateRelative(entry.FullName);}using(var form=new RuntimeSetup()){form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-32000,-32000);form.ShowInTaskbar=false;form.Opacity=0;form.Show();Application.DoEvents();using(var bitmap=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(bitmap,new Rectangle(Point.Empty,form.Size));bitmap.Save(Path.ChangeExtension(Path.GetFullPath(args[1]),".png"));}form.busy=false;}File.WriteAllText(args[1],"{\"verified\":true,\"version\":\""+Version+"\",\"originalChanged\":false}");return 0;}catch{return 1;}
    }
    try{using(var form=new RuntimeSetup())Application.Run(form);return 0;}
    catch(Exception error){try{WriteReport(SetupReport(),new{ok=false,installed=false,error=error.GetType().Name,code=error.HResult});}catch{}MessageBox.Show("安装程序未能完成。\r\n错误码："+(error.HResult&0xffff)+"\r\n记录位置："+SetupReport(),"换班 · 安装",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
  }
  RuntimeSetup() {
    Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    Text="换班 · 安装与状态";AutoScaleMode=AutoScaleMode.Dpi;AutoScaleDimensions=new SizeF(96,96);ClientSize=new Size(620,550);Font=new Font("Microsoft YaHei UI",10F);StartPosition=FormStartPosition.CenterScreen;FormBorderStyle=FormBorderStyle.None;MaximizeBox=false;BackColor=Color.FromArgb(247,249,253);ForeColor=Color.FromArgb(23,32,53);DoubleBuffered=true;
    var mark=new PictureBox{Location=new Point(36,39),Size=new Size(66,66),SizeMode=PictureBoxSizeMode.Zoom,BackColor=Color.Transparent};
    using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Brand.png"))if(stream!=null)using(var image=Image.FromStream(stream))mark.Image=new Bitmap(image);
    Controls.Add(mark);
    heading.Text="换班";heading.Font=new Font(Font.FontFamily,27F,FontStyle.Bold);heading.Location=new Point(118,32);heading.Size=new Size(340,50);Controls.Add(heading);
    Controls.Add(new Label{Text="Codex 账号切换",Location=new Point(121,88),Size=new Size(390,24),ForeColor=Color.FromArgb(84,99,122)});
    dismiss.Text="×";dismiss.AccessibleName="关闭窗口";dismiss.Font=new Font("Segoe UI",15F);dismiss.Location=new Point(570,12);dismiss.Size=new Size(34,32);((QuietButton)dismiss).Bare=true;dismiss.Click+=delegate{Close();};Controls.Add(dismiss);
    var card=new SoftPanel{Location=new Point(36,142),Size=new Size(548,240)};Controls.Add(card);
    stateTitle.Text="正在准备";stateTitle.Font=new Font(Font.FontFamily,19F,FontStyle.Bold);stateTitle.Location=new Point(25,22);stateTitle.Size=new Size(345,36);stateTitle.BackColor=Color.Transparent;card.Controls.Add(stateTitle);
    badge.Location=new Point(410,27);badge.Size=new Size(112,27);badge.TextAlign=ContentAlignment.MiddleCenter;badge.Font=new Font(Font.FontFamily,9F,FontStyle.Bold);card.Controls.Add(badge);
    status.Location=new Point(27,72);status.Size=new Size(494,80);status.BackColor=Color.Transparent;status.ForeColor=Color.FromArgb(71,85,105);status.Text="正在检查安装状态…";card.Controls.Add(status);
    string[] captions={"后台助手","登录启动","安装版本"};Label[] values={backgroundValue,startupValue,versionValue};
    for(int i=0;i<3;i++){
      int x=27+i*166;
      var caption=new Label{Text=captions[i],Location=new Point(x,165),Size=new Size(158,21),BackColor=Color.Transparent,ForeColor=Color.FromArgb(100,116,139),Font=new Font(Font.FontFamily,8.5F)};
      var value=values[i];value.Location=new Point(x,190);value.Size=new Size(163,28);value.BackColor=Color.Transparent;value.Font=new Font(Font.FontFamily,i==2?9.5F:12F,FontStyle.Bold);
      card.Controls.Add(caption);card.Controls.Add(value);detailControls.Add(caption);detailControls.Add(value);
    }
    Details(false);
    progress.Location=new Point(36,394);progress.Size=new Size(548,3);progress.Style=ProgressBarStyle.Marquee;Controls.Add(progress);
    open.Text="打开 ChatGPT  →";open.Font=new Font(Font.FontFamily,11F,FontStyle.Bold);open.Location=new Point(36,410);open.Size=new Size(548,48);((QuietButton)open).Primary=true;open.Visible=false;open.Click+=async delegate{await OpenInstalled();};Controls.Add(open);
    toggle.Location=new Point(36,473);toggle.Size=new Size(160,32);toggle.Visible=false;((QuietButton)toggle).Bare=true;((QuietButton)toggle).Warning=true;toggle.Click+=async delegate{await ToggleFeature();};Controls.Add(toggle);
    repair.Text=ControlBuild?"刷新状态":"修复安装";repair.Location=new Point(254,473);repair.Size=new Size(112,32);repair.Visible=false;((QuietButton)repair).Bare=true;repair.Font=new Font(Font.FontFamily,9F);repair.Click+=async delegate{if(ControlBuild)await RefreshStatus();else await InstallVisible();};Controls.Add(repair);
    finish.Text="关闭窗口";finish.Location=new Point(472,473);finish.Size=new Size(112,32);((QuietButton)finish).Bare=true;finish.Enabled=false;finish.Click+=delegate{Close();};Controls.Add(finish);AcceptButton=finish;
    explanation.Text="安装一次，照常打开 Codex。";explanation.Location=new Point(36,520);explanation.Size=new Size(548,20);explanation.ForeColor=Color.FromArgb(100,116,139);explanation.Font=new Font(Font.FontFamily,8.5F);Controls.Add(explanation);
    if(!selfTesting)Shown+=async delegate {
      Activate();BringToFront();
      var state=await Task.Run(()=>ReadInstallation());
      if(state.complete&&(ControlBuild||state.version==Version)){await ConnectOnOpen(state);return;}
      if(ControlBuild){ShowMissingInstallation();return;}
      await InstallVisible();
    };
    FormClosing+=delegate(object s,FormClosingEventArgs e){if(busy){e.Cancel=true;status.Text="正在完成当前安全步骤，请稍候。";}};
  }
  [DllImport("user32.dll")]static extern bool ShowWindowAsync(IntPtr window,int command);
  [DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")]static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")]static extern bool PostMessage(IntPtr window,int message,IntPtr word,IntPtr data);
  static void RestoreStatusWindow(){
    string own=Application.ExecutablePath;
    for(int attempt=0;attempt<10;attempt++){
      foreach(var p in Process.GetProcessesByName("RuntimeControl"))using(p)try{
        if(p.Id==Process.GetCurrentProcess().Id||p.SessionId!=Process.GetCurrentProcess().SessionId||!String.Equals(p.MainModule.FileName,own,StringComparison.OrdinalIgnoreCase))continue;
        var window=p.MainWindowHandle;if(window!=IntPtr.Zero){ShowWindowAsync(window,IsIconic(window)?9:5);SetForegroundWindow(window);PostMessage(window,ConnectMessage,IntPtr.Zero,IntPtr.Zero);return;}
      }catch{}
      Thread.Sleep(100);
    }
  }
  void ShowMissingInstallation(){
    stateTitle.Text="需要修复安装";explanation.Text="请重新运行下载的换班安装包。";featureEnabled=false;
    Complete("未找到完整安装组件。\r\n此状态页不会自动安装或重开原版。\r\n运行换班安装.exe 后选择修复安装。");
    repair.Visible=true;repair.Enabled=true;
  }
  async Task RefreshStatus(){BeginWork("正在刷新状态…");var state=await Task.Run(()=>ReadInstallation());if(state.complete)ShowInstalled(state);else ShowMissingInstallation();}
  [DllImport("dwmapi.dll")]static extern int DwmSetWindowAttribute(IntPtr window,int attribute,ref int value,int size);
  protected override void OnHandleCreated(EventArgs e){base.OnHandleCreated(e);try{int rounded=2;DwmSetWindowAttribute(Handle,33,ref rounded,4);}catch{}}
  protected override CreateParams CreateParams{get{var value=base.CreateParams;value.ClassStyle|=0x20000;return value;}}
  protected override void WndProc(ref Message message){
    base.WndProc(ref message);
    if(message.Msg==ConnectMessage&&!busy&&featureEnabled)BeginInvoke(new Action(async()=>{await OpenInstalled();}));
    if(message.Msg==0x84&&message.Result==(IntPtr)1){long packed=message.LParam.ToInt64();var point=PointToClient(new Point((short)(packed&0xffff),(short)((packed>>16)&0xffff)));if(point.Y<120&&!dismiss.Bounds.Contains(point))message.Result=(IntPtr)2;}
  }
  static GraphicsPath Rounded(RectangleF box,float radius){
    var path=new GraphicsPath();float d=radius*2;
    path.AddArc(box.Left,box.Top,d,d,180,90);path.AddArc(box.Right-d,box.Top,d,d,270,90);path.AddArc(box.Right-d,box.Bottom-d,d,d,0,90);path.AddArc(box.Left,box.Bottom-d,d,d,90,90);path.CloseFigure();return path;
  }
  protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;using(var path=Rounded(new RectangleF(.5F,.5F,ClientSize.Width-1,ClientSize.Height-1),14))using(var pen=new Pen(Color.FromArgb(222,224,217)))e.Graphics.DrawPath(pen,path);}
  sealed class SoftPanel:Panel{
    public SoftPanel(){DoubleBuffered=true;BackColor=Color.White;}
    protected override void OnPaintBackground(PaintEventArgs e){e.Graphics.Clear(Parent.BackColor);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;using(var path=Rounded(new RectangleF(.5F,.5F,Width-1,Height-1),14))using(var brush=new SolidBrush(BackColor))using(var pen=new Pen(Color.FromArgb(226,232,242))){e.Graphics.FillPath(brush,path);e.Graphics.DrawPath(pen,path);}}
  }
  sealed class QuietButton:Button{
    public bool Primary,Bare,Warning;bool hover;
    public QuietButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;UseVisualStyleBackColor=false;Cursor=Cursors.Hand;}
    protected override void OnMouseEnter(EventArgs e){hover=true;Invalidate();base.OnMouseEnter(e);}
    protected override void OnMouseLeave(EventArgs e){hover=false;Invalidate();base.OnMouseLeave(e);}
    protected override void OnPaint(PaintEventArgs e){
      e.Graphics.Clear(Parent==null?Color.White:Parent.BackColor);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
      Color fill=Primary?(Enabled?(hover?Color.FromArgb(67,56,202):Color.FromArgb(79,70,229)):Color.FromArgb(222,225,219)):(hover&&Enabled?Color.FromArgb(236,239,231):Color.FromArgb(253,253,251));
      using(var path=Rounded(new RectangleF(.5F,.5F,Width-1,Height-1),9)){
        if(!Bare||hover){using(var brush=new SolidBrush(fill))e.Graphics.FillPath(brush,path);if(!Primary&&!Bare)using(var pen=new Pen(Color.FromArgb(216,220,211)))e.Graphics.DrawPath(pen,path);}
        if(Focused&&ShowFocusCues)using(var pen=new Pen(Color.FromArgb(103,125,95),2))e.Graphics.DrawPath(pen,path);
      }
      TextRenderer.DrawText(e.Graphics,Text,Font,ClientRectangle,!Enabled?Color.FromArgb(137,143,132):Primary?Color.White:Warning?Color.FromArgb(161,98,7):Color.FromArgb(71,85,105),TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
    }
  }
  void Details(bool visible){foreach(var control in detailControls)control.Visible=visible;status.Height=visible?80:140;}
  void Badge(bool enabled){badge.Text=enabled?"已启用":"已停用";badge.BackColor=enabled?Color.FromArgb(220,252,231):Color.FromArgb(241,245,249);badge.ForeColor=enabled?Color.FromArgb(21,128,61):Color.FromArgb(100,116,139);}
  void Complete(string text){Badge(featureEnabled);Details(!String.IsNullOrEmpty(installedRoot));if(stateTitle.Text=="正在处理"||stateTitle.Text=="正在准备")stateTitle.Text=text.StartsWith("安装完成")?"安装完成":"操作结果";status.Text=text;busy=false;finish.Enabled=true;dismiss.Enabled=true;progress.Visible=false;open.Enabled=featureEnabled;repair.Enabled=true;toggle.Enabled=true;}
  void BeginWork(string text){busy=true;finish.Enabled=false;dismiss.Enabled=false;open.Enabled=false;repair.Enabled=false;toggle.Enabled=false;progress.Visible=true;Details(false);badge.Text="处理中";badge.BackColor=Color.FromArgb(238,242,255);badge.ForeColor=Color.FromArgb(79,70,229);stateTitle.Text="正在处理";status.Text=text;}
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
    installedRoot=state.root;featureEnabled=state.enabled;stateTitle.Text=state.enabled?"已安装":"已停用";
    explanation.Text=state.enabled?"关闭此页不会退出后台；停用后仍保留账号数据。":"账号数据已保留。启用后恢复后台助手和登录启动。";
    open.Visible=true;repair.Visible=true;toggle.Visible=true;toggle.Text=state.enabled?"停用并退出":"启用换班";
    backgroundValue.Text=state.background?"运行中":"未运行";backgroundValue.ForeColor=state.background?Color.FromArgb(21,128,61):Color.FromArgb(180,83,9);
    startupValue.Text=state.startup?"已登记":"未登记";versionValue.Text=state.version;
    open.Visible=state.enabled;
    ((QuietButton)toggle).Primary=!state.enabled;((QuietButton)toggle).Bare=state.enabled;((QuietButton)toggle).Warning=state.enabled;
    toggle.Location=state.enabled?new Point(36,473):new Point(36,410);toggle.Size=state.enabled?new Size(160,32):new Size(548,48);
    Complete(state.enabled?"账号切换已启用。\r\n在原版头像菜单中添加和选择账号。":"账号切换已停用，原版仍可照常使用。\r\n点击下方按钮恢复功能，无需重新安装。");

  }
  async Task ToggleFeature(){
    bool enable=!featureEnabled;
    BeginWork(enable?"正在启用换班…":"正在停用账号操作并退出后台助手…\r\n保留 ChatGPT 窗口和账号数据。");
    try{
      bool stopped=await Task.Run(()=>SetFeatureEnabled(installedRoot,enable));
      var state=await Task.Run(()=>ReadInstallation());ShowInstalled(state);
      if(enable){await OpenInstalled();return;}
      if(!enable&&stopped){Close();return;}
      if(!enable)status.Text="账号操作已停用，登录启动已取消。\r\n后台助手仍在结束当前检查，尚未确认退出。\r\n账号数据和 ChatGPT 窗口保留；可以稍后再查看。";
    }catch{Complete("未能完成这次开关操作，状态可能已部分改变。\r\n请关闭后重新打开查看实际状态；账号数据未删除。");}
  }
  static bool SetFeatureEnabled(string root,bool enabled){
    root=Path.GetFullPath(root);string parent=ComponentParent();
    if(!String.Equals(Path.GetDirectoryName(root),parent,StringComparison.OrdinalIgnoreCase)||!Path.GetFileName(root).StartsWith("0.",StringComparison.Ordinal))throw new IOException("Invalid component root");
    NoLinks(root);string watcher=Path.Combine(root,"bin","RuntimeWatcher.exe");
    string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu");NoLinks(data);
    using(var mutex=new Mutex(false,"Local\\CodexAccountMenuRuntimeSetup")){
      if(!mutex.WaitOne(0))throw new IOException("Installation is busy");
      try{
        var current=ReadInstallation();
        if(!current.complete||!String.Equals(current.root,root,StringComparison.OrdinalIgnoreCase))throw new IOException("Installed version changed");
        using(var run=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")){
          string command=run.GetValue("CodexAccountMenu") as string;
          string next=StartupCommand(command,parent,watcher,enabled);
          WriteLocalSettings(Path.Combine(data,"integration.json"),enabled);
          if(next==null)run.DeleteValue("CodexAccountMenu",false);else run.SetValue("CodexAccountMenu",next);
        }
        if(enabled){
          bool running=false;
          foreach(var p in Process.GetProcessesByName("RuntimeWatcher"))using(p)try{if(p.SessionId==Process.GetCurrentProcess().SessionId&&String.Equals(p.MainModule.FileName,watcher,StringComparison.OrdinalIgnoreCase))running=true;}catch{}
          if(!running)using(Process.Start(new ProcessStartInfo(watcher){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root})){}
          return true;
        }
        // Removing its owned Run entry is the watcher's cooperative exit signal.
        // Never kill the native app, model engine or an in-flight account check.
        DateTime until=DateTime.UtcNow.AddSeconds(6);bool pending;
        do{
          pending=false;
          foreach(var p in Process.GetProcessesByName("RuntimeWatcher"))using(p)try{
            string exe=p.MainModule.FileName;
            if(p.SessionId==Process.GetCurrentProcess().SessionId&&exe.StartsWith(parent+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)&&String.Equals(Path.GetFileName(exe),"RuntimeWatcher.exe",StringComparison.OrdinalIgnoreCase))pending=true;
          }catch{}
          if(!pending)return true;Thread.Sleep(100);
        }while(DateTime.UtcNow<until);
        return false;
      }finally{mutex.ReleaseMutex();}
    }
  }
  static string StartupCommand(string existing,string parent,string watcher,bool enabled){
    string expected="\""+watcher+"\"";
    if(existing!=null&&(!existing.StartsWith("\""+parent+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||!existing.EndsWith("\\bin\\RuntimeWatcher.exe\"",StringComparison.OrdinalIgnoreCase)))throw new IOException("Startup entry does not belong to this tool");
    return enabled?expected:null;
  }
  async Task InstallVisible(){
    BeginWork("正在安装或检查组件，请稍候…");bool installed=false;
    try{
      installedRoot=await Task.Run(()=>Install());installed=true;
      var state=await Task.Run(()=>ReadInstallation());ShowInstalled(state);
      stateTitle.Text="安装完成";status.Text="已安装 "+Version+"\r\n后台："+(state.background?"正在运行":"正在启动，稍后可再次打开查看")+"    登录启动："+(state.startup?"已登记":"未登记")+"\r\n点击“打开 ChatGPT”检查头像菜单。\r\n以后照常使用 ChatGPT；此文件用于安装、更新和查看状态。";
      await OpenInstalled();
    }catch(Exception error){try{WriteReport(SetupReport(),new{ok=false,installed=installed,version=Version,error=error.GetType().Name,code=error.HResult});}catch{}Complete((installed?"组件已安装，但状态检查未完成":"安装未完成")+"（错误码 "+(error.HResult&0xffff)+"）。\r\n可以关闭窗口，保留本地安装记录供排查。");}
  }
  async Task OpenInstalled(){
    if(busy||String.IsNullOrEmpty(installedRoot))return;
    BeginWork("正在检查并接入账号菜单…\r\nChatGPT 已打开也会自动处理；必要时正常重开一次。");
    try{
      var current=await Task.Run(()=>readConnectionState());
      if(!current.complete){ShowMissingInstallation();return;}
      installedRoot=current.root;
      if(!current.enabled){ShowInstalled(current);return;}
      if(!current.background||!current.startup)await Task.Run(()=>ensureBackground(installedRoot));
      var result=await Task.Run(()=>connectOriginal(installedRoot));
      stateTitle.Text=result.ok?"已接入":"尚未接入";
      Complete(result.ok?"账号菜单已连接。\r\n点击原版左下角头像，即可添加和切换账号。":result.code=="NORMAL_RESTART_DECLINED"?"原版未接受正常重开，本次接入未完成。\r\n当前窗口已保留，可以再次点击“打开 ChatGPT”。":result.code=="CONNECTION_PENDING"?"接入仍在后台处理中。\r\n请稍候再查看，不用重新安装。":"接入未完成，未标记为成功。\r\n错误码："+result.code+"\r\n可以再次点击“打开 ChatGPT”自动重试。");
      badge.Text=result.ok?"已连接":"待重试";
      badge.ForeColor=result.ok?Color.FromArgb(21,128,61):Color.FromArgb(180,83,9);
    }catch{stateTitle.Text="尚未接入";Complete("接入请求未能完成，当前窗口已保留。\r\n可以再次点击“打开 ChatGPT”，无需重新安装。");badge.Text="待重试";badge.ForeColor=Color.FromArgb(180,83,9);}
  }
  async Task ConnectOnOpen(InstallationState state){ShowInstalled(state);if(state.enabled)await OpenInstalled();}
  static ConnectionResult EnsureConnection(string root){
    var clock=Stopwatch.StartNew();
    while(clock.ElapsedMilliseconds<120000){
      var info=new ProcessStartInfo(Path.Combine(root,"CodexAccountMenu.exe"),"--ensure"){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root,RedirectStandardOutput=true,RedirectStandardError=true};
      using(var child=Process.Start(info)){
        var output=child.StandardOutput.ReadToEndAsync();var errors=child.StandardError.ReadToEndAsync();
        if(!child.WaitForExit((int)Math.Max(1,120000-clock.ElapsedMilliseconds)))return new ConnectionResult{code="CONNECTION_PENDING"};
        Task.WaitAll(output,errors);
        if(child.ExitCode==75){Thread.Sleep(250);continue;}
        try{
          var value=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(output.Result);
          object raw;string mode=value.TryGetValue("mode",out raw)?raw as string:null;
          bool connected=child.ExitCode==0&&value.TryGetValue("ok",out raw)&&Convert.ToBoolean(raw)&&(mode=="original-runtime-loaded"||mode=="existing-managed-original-opened");
          string code=value.TryGetValue("code",out raw)?raw as string:null;
          if(String.IsNullOrEmpty(code)||code.Length>80||System.Text.RegularExpressions.Regex.IsMatch(code,"[^A-Z0-9_]"))code="CONNECTION_UNCONFIRMED";
          return new ConnectionResult{ok=connected,mode=mode,code=connected?null:code};
        }catch{return new ConnectionResult{code="CONNECTION_UNCONFIRMED"};}
      }
    }
    return new ConnectionResult{code="CONNECTION_PENDING"};
  }
  [DllImport("user32.dll")]static extern bool AllowSetForegroundWindow(int process);
  static int RestoreExisting(string root){
    try{
      string sessions=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","RuntimeSessions"),activeFile=Path.Combine(sessions,"active.json");
      if(!File.Exists(activeFile))return 2;NoLinks(activeFile);
      var active=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(activeFile));
      string plan=Path.GetFullPath((string)active["plan"]);
      if(!String.Equals(Path.GetDirectoryName(Path.GetDirectoryName(plan)),sessions,StringComparison.OrdinalIgnoreCase)||Path.GetFileName(plan)!="runtime-plan.json"||!Path.GetFileName(Path.GetDirectoryName(plan)).StartsWith("session-",StringComparison.Ordinal))return 2;
      NoLinks(plan);string helper=Path.Combine(root,"bin","RuntimeWindow.exe");NoLinks(helper);
      using(var p=Process.Start(new ProcessStartInfo(helper,"\""+plan+"\""){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root})){
        AllowSetForegroundWindow(p.Id);
        return p.WaitForExit(2500)?p.ExitCode:-1;
      }
    }catch{return 2;}
  }
  static string SetupReport(){return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","runtime-setup-result.json");}
  static void Pump(Task task){
    var clock=Stopwatch.StartNew();
    while(!task.IsCompleted&&clock.ElapsedMilliseconds<15000){Application.DoEvents();Thread.Sleep(5);}
    if(!task.IsCompleted)throw new TimeoutException();task.GetAwaiter().GetResult();
  }
  static int ConnectionSelfTest(string report){
    try{
      selfTesting=true;
      using(var form=new RuntimeSetup()){
        form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-32000,-32000);form.ShowInTaskbar=false;form.Show();Application.DoEvents();
        var state=new InstallationState{root=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(report)),"synthetic-install"),version=Version,complete=true,enabled=true,startup=true,background=true};
        int connections=0;bool fail=false;
        form.readConnectionState=()=>state;
        form.ensureBackground=root=>{throw new Exception("Unexpected background change");};
        form.connectOriginal=root=>{Interlocked.Increment(ref connections);return fail?new ConnectionResult{code="NORMAL_RESTART_DECLINED"}:new ConnectionResult{ok=true,mode="existing-managed-original-opened"};};
        Pump(form.ConnectOnOpen(state));
        if(connections!=1||form.stateTitle.Text!="已接入"||form.badge.Text!="已连接")throw new Exception("Opening did not connect");
        fail=true;Pump(form.OpenInstalled());
        if(connections!=2||form.stateTitle.Text!="尚未接入"||form.badge.Text!="待重试")throw new Exception("Failure shown as success");
        fail=false;Pump(form.OpenInstalled());
        if(connections!=3||form.stateTitle.Text!="已接入")throw new Exception("Retry did not connect");
        state.enabled=false;Pump(form.ConnectOnOpen(state));
        if(connections!=3||form.featureEnabled)throw new Exception("Disabled feature started");
        WriteReport(report,new{ok=true,connectsWhenOpened=true,buttonUsesSameConnection=true,retryAfterDecline=true,failedAttachmentNotSuccess=true,disabledStateRespected=true,originalAppTouched=false});
      }
      return 0;
    }catch(Exception error){WriteReport(report,new{ok=false,error=error.Message,originalAppTouched=false});return 1;}
  }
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
        if(form.busy||!form.finish.Enabled||!form.open.Visible||!form.repair.Visible||!form.toggle.Visible||form.toggle.Text!="停用并退出"||form.progress.Visible||form.stateTitle.Text!="已安装"||form.backgroundValue.Text!="运行中"||form.versionValue.Text!=Version)throw new Exception("Already installed feedback unavailable");
        using(var bitmap=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(bitmap,new Rectangle(Point.Empty,form.Size));bitmap.Save(Path.Combine(Path.GetDirectoryName(Path.GetFullPath(report)),Path.GetFileNameWithoutExtension(report)+"-installed.png"));}
        form.ShowInstalled(new InstallationState{root=form.installedRoot,version=Version,complete=true,enabled=false,startup=false,background=false});Application.DoEvents();
        if(form.badge.Text!="已停用"||form.backgroundValue.Text!="未运行"||form.startupValue.Text!="未登记"||form.stateTitle.Text!="已停用"||form.toggle.Text!="启用换班"||form.open.Enabled)throw new Exception("Stopped or disabled state misreported");
        string parent=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(report)),"synthetic-components"),watcher=Path.Combine(parent,Version,"bin","RuntimeWatcher.exe");
        if(StartupCommand(null,parent,watcher,false)!=null||StartupCommand("\""+watcher+"\"",parent,watcher,false)!=null||StartupCommand(null,parent,watcher,true)!="\""+watcher+"\"")throw new Exception("Startup toggle policy failed");
        bool unrelatedRejected=false;try{StartupCommand("\"C:\\unrelated\\other.exe\"",parent,watcher,false);}catch(IOException){unrelatedRejected=true;}
        if(!unrelatedRejected)throw new Exception("Unrelated startup entry would be changed");
        form.finish.PerformClick();Application.DoEvents();if(form.Visible)throw new Exception("Finish did not close installer");
      }
      WriteReport(report,new{ok=true,initialProgressVisible=true,completionVisible=true,alreadyInstalledVisible=true,openAndRepairAvailable=true,stopAndResumeAvailable=true,ownedStartupToggleOnly=true,stoppedOrDisabledNotMisreported=true,finishButtonCloses=true,noAutomaticClose=true,originalAppTouched=false});return 0;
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
    string desktop=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),shortcut=Path.Combine(desktop,"换班.lnk");
    if(createShortcut) {
      Type shellType=Type.GetTypeFromProgID("WScript.Shell");dynamic shell=Activator.CreateInstance(shellType);dynamic link=shell.CreateShortcut(shortcut);
      if(File.Exists(shortcut)){string existing=Path.GetFullPath((string)link.TargetPath);if((Path.GetFileName(existing)!="CodexAccountMenu.exe"&&Path.GetFileName(existing)!="RuntimeControl.exe")||!String.Equals(Path.GetDirectoryName(Path.GetDirectoryName(existing)),parent,StringComparison.OrdinalIgnoreCase))return root;}
      link.TargetPath=Path.Combine(root,"RuntimeControl.exe");link.WorkingDirectory=root;link.IconLocation=Path.Combine(root,"RuntimeControl.exe")+",0";link.Description="换班 · 查看状态、打开原版或停用";link.Save();
      // Migrate only this product's owned legacy shortcut; leave other links alone.
      string legacy=Path.Combine(desktop,"Codex（头像账号菜单）.lnk");
      if(File.Exists(legacy)){
        dynamic old=shell.CreateShortcut(legacy);string target=Path.GetFullPath((string)old.TargetPath);
        if(Path.GetFileName(target)=="CodexAccountMenu.exe"&&String.Equals(Path.GetDirectoryName(Path.GetDirectoryName(target)),parent,StringComparison.OrdinalIgnoreCase))File.Delete(legacy);
      }
    }
    return root;
  }
  static void WriteLocalSettings(string settings,bool enabled=true){NoLinks(settings);Directory.CreateDirectory(Path.GetDirectoryName(settings));string temporary=settings+"."+Guid.NewGuid().ToString("N")+".tmp";File.WriteAllText(temporary,"{\"format\":1,\"enabled\":"+(enabled?"true":"false")+"}",new UTF8Encoding(false));if(File.Exists(settings))File.Replace(temporary,settings,null);else File.Move(temporary,settings);}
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
      WriteLocalSettings(testSettings,false);local=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(testSettings));if(Convert.ToBoolean(local["enabled"]))throw new Exception("Feature disable failed");
      WriteLocalSettings(testSettings,true);local=new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(testSettings));if(!Convert.ToBoolean(local["enabled"]))throw new Exception("Feature re-enable failed");
      string license=Path.Combine(root,"LICENSE");byte[] original=File.ReadAllBytes(license);bool tamperRejected=false;try{File.WriteAllText(license,"test modification");try{InstallAt(parent,false);}catch(InvalidDataException){tamperRejected=true;}}finally{File.WriteAllBytes(license,original);}if(!tamperRejected)throw new Exception("Modified file accepted");
      WriteReport(report,new{ok=true,freshInstall=true,repeatInstall=true,runtimeReused=seeded,standaloneSetting=true,personalPluginRequired=false,transientAccessRetried=true,retriesBounded=true,unrelatedErrorNotRetried=true,modifiedFileRejected=true,originalRestarted=false});return 0;
    }catch(Exception error){WriteReport(report,new{ok=false,error=error.GetType().Name,code=error.HResult,message=error.Message,originalRestarted=false});return 1;}
    finally{try{string expectedParent=Path.GetDirectoryName(Path.GetFullPath(report));if(Path.GetDirectoryName(parent)==expectedParent&&Path.GetFileName(parent).StartsWith("runtime-install-check-")){NoLinks(parent);if(Directory.Exists(parent))Directory.Delete(parent,true);}}catch{}}
  }
  static bool Equal(byte[] a,byte[] b){if(a.Length!=b.Length)return false;int v=0;for(int i=0;i<a.Length;i++)v|=a[i]^b[i];return v==0;}
  static void NoLinks(string file){for(string p=Path.GetFullPath(file);!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p))if((File.Exists(p)||Directory.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new Exception("安装路径不能是重定向路径。");}
}
internal static class PathParts {public static bool AnyUnsafe(this string[] parts){foreach(string part in parts)if(part==".."||part=="."||part.Contains(":"))return true;return false;}}
