using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

// One bounded stdin/stdout operation, using the existing CurrentUser DPAPI
// format. Avoid starting PowerShell for each encrypted-vault read or commit.
static class VaultCrypt {
  static int Main() {
    byte[] bytes = null;
    byte[] result = null;
    try {
      var input = new StringBuilder();
      var buffer = new char[4096];
      int count;
      while ((count = Console.In.Read(buffer, 0, buffer.Length)) > 0) {
        input.Append(buffer, 0, count);
        if (input.Length > 12 * 1024 * 1024) throw new InvalidOperationException();
      }
      var json = new JavaScriptSerializer { MaxJsonLength = 12 * 1024 * 1024 };
      var request = json.Deserialize<Dictionary<string, string>>(input.ToString());
      bytes = Convert.FromBase64String(request["data"]);
      var entropy = Encoding.UTF8.GetBytes("codex-account-menu:credentials:v1");
      if (request["operation"] == "protect")
        result = ProtectedData.Protect(bytes, entropy, DataProtectionScope.CurrentUser);
      else if (request["operation"] == "unprotect")
        result = ProtectedData.Unprotect(bytes, entropy, DataProtectionScope.CurrentUser);
      else throw new InvalidOperationException();
      Console.Out.Write(Convert.ToBase64String(result));
      return 0;
    } catch {
      Console.Error.Write("DPAPI operation failed.");
      return 1;
    } finally {
      if (bytes != null) Array.Clear(bytes, 0, bytes.Length);
      if (result != null) Array.Clear(result, 0, result.Length);
    }
  }
}
