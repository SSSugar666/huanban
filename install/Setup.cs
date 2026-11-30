using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Web.Script.Serialization;

internal sealed class Setup : Form {
  static bool selfTesting;
  static bool manageOnly;
  string work;
  bool busy;
  bool closeRequested;
  string activeStage;
  Label status = new Label();
  TextBox details = new TextBox();
  Button check = new Button(), install = new Button(), open = new Button();
  static readonly string Prefix = "CodexAccountMenu-setup-";
  static readonly string Description = "首次接入会请求一次 Windows 授权，并正常重启原版。\r\n此后在头像菜单切换账号；停用或卸载插件关闭功能。";

  [STAThread] static int Main(string[] args) {
    Application.EnableVisualStyles();
    Application.SetCompatibleTextRenderingDefault(false);
    if (args.Length == 2 && args[0] == "--self-test") {
      selfTesting = true;
      string temp = null;
      try {
        temp = Extract();
        string output;
        int code = Run(temp, "tools/package-manifest.mjs --verify", out output);
        if (code != 0) throw new Exception("Bundle verification failed: " + output);
        using (var form = new Setup()) {
          form.CreateControl();
          form.status.Text = "安装包完整性自检通过（未执行安装）";
          form.check.Enabled = form.install.Enabled = form.open.Enabled = true;
          form.StartPosition = FormStartPosition.Manual;
          form.Location = new Point(-32000, -32000);
          form.ShowInTaskbar = false;
          form.Opacity = 0;
          form.Show();
          Application.DoEvents();
          using (var bitmap = new Bitmap(form.Width, form.Height)) {
            form.DrawToBitmap(bitmap, new Rectangle(Point.Empty, form.Size));
            bitmap.Save(Path.ChangeExtension(Path.GetFullPath(args[1]), ".png"));
          }
        }
        File.WriteAllText(Path.GetFullPath(args[1]), output, new UTF8Encoding(false));
        return 0;
      } catch (Exception error) {
        File.WriteAllText(Path.GetFullPath(args[1]), "{\"verified\":false,\"error\":\"" + error.GetType().Name + "\"}");
        return 1;
      } finally { Clean(temp); }
    }
    manageOnly = args.Length==1&&args[0]=="--manage";
    if(args.Length!=0&&!manageOnly)return 2;
    using(var mutex=new System.Threading.Mutex(false,"Local\\CodexAccountMenuSetup")) {
      if(!mutex.WaitOne(0))return 1;
      try { using (var form = new Setup()) Application.Run(form); }
      finally { mutex.ReleaseMutex(); }
    }
    return 0;
  }

  Setup() {
    Text = "Codex 账号菜单 · 安装";
    ClientSize = new Size(600, 395);
    Font = new Font("Microsoft YaHei UI", 9F);
    BackColor = Color.FromArgb(248, 249, 251);
    FormBorderStyle = FormBorderStyle.FixedDialog;
    MaximizeBox = false;
    StartPosition = FormStartPosition.CenterScreen;
    var title = new Label { Text = "Codex 账号菜单", Font = new Font(Font.FontFamily, 20F, FontStyle.Bold), Location = new Point(26, 25), Size = new Size(540, 40) };
    var description = new Label { Text = Description, Location = new Point(28, 79), Size = new Size(545, 50), ForeColor = Color.FromArgb(85, 92, 103) };
    status.Text = "正在准备安装包…";
    status.Location = new Point(28, 143); status.Size = new Size(545, 40);
    details.Location = new Point(28, 192); details.Size = new Size(544, 113);
    details.Multiline = true; details.ReadOnly = true; details.ScrollBars = ScrollBars.Vertical;
    details.BackColor = Color.White; details.BorderStyle = BorderStyle.FixedSingle;
    check.Text = "检查安装状态"; install.Text = "安装到原版"; open.Text = "还原原版文件";
    var buttons = new[] { check, install, open };
    for (int i = 0; i < buttons.Length; i++) { buttons[i].Location = new Point(28 + 184 * i, 329); buttons[i].Size = new Size(176, 37); buttons[i].Enabled = false; }
    Controls.AddRange(new Control[] { title, description, status, details, check, install, open });
    check.Click += delegate { ShowStatus(); };
    install.Click += async delegate { await Execute(false); };
    open.Click += async delegate { await Execute(true); };
    if (!selfTesting) Shown += async delegate {
      busy = true;
      bool prepared=false;
      try {
        work = await Task.Run(() => Extract());
        string output = null;
        int code = await Task.Run(() => Run(work, "tools/package-manifest.mjs --verify", out output));
        if (code != 0) throw new Exception("安装文件校验失败，请重新获取安装包。");
        prepared=true;
        check.Enabled = install.Enabled = open.Enabled = true;
        status.Text = "准备就绪。首次接入将自动重启原版一次。";
        details.Text = "先在插件页上传并启用配套插件 ZIP，再运行此安装入口。\r\n正常关闭失败时停止安装，不强杀进程。\r\n停用或卸载插件会关闭账号菜单，保留当前登录与账号数据。\r\n彻底恢复程序文件可使用「还原原版文件」。";
      } catch (Exception error) { status.Text = error.Message; }
      finally { busy = false; }
      if(prepared&&!manageOnly&&!closeRequested)await Execute(false);
    };
    FormClosing += delegate(object sender, FormClosingEventArgs e) {
      if (busy) {
        e.Cancel = true;closeRequested=true;
        if(activeStage!=null)File.WriteAllText(Path.Combine(activeStage,"cancel"),"");
        status.Text = "已请求取消，将在当前安全步骤结束后关闭。";
      }
    };
    FormClosed += delegate { Clean(work); };
  }

  string LatestPlan() { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CodexAccountMenu", "OriginalPatch", "latest-plan.txt"); }
  void ShowStatus() {
    string latest=LatestPlan();
    if(!File.Exists(latest)){status.Text="尚未准备原位补丁。";return;}
    string stage=Path.GetDirectoryName(File.ReadAllText(latest).Trim()),receipt=Path.Combine(stage,"receipt.json");
    details.Text=File.Exists(receipt)?File.ReadAllText(receipt):"补丁已准备，但没有已应用的记录。";
    string log=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu","Original","events.jsonl");
    if(File.Exists(log)){string text=File.ReadAllText(log);details.AppendText("\r\n原位运行日志：\r\n"+text.Substring(Math.Max(0,text.Length-2500)));}
    status.Text="文件安装记录和真实头像菜单挂载记录是两项独立检查。";
  }
  async Task Execute(bool restore) {
    busy = true; check.Enabled = install.Enabled = open.Enabled = false;
    status.Text = restore ? "正在准备还原…" : "正在生成原位补丁与校验数据，尚未修改原版…";
    details.Clear();
    try {
      if(!restore){
        string output = null;
        int code = await Task.Run(() => Run(work, "tools/check-plugin.mjs", out output));
        if(code!=0){status.Text="请先在插件页上传并启用配套插件 ZIP，再点「安装到原版」。";details.Text=output;return;}
        code = await Task.Run(() => Run(work, "tools/prepare-original.mjs", out output));
        details.Text = output;
        if(code!=0){status.Text="本次准备未完成，未应用新补丁。";return;}
      }
      string latest=LatestPlan();
      if(!File.Exists(latest))throw new Exception("没有找到可用的原位补丁记录。");
      string plan=File.ReadAllText(latest).Trim();
      string stage=Path.GetDirectoryName(Path.GetFullPath(plan));
      string expectedParent=Path.GetDirectoryName(LatestPlan());
      if(!String.Equals(Path.GetDirectoryName(stage),expectedParent,StringComparison.OrdinalIgnoreCase)||!Path.GetFileName(stage).StartsWith("pending-",StringComparison.Ordinal)||(File.GetAttributes(stage)&FileAttributes.ReparsePoint)!=0)throw new Exception("补丁记录路径无效。");
      if(closeRequested)return;
      string cancel=Path.Combine(stage,"cancel");
      if(File.Exists(cancel))File.Delete(cancel);
      activeStage=stage;
      status.Text="请完成 Windows 系统授权；随后会正常关闭并重开原版。";
      details.AppendText("\r\n应用不接受正常关闭时停止；不会强制结束进程。\r\n");
      string coordinatorOutput=null;
      int exitCode=await Task.Run(()=>RunCoordinator(work,plan,restore,out coordinatorOutput));
      details.AppendText(coordinatorOutput);
      string report=Path.Combine(Path.GetDirectoryName(plan),"worker-result.json");
      if(File.Exists(report))details.AppendText(File.ReadAllText(report));
      status.Text=exitCode==0?(restore?"原文件已还原，原版已重新打开。":"接入启动检查通过，原版已重开。请点击头像检查；双账号仍待验收。") : "未完成，请查看原因与还原记录。";
      if(exitCode!=0&&File.Exists(report)) {
        var failure=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(report));
        if(!restore&&failure.ContainsKey("windowsError")&&failure["windowsError"]!=null&&Convert.ToInt32(failure["windowsError"])==5&&failure.ContainsKey("phase")&&(string)failure["phase"]=="probe-app.asar-write-handle") {
          status.Text="当前商店版拒绝原位写入，未修改原版。请关闭安装器。";
          details.Text="Windows 在管理员授权后仍拒绝写入 app.asar（错误码 5）。\r\n本次在关闭客户端前停止，没有应用补丁，也没有需要还原的备份。\r\n当前版本不兼容此原位接入方案，重复安装不会解决。";
        }
      }
    } catch (Exception error) { status.Text = "安装未完成：" + error.Message; }
    finally { busy = false; activeStage=null;check.Enabled = install.Enabled = open.Enabled = true;if(closeRequested)Close(); }
  }

  static int RunCoordinator(string root,string plan,bool restore,out string output) {
    string script=Path.Combine(root,"install","Apply-Original-Once.ps1");
    string worker=Path.Combine(root,"bin","PatchWorker.exe"),helper=Path.Combine(root,"bin","RestartOriginal.exe");
    string args="-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \""+script+"\" -Plan \""+plan+"\" -Worker \""+worker+"\" -RestartHelper \""+helper+"\""+(restore?" -Restore":"");
    using(var p=new Process()) {
      p.StartInfo=new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),"WindowsPowerShell","v1.0","powershell.exe"),args){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
      p.Start();var stdout=p.StandardOutput.ReadToEndAsync();var stderr=p.StandardError.ReadToEndAsync();p.WaitForExit();Task.WaitAll(stdout,stderr);output=stdout.Result+stderr.Result;return p.ExitCode;
    }
  }

  static int Run(string root, string arguments, out string output) {
    using (var process = new Process()) {
      process.StartInfo = new ProcessStartInfo(Path.Combine(root, "runtime", "node.exe"), arguments) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
      process.StartInfo.EnvironmentVariables.Remove("NODE_OPTIONS");
      process.StartInfo.EnvironmentVariables.Remove("NODE_PATH");
      process.Start();
      var stdout = process.StandardOutput.ReadToEndAsync();
      var stderr = process.StandardError.ReadToEndAsync();
      process.WaitForExit(); Task.WaitAll(stdout, stderr);
      output = stdout.Result + stderr.Result;
      return process.ExitCode;
    }
  }

  static string Extract() {
    byte[] zip;
    var assembly = Assembly.GetExecutingAssembly();
    using (var stream = assembly.GetManifestResourceStream("Payload.zip"))
    using (var memory = new MemoryStream()) { stream.CopyTo(memory); zip = memory.ToArray(); }
    string expected;
    using (var reader = new StreamReader(assembly.GetManifestResourceStream("Payload.sha256"))) expected = reader.ReadToEnd().Trim();
    using (var hash = SHA256.Create()) if (!String.Equals(BitConverter.ToString(hash.ComputeHash(zip)).Replace("-", ""), expected, StringComparison.OrdinalIgnoreCase)) throw new Exception("安装包完整性校验失败。");
    string root = Path.Combine(Path.GetTempPath(), Prefix + Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(root);
    try {
      using (var memory = new MemoryStream(zip))
      using (var archive = new ZipArchive(memory, ZipArchiveMode.Read)) {
        foreach (var entry in archive.Entries) {
          string target = Path.GetFullPath(Path.Combine(root, entry.FullName));
          if (!target.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new Exception("安装包路径无效。");
          if (String.IsNullOrEmpty(entry.Name)) { Directory.CreateDirectory(target); continue; }
          Directory.CreateDirectory(Path.GetDirectoryName(target));
          entry.ExtractToFile(target, false);
        }
      }
      return root;
    } catch { Clean(root); throw; }
  }
  static void Clean(string root) {
    if (root == null) return;
    string full = Path.GetFullPath(root), parent = Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar);
    if (!String.Equals(Path.GetDirectoryName(full), parent, StringComparison.OrdinalIgnoreCase) || !Path.GetFileName(full).StartsWith(Prefix, StringComparison.Ordinal)) return;
    try { if (Directory.Exists(full) && (File.GetAttributes(full) & FileAttributes.ReparsePoint) == 0) Directory.Delete(full, true); } catch { }
  }
}
