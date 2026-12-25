// A `docker.exe` or a `wsl.exe` for tests: vstack does not run a `.cmd`, so this one runs what the file beside it says,
// Node and its script, with the same words and the same streams.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;

class FakeDocker {
  static string Quoted(string arg) {
    StringBuilder text = new StringBuilder("\"");
    int slashes = 0;
    foreach (char one in arg) {
      if (one == '\\') { slashes++; continue; }
      text.Append('\\', one == '"' ? slashes * 2 + 1 : slashes).Append(one);
      slashes = 0;
    }
    return text.Append('\\', slashes * 2).Append('"').ToString();
  }

  static int Main(string[] args) {
    string own = Assembly.GetExecutingAssembly().Location;
    string[] words = File.ReadAllLines(own + ".txt");
    StringBuilder rest = new StringBuilder(Quoted(words[1]) + " " + Path.GetFileNameWithoutExtension(own));
    foreach (string arg in args) rest.Append(' ').Append(Quoted(arg));
    ProcessStartInfo node = new ProcessStartInfo(words[0], rest.ToString());
    node.UseShellExecute = false;
    using (Process ran = Process.Start(node)) { ran.WaitForExit(); return ran.ExitCode; }
  }
}
