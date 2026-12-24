// A `docker` with one container, for tests: it publishes the port in `$VSTACK_FAKE_DOCKER_PORT`, and what is run inside
// runs on this machine with `$VSTACK_FAKE_DOCKER_SHELL`, which finds the programs in `$VSTACK_FAKE_DOCKER_PATH`.
using System;
using System.Diagnostics;
using System.Text;

class FakeDocker {
  static string Env(string name) { return Environment.GetEnvironmentVariable(name) ?? ""; }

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
    string command = string.Join(" ", args);
    if (command == "ps --filter publish=" + Env("VSTACK_FAKE_DOCKER_PORT") + " --format {{.ID}}") { Console.Write("c0ffee\n"); return 0; }
    if (!command.StartsWith("exec -e PGPASSWORD c0ffee sh ")) { Console.Error.Write("unexpected: " + command + "\n"); return 1; }
    StringBuilder rest = new StringBuilder();
    for (int i = 5; i < args.Length; i++) rest.Append(Quoted(args[i])).Append(' ');
    ProcessStartInfo inside = new ProcessStartInfo(Env("VSTACK_FAKE_DOCKER_SHELL"), rest.ToString());
    inside.UseShellExecute = false;
    inside.EnvironmentVariables["PATH"] = Env("VSTACK_FAKE_DOCKER_PATH");
    inside.EnvironmentVariables["PGPORT"] = Env("VSTACK_FAKE_DOCKER_PORT");
    using (Process ran = Process.Start(inside)) { ran.WaitForExit(); return ran.ExitCode; }
  }
}
