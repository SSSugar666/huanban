using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("换班") ]
[assembly: System.Reflection.AssemblyProduct("换班 · Codex 账号切换") ]
internal static class RuntimeLauncher {
  [STAThread] static int Main(string[] args) {
    string root=AppDomain.CurrentDomain.BaseDirectory;
    int targetPid;long targetTicks;
    bool automatic=args.Length==3&&args[0]=="--auto"&&Int32.TryParse(args[1],out targetPid)&&targetPid>0&&Int64.TryParse(args[2],out targetTicks)&&targetTicks>0;
    bool ensure=args.Length==1&&args[0]=="--ensure";
    if(!automatic&&(args.Length>1||(args.Length==1&&args[0]!="--uninstall"&&args[0]!="--reload"&&!ensure)))return 2;
    try {
      using(var mutex=new System.Threading.Mutex(false,"Local\\CodexAccountMenuRuntimeLaunch")) {
        // Contention is not a completed attachment attempt.
        if(!mutex.WaitOne(0))return 75;
        try {
          string operation=automatic?" --auto "+args[1]+" "+args[2]:args.Length==1?" "+args[0]:"";
          var info=new ProcessStartInfo(Path.Combine(root,"runtime","node.exe"),"\""+Path.Combine(root,"src","runtime-launch.cjs")+"\""+operation){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
          info.EnvironmentVariables.Remove("NODE_OPTIONS");info.EnvironmentVariables.Remove("NODE_PATH");
          using(var p=Process.Start(info)) {
            var output=p.StandardOutput.ReadToEndAsync();var errors=p.StandardError.ReadToEndAsync();p.WaitForExit();Task.WaitAll(output,errors);
#if LAUNCHER_FIXTURE
            string data=Path.Combine(root,"test-data");
#else
            string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexAccountMenu");
#endif
            Directory.CreateDirectory(data);
            File.WriteAllText(Path.Combine(data,"runtime-launch-result.json"),output.Result,new UTF8Encoding(false));
            if(ensure)Console.Out.Write(output.Result);
            if(p.ExitCode!=0&&!automatic&&!ensure) {
              string code="UNKNOWN";try{var r=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(output.Result);code=(string)r["code"];}catch{}
              string text=code=="NORMAL_RESTART_DECLINED"?"原版没有接受正常关闭。请先完成任务并正常退出，再打开此入口。":code.StartsWith("MANAGED_WINDOW_")||code=="MANAGED_SESSION_UNCONFIRMED"?"后台原版窗口未能正常恢复，已停止接入，未启动第二个窗口。请从原版托盘菜单正常退出后再打开。":(code=="ORIGINAL_EXIT_UNCONFIRMED"||code=="ORIGINAL_HOST_EXIT_UNCONFIRMED")?"原版尚未完全退出，已停止启动新实例。请稍候正常打开原版。":code=="CODEX_VERSION_INCOMPATIBLE"?"当前 Codex 的原生账号接口未通过兼容性检查，已停止接入。":"原版接入尚未确认完成。原程序文件没有改动，请保留启动记录供排查。";
              MessageBox.Show(text+"\r\n错误码："+code,"换班",MessageBoxButtons.OK,MessageBoxIcon.Information);
            }
            return p.ExitCode;
          }
        } finally {mutex.ReleaseMutex();}
      }
    } catch { if(!automatic)MessageBox.Show("接入程序未能启动。请检查安装目录和原版 Codex。","换班");return 1; }
  }
}
