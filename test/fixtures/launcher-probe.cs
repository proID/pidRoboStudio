using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Local substitute for VSCodium.exe: records what the real child would receive.
class LauncherProbe {
    delegate bool WindowCallback(IntPtr window, IntPtr parameter);
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr window, WindowCallback callback, IntPtr parameter);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int length);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int length);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

    static string Record(string key, string value) {
        return key + "\t" + Convert.ToBase64String(Encoding.UTF8.GetBytes(value));
    }
    static void Write(string output, List<string> records) {
        File.WriteAllLines(output + ".tmp", records.ToArray(), new UTF8Encoding(false));
        File.Move(output + ".tmp", output);
    }
    static int Main(string[] args) {
        if (args.Length == 3 && args[0] == "--watch-error") return WatchError(args[1], args[2]);
        var records = new List<string>();
        records.Add(Record("cwd", Environment.CurrentDirectory));
        records.Add(Record("electron", Environment.GetEnvironmentVariable("ELECTRON_RUN_AS_NODE") ?? "<unset>"));
        records.Add(Record("portable", Environment.GetEnvironmentVariable("VSCODE_PORTABLE") ?? "<unset>"));
        records.Add(Record("console", (GetConsoleWindow() != IntPtr.Zero).ToString()));
        records.Add(Record("exe", Process.GetCurrentProcess().MainModule.FileName));
        foreach (var arg in args) records.Add(Record("arg", arg));
        Write(Environment.GetEnvironmentVariable("PIDROBOSTUDIO_LAUNCHER_TEST_RESULT"), records);
        return 0;
    }
    static int WatchError(string launcher, string output) {
        using (var child = Process.Start(new ProcessStartInfo(launcher) { UseShellExecute = false, CreateNoWindow = true })) {
            string message = null;
            var timer = Stopwatch.StartNew();
            while (timer.ElapsedMilliseconds < 10000 && !child.HasExited && message == null) {
                EnumWindows(delegate(IntPtr window, IntPtr unused) {
                    uint process;
                    GetWindowThreadProcessId(window, out process);
                    if (process != child.Id) return true;
                    var name = new StringBuilder(256);
                    GetClassName(window, name, name.Capacity);
                    if (name.ToString() != "#32770") return true;
                    var parts = new List<string>();
                    EnumChildWindows(window, delegate(IntPtr control, IntPtr ignored) {
                        var text = new StringBuilder(8192);
                        GetWindowText(control, text, text.Capacity);
                        if (text.Length > 0) parts.Add(text.ToString());
                        return true;
                    }, IntPtr.Zero);
                    var candidate = String.Join("\n", parts.ToArray());
                    if (!candidate.Contains("VSCodium.exe")) return true; // Wait for dialog initialization.
                    message = candidate;
                    SendMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero); // WM_CLOSE, only this test child's dialog.
                    return false;
                }, IntPtr.Zero);
                Thread.Sleep(20);
            }
            if (!child.WaitForExit(3000)) { child.Kill(); return 2; }
            Write(output, new List<string> { Record("message", message ?? "<no dialog>"), Record("exit", child.ExitCode.ToString()) });
            return 0;
        }
    }
}
