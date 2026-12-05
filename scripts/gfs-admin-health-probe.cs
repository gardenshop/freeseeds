using System;
using System.ComponentModel;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

public sealed class GfsHealthResult {
  public int HttpStatus { get; set; }
  public bool Ok { get; set; }
  public bool RecoveryMode { get; set; }
  public bool RecoveryModePresent { get; set; }
  public bool ExpectedRecoveryMode { get; set; }
  public bool Passed { get { return HttpStatus == 200 && Ok && RecoveryModePresent && RecoveryMode == ExpectedRecoveryMode; } }
}

public sealed class GfsHealthRunResult {
  public int SyntheticCases { get; set; }
  public GfsHealthResult Health { get; set; }
}

public static class GfsAdminHealthNative {
  private const string Target = "GFS-Admin-Health-Monitor";
  private const string Url = "https://getfreeseeds-admin-staging.get-free-seeds.workers.dev/health";

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  private struct Credential {
    public uint Flags;
    public uint Type;
    public IntPtr TargetName;
    public IntPtr Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize;
    public IntPtr CredentialBlob;
    public uint Persist;
    public uint AttributeCount;
    public IntPtr Attributes;
    public IntPtr TargetAlias;
    public IntPtr UserName;
  }

  [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential);

  [DllImport("advapi32.dll", EntryPoint = "CredFree", SetLastError = false)]
  private static extern void CredFree(IntPtr credential);

  private static WebHeaderCollection BuildHeaders(string id, string secret) {
    var headers = new WebHeaderCollection();
    headers["CF-Access-Client-Id"] = id;
    headers["CF-Access-Client-Secret"] = secret;
    return headers;
  }

  private static GfsHealthResult Evaluate(int status, string body, bool expectedRecoveryMode) {
    var recoveryMatch = Regex.Match(body ?? "", "\"recoveryMode\"\\s*:\\s*(true|false)\\b", RegexOptions.CultureInvariant);
    return new GfsHealthResult {
      HttpStatus = status,
      Ok = Regex.IsMatch(body ?? "", "\"ok\"\\s*:\\s*true\\b", RegexOptions.CultureInvariant),
      RecoveryModePresent = recoveryMatch.Success,
      RecoveryMode = recoveryMatch.Success && recoveryMatch.Groups[1].Value == "true",
      ExpectedRecoveryMode = expectedRecoveryMode
    };
  }

  public static int SyntheticSelfTest() {
    var headers = BuildHeaders("synthetic-client", "synthetic-secret");
    var headersPass = headers["CF-Access-Client-Id"] == "synthetic-client" &&
      headers["CF-Access-Client-Secret"] == "synthetic-secret";
    var recoverySuccess = Evaluate(200, "{\"ok\":true,\"recoveryMode\":true}", true);
    var normalSuccess = Evaluate(200, "{\"ok\":true,\"recoveryMode\":false}", false);
    var denied = Evaluate(403, "denied", true);
    var recoveryMismatch = Evaluate(200, "{\"ok\":true,\"recoveryMode\":true}", false);
    var modeMissing = Evaluate(200, "{\"ok\":true}", false);
    var notOk = Evaluate(200, "{\"ok\":false,\"recoveryMode\":false}", false);
    return headersPass && recoverySuccess.Passed && normalSuccess.Passed && !denied.Passed &&
      !recoveryMismatch.Passed && !modeMissing.Passed && !notOk.Passed ? 7 : 0;
  }

  private static string[] ReadSavedCredential() {
    IntPtr pointer;
    if (!CredRead(Target, 1, 0, out pointer)) throw new InvalidOperationException("credential_read_failed");
    try {
      var credential = (Credential)Marshal.PtrToStructure(pointer, typeof(Credential));
      var id = credential.UserName == IntPtr.Zero ? null : Marshal.PtrToStringUni(credential.UserName);
      if (String.IsNullOrEmpty(id) || credential.CredentialBlob == IntPtr.Zero ||
          credential.CredentialBlobSize < 2 || (credential.CredentialBlobSize & 1) != 0 ||
          credential.CredentialBlobSize > 65536) throw new InvalidOperationException("credential_incomplete");
      var chars = new char[(int)(credential.CredentialBlobSize / 2)];
      try {
        Marshal.Copy(credential.CredentialBlob, chars, 0, chars.Length);
        return new[] { id, new String(chars).TrimEnd('\0') };
      } finally { Array.Clear(chars, 0, chars.Length); }
    } finally { CredFree(pointer); }
  }

  private static GfsHealthResult RequestHealth(string id, string secret, bool expectedRecoveryMode) {
    HttpWebResponse response = null;
    try {
      var request = (HttpWebRequest)WebRequest.Create(Url);
      request.Method = "GET";
      request.AllowAutoRedirect = false;
      request.Timeout = 15000;
      request.ReadWriteTimeout = 15000;
      request.Headers.Add(BuildHeaders(id, secret));
      try { response = (HttpWebResponse)request.GetResponse(); }
      catch (WebException error) {
        response = error.Response as HttpWebResponse;
        if (response == null) return Evaluate(0, "", expectedRecoveryMode);
      }
      string body;
      using (var stream = response.GetResponseStream())
      using (var reader = new StreamReader(stream, Encoding.UTF8)) body = reader.ReadToEnd();
      return Evaluate((int)response.StatusCode, body, expectedRecoveryMode);
    } catch { return Evaluate(0, "", expectedRecoveryMode); }
    finally { if (response != null) response.Close(); }
  }

  public static GfsHealthRunResult Run(bool expectedRecoveryMode = true) {
    var cases = SyntheticSelfTest();
    if (cases != 7) throw new InvalidOperationException("synthetic_self_test_failed");
    var values = ReadSavedCredential();
    try {
      if (String.IsNullOrEmpty(values[1])) throw new InvalidOperationException("credential_incomplete");
      return new GfsHealthRunResult { SyntheticCases = cases, Health = RequestHealth(values[0], values[1], expectedRecoveryMode) };
    } finally {
      values[0] = null;
      values[1] = null;
    }
  }
}
