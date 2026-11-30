using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Management;

// Ordinary-user CLI adapter. The original GUI and the original signed engine
// remain in their installed location; this process only owns their stdio link.
internal static class RuntimeShim {
  static bool OwnsMenu(string parentExe,string originalExe,int parentSession,int currentSession){return parentSession==currentSession&&String.Equals(parentExe,originalExe,StringComparison.OrdinalIgnoreCase);}
  static bool OriginalParent(Dictionary<string,object> config){
    try{
      using(var self=new ManagementObject("Win32_Process.Handle='"+Process.GetCurrentProcess().Id+"'")){
        self.Get();uint parent=(uint)self["ParentProcessId"];
        using(var process=new ManagementObject("Win32_Process.Handle='"+parent+"'")){
          process.Get();return OwnsMenu(process["ExecutablePath"] as string,(string)config["appExe"],Convert.ToInt32(process["SessionId"]),Process.GetCurrentProcess().SessionId);
        }
      }
    }catch{return false;}
  }
  static async Task Pump(Stream source,Stream target) {
    byte[] bytes=new byte[65536];int count;
    while((count=await source.ReadAsync(bytes,0,bytes.Length))>0){await target.WriteAsync(bytes,0,count);await target.FlushAsync();}
  }
  static string Quote(string s) {
    var result=new StringBuilder("\"");int slashes=0;
    foreach(char c in s){if(c=='\\'){slashes++;continue;}if(c=='\"'){result.Append('\\',slashes*2+1);result.Append(c);slashes=0;continue;}result.Append('\\',slashes);slashes=0;result.Append(c);}
    result.Append('\\',slashes*2);result.Append('"');return result.ToString();
  }
  static int Main(string[] args) {
    try {
      if(args.Length==2&&args[0]=="--owner-self-test"){
        string original=@"C:\Program Files\WindowsApps\OpenAI.Codex_test\app\ChatGPT.exe";
        if(!OwnsMenu(original,original,1,1)||OwnsMenu(@"C:\tools\node_repl.exe",original,1,1)||OwnsMenu(original,original,2,1)||OwnsMenu(null,original,1,1))return 1;
        File.WriteAllText(args[1],"{\"ok\":true,\"originalParentOwnsMenu\":true,\"toolHelpersDoNotOwnMenu\":true,\"otherSessionRejected\":true}");return 0;
      }
      string plan=Environment.GetEnvironmentVariable("CAM_RUNTIME_PLAN")??Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"runtime-plan.json");
      var config=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(plan));
      string node=Path.GetFullPath((string)config["node"]),entry=Path.GetFullPath((string)config["entry"]);
      string arguments=Quote(entry);foreach(string arg in args)arguments+=" "+Quote(arg);
      var info=new ProcessStartInfo(node,arguments){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
      info.EnvironmentVariables.Remove("NODE_OPTIONS");info.EnvironmentVariables.Remove("NODE_PATH");
      info.EnvironmentVariables["CAM_RUNTIME_PLAN"]=plan;
      // Recompute from the actual immediate parent. A tool can inherit the
      // CLI override, but must never take over the user's desktop menu bridge.
      info.EnvironmentVariables["CAM_RUNTIME_UI_OWNER"]=OriginalParent(config)?"1":"0";
      using(var child=Process.Start(info)) {
        var input=Task.Run(async()=>{try{await Pump(Console.OpenStandardInput(),child.StandardInput.BaseStream);child.StandardInput.Close();}catch{}});
        var output=Pump(child.StandardOutput.BaseStream,Console.OpenStandardOutput());
        var errors=Pump(child.StandardError.BaseStream,Console.OpenStandardError());
        child.WaitForExit();Task.WaitAll(output,errors);return child.ExitCode;
      }
    } catch { Console.Error.WriteLine("Account menu runtime could not start. Original files were not modified.");return 1; }
  }
}
