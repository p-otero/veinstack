// A program that runs a script with the words it is given: `NAME.exe` runs what `NAME.txt`, beside it, says in its lines.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;

class RunScript {
  static string Quoted(string word) {
    var text = new StringBuilder("\"");
    int slashes = 0;
    foreach (char c in word) {
      if (c == '\\') { slashes++; continue; }
      text.Append('\\', c == '"' ? slashes * 2 + 1 : slashes);
      slashes = 0;
      text.Append(c);
    }
    return text.Append('\\', slashes * 2).Append('"').ToString();
  }
  static int Main(string[] args) {
    string self = Process.GetCurrentProcess().MainModule.FileName;
    string[] lines = File.ReadAllLines(Path.ChangeExtension(self, ".txt"));
    var words = new List<string>();
    for (int i = 1; i < lines.Length; i++) if (lines[i] != "") words.Add(Quoted(lines[i]));
    foreach (string word in args) words.Add(Quoted(word));
    var start = new ProcessStartInfo(lines[0], string.Join(" ", words)) { UseShellExecute = false };
    using (var child = Process.Start(start)) { child.WaitForExit(); return child.ExitCode; }
  }
}
