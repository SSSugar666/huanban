using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

// Ordinary-user CLI adapter. The original GUI and the original signed engine
// remain in their installed location; this process only owns their stdio link.
internal static class RuntimeShim {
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
      string plan=Environment.GetEnvironmentVariable("CAM_RUNTIME_PLAN")??Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"runtime-plan.json");
      var config=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(plan));
      string node=Path.GetFullPath((string)config["node"]),entry=Path.GetFullPath((string)config["entry"]);
      string arguments=Quote(entry);foreach(string arg in args)arguments+=" "+Quote(arg);
      var info=new ProcessStartInfo(node,arguments){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
      info.EnvironmentVariables.Remove("NODE_OPTIONS");info.EnvironmentVariables.Remove("NODE_PATH");
      info.EnvironmentVariables["CAM_RUNTIME_PLAN"]=plan;
      using(var child=Process.Start(info)) {
        var input=Task.Run(async()=>{try{await Pump(Console.OpenStandardInput(),child.StandardInput.BaseStream);child.StandardInput.Close();}catch{}});
        var output=Pump(child.StandardOutput.BaseStream,Console.OpenStandardOutput());
        var errors=Pump(child.StandardError.BaseStream,Console.OpenStandardError());
        child.WaitForExit();Task.WaitAll(output,errors);return child.ExitCode;
      }
    } catch { Console.Error.WriteLine("Account menu runtime could not start. Original files were not modified.");return 1; }
  }
}
