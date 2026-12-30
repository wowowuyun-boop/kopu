using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using System.Reflection;
using Microsoft.Win32;
[assembly: AssemblyProduct("Kopu")]
[assembly: AssemblyVersion("0.1.0.5")]
[assembly: AssemblyInformationalVersion("0.1.2-test.23")]

static class Launcher {
    const string AppName = "Kopu";
    // Chats, keys and settings stay where they were before the new name.
    const string DataName = "Lumako";
    static string Get(string key) { return Environment.GetEnvironmentVariable(key); }
    static string Join(string dir, string name) { return Path.Combine(dir, name); }
    static bool Valid(string url) {
        Uri parsed;
        return url == "system" || (Regex.IsMatch(url, @"^http://[a-zA-Z0-9.-]+:[0-9]{1,5}$") &&
            Uri.TryCreate(url, UriKind.Absolute, out parsed) && parsed.Port > 0);
    }
    // Windows answers "" for a Documents folder that is not there (moved to a drive since removed, OneDrive taken off),
    // and one there may still refuse new files. Never the user folder itself: Kopu's own data lies in it,
    // and what counts as Documents is open to Bots.
    static string Documents() {
        foreach (string dir in new [] {
            Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
            Join(Get("USERPROFILE") ?? "", "Documents"),
            Join(Get("USERPROFILE") ?? "", "Kopu") }) {
            try {
                if (dir == "" || !Path.IsPathRooted(dir)) continue;
                Directory.CreateDirectory(dir);
                using (new FileStream(Join(dir, ".kopu-" + Guid.NewGuid().ToString("N")), FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose)) { }
                return dir;
            } catch (Exception) { }
        }
        return Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
    }
    // An update is started from inside Kopu, so it hands on Kopu's private folders as if they were the owner's: Windows then
    // finds no Documents or Desktop, and the owner's own programs stay unseen. What Windows keeps at sign-in is the truth.
    static void OwnersFolders() {
        try {
            using (var signedIn = Registry.CurrentUser.OpenSubKey("Volatile Environment"))
                foreach (string name in new [] { "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA" }) {
                    string value = signedIn == null ? null : signedIn.GetValue(name) as string;
                    if (!String.IsNullOrEmpty(value)) Environment.SetEnvironmentVariable(name, value);
                }
            Environment.SetEnvironmentVariable("HOME", null);
            string paths = Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.Machine) + ";" +
                Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.User);
            if (paths != ";") Environment.SetEnvironmentVariable("PATH", paths);
        } catch (Exception) { } // Started all the same; Documents() still has somewhere to go.
    }
    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        bool background = Get("ORCA_BACKGROUND_LAUNCH") == "1";
        bool trial = background;
#if SMOKE
        // A package made to be tried out keeps to its own folder and can be looked at from outside.
        trial = true;
#endif
        if (Array.IndexOf(args, "--updated") >= 0 && Get("LUMA_MODE") == "public") OwnersFolders();
        try {
            string bin = Join(AppDomain.CurrentDomain.BaseDirectory, "engine");
            // The updater inherited Electron's isolated profile. Keep using the original data folder.
#if INTEGRATION_TEST
            // The separately built integration preview cannot use any installed Lumako profile.
            trial = true;
            string data = Join(AppDomain.CurrentDomain.BaseDirectory, background ? "ProbeData" : "Data");
            bool again = Get("LUMA_FIRST_RUN") == "again" || Array.IndexOf(args, "--again") >= 0;
            if (again && (!File.Exists(Join(data, @"profile\luma-opening.json")) || !File.ReadAllText(Join(data, @"profile\luma-opening.json")).Contains("\"done\""))) {
                if (!background) MessageBox.Show("请先启动应用并完成首次设置，退出后再重播开场动画。", AppName);
                return 2;
            }
#else
            string data = Array.IndexOf(args, "--updated") >= 0 && Get("LUMA_MODE") == "public" && Get("LUMA_ROOT") != null
                ? Get("LUMA_ROOT") : Join(Get("LOCALAPPDATA"), DataName + @"\Data");
#endif
            string home = Join(data, "home"), profile = Join(data, "profile");
            foreach (string part in new [] { "", "home", "profile", "work", "temp", "cache", "local", "roaming",
                                            @"home\.claude", @"home\.codex", @"home\.gemini" }) {
                if ((Directory.CreateDirectory(Join(data, part)).Attributes & FileAttributes.ReparsePoint) != 0)
                    throw new IOException();
            }
            string config = Join(data, "network.txt");
            string proxy = File.Exists(config) ? File.ReadAllText(config).Trim() : "system";
            if (proxy == "direct") proxy = "system"; // test1 and test2 without a custom address.
            // A proxy that can not be read lets nothing out, rather than going round it.
            if (!Valid(proxy)) proxy = "http://127.0.0.1:1";
            string app = Join(bin, "app");
            var launch = new ProcessStartInfo(Join(bin,"Luma.exe")) {
                UseShellExecute = false, WorkingDirectory = Join(data,"work"),
                Arguments = "\"" + app + "\" --user-data-dir=\"" + profile + "\" --disable-background-networking --disable-component-update --no-first-run --lang=zh-CN"
            };
            var env = launch.EnvironmentVariables;
            env.Clear();
            foreach (string key in "SystemRoot WINDIR SystemDrive COMSPEC PATHEXT PROCESSOR_ARCHITECTURE PROCESSOR_IDENTIFIER NUMBER_OF_PROCESSORS COMPUTERNAME USERNAME USERDOMAIN ProgramFiles ProgramFiles(x86) ProgramW6432 ProgramData CommonProgramFiles OS".Split(' '))
                if (Get(key) != null) env[key] = Get(key);
            env["LUMA_MODE"] = "public";
#if INTEGRATION_TEST
            if (again) env["LUMA_FIRST_RUN"] = "again";
#endif
            env["LUMA_ROOT"] = data;
            env["LUMA_BIN"] = bin;
            if (Get("LUMA_UPDATE_READY") != null) env["LUMA_UPDATE_READY"] = Get("LUMA_UPDATE_READY");
            env["LUMA_DOCUMENTS"] = trial ? Join(data, "Documents") : Documents();
            env["HOME"] = env["USERPROFILE"] = home;
            env["HOMEDRIVE"] = home.Substring(0,2);
            env["HOMEPATH"] = home.Substring(2);
            env["APPDATA"] = Join(data,"roaming");
            env["LOCALAPPDATA"] = Join(data,"local");
            env["TEMP"] = env["TMP"] = Join(data,"temp");
            env["XDG_CONFIG_HOME"] = Join(home,".config");
            env["XDG_DATA_HOME"] = Join(home,@".local\share");
            env["XDG_CACHE_HOME"] = Join(data,"cache");
            env["ORCA_USER_DATA_PATH"] = env["ORCA_DEV_USER_DATA_PATH"] = profile;
            env["ORCA_DEV_REPO_ROOT"] = env["ORCA_APP_ROOT"] = app;
            env["ORCA_DEV_DOCK_TITLE"] = "Kopu";
            env["ORCA_DEV_INSTANCE_LABEL"] = "Lumako-public";
            env["ORCA_APP_EXECUTABLE"] = launch.FileName;
            env["ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT"] = "1";
            env["CODEX_HOME"] = Join(home,".codex");
            env["DISABLE_AUTOUPDATER"] = "1";
            env["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"] = "1";
            env["CLAUDE_CONFIG_DIR"] = Join(home,".claude");
            env["GIT_CONFIG_NOSYSTEM"] = "1";
            env["GIT_CONFIG_GLOBAL"] = Join(home,".gitconfig");
            env["DO_NOT_TRACK"] = "1";
            env["DSH_TELEMETRY_MODE"] = "DISABLED";
            env["AGY_CLI_FORCE_FILE_TOKEN_STORAGE"] = "1";
            env["AGY_CLI_DISABLE_AUTO_UPDATE"] = "true";
            if (proxy != "system") {
                env["LUMA_PROXY"] = env["HTTP_PROXY"] = env["HTTPS_PROXY"] = env["ALL_PROXY"] = proxy;
                env["NO_PROXY"] = "localhost,127.0.0.1,::1";
                env["NODE_USE_ENV_PROXY"] = "1";
                env["NODE_OPTIONS"] = "--require=\"" + Join(app,"net-guard.cjs").Replace('\\','/') + "\"";
            }
            string windows = Get("SystemRoot");
            string paths = Join(bin,"bin") + ";" + Join(bin,@"providers\bin") + ";" + Join(windows,"System32") +
                ";" + windows + ";" + Join(windows,@"System32\WindowsPowerShell\v1.0") + ";" + Join(Get("ProgramFiles"),@"Git\cmd");
#if SMOKE
            launch.Arguments += " --remote-debugging-port=0";
#endif
            if (background) env["ORCA_BACKGROUND_LAUNCH"] = "1";
            else {
                // Where OpenAI's and Google's own installers put theirs: PATH only learns of it at the next sign-in to Windows.
                string own = Join(Get("LOCALAPPDATA"),@"Programs\OpenAI\Codex\bin") + ";" + Join(Get("LOCALAPPDATA"),@"agy\bin") +
                    ";" + Join(Get("LOCALAPPDATA"),@"Programs\DeepSeek Harness\resources\runtime\cli\bin") + ";" + Join(Get("ProgramFiles"),@"DeepSeek Harness\resources\runtime\cli\bin");
                // Not in PATH yet: the app reads their versions first and adds only what it was tested with (luma-user-programs.ts).
                string found = "";
                foreach (string dir in (Get("PATH") + ";" + Join(Get("APPDATA"),"npm") + ";" + Join(Get("USERPROFILE"),@".local\bin") + ";" + own).Split(';')) {
                    // Other programs leave all sorts of things in PATH; an odd one must not keep Lumako from starting.
                    try {
                        if (Path.IsPathRooted(dir) && Array.Exists(new [] { "claude.exe", "agy.exe", "agy.cmd", "codex.exe", "codex.cmd", "dsh.exe", "dsh.cmd" }, name => File.Exists(Join(dir,name))))
                            found += ";" + dir;
                    } catch (ArgumentException) { }
                }
                env["LUMA_USER_PROGRAMS"] = found;
            }
            env["PATH"] = paths;
            var child = Process.Start(launch);
            child.WaitForExit();
            // The settings asked to be opened again, on another way online.
            return child.ExitCode == 79 ? Main(args) : child.ExitCode;
        } catch {
            if (!background && Get("LUMA_UPDATE_READY") == null) MessageBox.Show("启动失败。请检查程序是否完整、个人目录是否可写。", AppName);
            return 1;
        }
    }
}
