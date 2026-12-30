// Kopu's installer and uninstaller, one program: which of the two it is says what lies behind it (Payload.cs).
//   Setup.exe [/S] [/D=folder]      /S asks and shows nothing. /D= comes last and is not quoted.
//   Setup.exe --updated             started by Kopu itself: waits until it has closed, takes its place and opens it again.
//   Uninstall.exe [/S] [_?=folder]  _?= comes last: works from where it is, for whoever waits for it, and leaves itself behind.
// What it ends with: 0 done, 1 called off, 3 Kopu is running, 4 the version before can not be replaced, 5 files can not be written, 6 another setup is running.
// These, the registry and the shortcuts are those of the NSIS installer used until 0.1.1-test17, which meets this one both ways.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

sealed class StopException : Exception {
    public readonly int Code;
    public StopException(int code, string words) : base(words) { Code = code; }
}

static class Folder {
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool GetDiskFreeSpaceEx(string folder, out long free, out long total, out long all);
    public static string Long(string path) { return path.StartsWith(@"\\") ? path : @"\\?\" + path; }
    /// <summary>-1 when Windows does not say.</summary>
    public static long Free(string folder) {
        long free, total, all;
        for (string at = folder; !String.IsNullOrEmpty(at); at = Path.GetDirectoryName(at))
            if (Directory.Exists(at)) return GetDiskFreeSpaceEx(at, out free, out total, out all) ? free : -1;
        return -1;
    }
    public static bool There(string path) { return File.Exists(path) || Directory.Exists(path); }
    public static void Move(string from, string to) { if (Directory.Exists(from)) Directory.Move(Long(from), Long(to)); else File.Move(Long(from), Long(to)); }
    static bool IsLink(string path) { return (File.GetAttributes(Long(path)) & FileAttributes.ReparsePoint) != 0; }
    /// <summary>Every file below, by its path from there. Links are not followed.</summary>
    public static List<string> Files(string folder) {
        var found = new List<string>();
        var open = new Stack<string>();
        if (Directory.Exists(folder)) open.Push("");
        while (open.Count > 0) {
            string at = open.Pop(), whole = Path.Combine(folder, at);
            foreach (string file in Directory.GetFiles(Long(whole))) found.Add(Path.Combine(at, Path.GetFileName(file)));
            foreach (string dir in Directory.GetDirectories(Long(whole))) if (!IsLink(dir.Replace(@"\\?\", ""))) open.Push(Path.Combine(at, Path.GetFileName(dir)));
        }
        return found;
    }
    /// <summary>False when it is still there afterwards.</summary>
    public static bool Delete(string file) {
        for (int tries = 0; ; tries++)
            try {
                if (!File.Exists(Long(file))) return true;
                File.SetAttributes(Long(file), FileAttributes.Normal);
                File.Delete(Long(file));
                return true;
            } catch (Exception) { if (tries == 3) return false; Thread.Sleep(100); }
    }
    /// <summary>Takes away the folders that are empty, from the inside out.</summary>
    public static void DeleteEmpty(string folder) {
        try {
            if (!Directory.Exists(folder) || IsLink(folder)) return;
            foreach (string dir in Directory.GetDirectories(Long(folder))) DeleteEmpty(dir.Replace(@"\\?\", ""));
            if (Directory.GetFileSystemEntries(Long(folder)).Length == 0) Directory.Delete(Long(folder));
        } catch (Exception) { }
    }
    /// <summary>Only for what this program itself has just written.</summary>
    public static void DeleteAll(string folder) {
        Parallel.ForEach(Files(folder), file => Delete(Path.Combine(folder, file)));
        DeleteEmpty(folder);
    }
    static bool Held(string file) {
        if (!File.Exists(file)) return false;
        try { using (new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite | FileShare.Delete)) return false; }
        catch (Exception) { return true; }
    }
    /// <summary>A program that is open can not be replaced or taken away halfway.</summary>
    public static bool Running(string target) { return Held(Path.Combine(target, @"engine\Luma.exe")) || Held(Path.Combine(target, "Kopu.exe")); }
}

static class Windows_ {
    public const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\";
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class LinkObject { }
    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLink {
        void GetPath(IntPtr a, int b, IntPtr c, int d); void GetIDList(out IntPtr a); void SetIDList(IntPtr a);
        void GetDescription(IntPtr a, int b); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string a);
        void GetWorkingDirectory(IntPtr a, int b); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string a);
        void GetArguments(IntPtr a, int b); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string a);
        void GetHotkey(out short a); void SetHotkey(short a); void GetShowCmd(out int a); void SetShowCmd(int a);
        void GetIconLocation(IntPtr a, int b, out int c); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string a, int b);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string a, int b); void Resolve(IntPtr a, int b);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string a);
    }
    [ComImport, Guid("0000010b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPersistFile {
        void GetClassID(out Guid a); [PreserveSig] int IsDirty(); void Load([MarshalAs(UnmanagedType.LPWStr)] string a, int b);
        void Save([MarshalAs(UnmanagedType.LPWStr)] string a, [MarshalAs(UnmanagedType.Bool)] bool b);
    }
    static string[] Shortcuts(string name) {
        return new [] {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), name + ".lnk"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), name + ".lnk")
        };
    }
    public static void AddShortcuts(string target) {
        foreach (string to in Shortcuts(Product.Name))
            try { // as before, a desktop that takes none is no reason to fail
                var link = (IShellLink)new LinkObject();
                link.SetPath(Path.Combine(target, "Kopu.exe"));
                link.SetWorkingDirectory(target);
                ((IPersistFile)link).Save(to, true);
            } catch (Exception) { }
    }
    public static void Register(string target) {
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(Key + Product.Name)) {
            string remove = Path.Combine(target, "Uninstall.exe"), program = Path.Combine(target, "Kopu.exe");
            key.SetValue("DisplayName", Product.Name);
            key.SetValue("DisplayVersion", Product.Version);
            key.SetValue("Publisher", "Kopu");
            key.SetValue("DisplayIcon", program);
            key.SetValue("InstallLocation", target);
            key.SetValue("UninstallString", "\"" + remove + "\"");
            key.SetValue("QuietUninstallString", "\"" + remove + "\" /S");
            key.SetValue("NoModify", 1);
            key.SetValue("NoRepair", 1);
        }
    }
    public static string Installed(string name, string value) {
        try { using (RegistryKey key = Registry.CurrentUser.OpenSubKey(Key + name)) return key == null ? "" : key.GetValue(value) as string ?? ""; }
        catch (Exception) { return ""; }
    }
    public static void Forget() { Forget(Product.Name); }
    public static void Forget(string name) {
        foreach (string link in Shortcuts(name)) Folder.Delete(link);
        try {
            Registry.CurrentUser.DeleteSubKeyTree(Key + name, false);
            if (name == "Kopu") Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\AppUserModelId\local.luma.workbench.public", false);
        } catch (Exception) { }
    }
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class OpenDialog { }
    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFileDialog {
        [PreserveSig] int Show(IntPtr owner); void SetFileTypes(int a, IntPtr b); void SetFileTypeIndex(int a); void GetFileTypeIndex(out int a);
        void Advise(IntPtr a, out int b); void Unadvise(int a); void SetOptions(int a); void GetOptions(out int a);
        void SetDefaultFolder(IShellItem a); void SetFolder(IShellItem a); void GetFolder(out IShellItem a); void GetCurrentSelection(out IShellItem a);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string a); void GetFileName(out IntPtr a); void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string a);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string a); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string a);
        void GetResult(out IShellItem a);
    }
    [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem {
        void BindToHandler(IntPtr a, ref Guid b, ref Guid c, out IntPtr d); void GetParent(out IShellItem a);
        void GetDisplayName(uint a, [MarshalAs(UnmanagedType.LPWStr)] out string b);
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid kind, out IShellItem item);
    /// <summary>The folder window of Windows itself; .NET Framework only has the old tree. Null when called off.</summary>
    public static string PickFolder(IntPtr owner, string from) {
        var dialog = (IFileDialog)new OpenDialog();
        int options;
        dialog.GetOptions(out options);
        dialog.SetOptions(options | 0x20 | 0x40); // folders, on a disk
        dialog.SetTitle("选择安装位置");
        while (!String.IsNullOrEmpty(from) && !Directory.Exists(from)) from = Path.GetDirectoryName(from);
        if (!String.IsNullOrEmpty(from)) {
            IShellItem start;
            Guid kind = typeof(IShellItem).GUID;
            try { SHCreateItemFromParsingName(from, IntPtr.Zero, ref kind, out start); dialog.SetFolder(start); } catch (Exception) { }
        }
        if (dialog.Show(owner) != 0) return null;
        IShellItem picked;
        string path;
        dialog.GetResult(out picked);
        picked.GetDisplayName(0x80058000, out path);
        return path;
    }
}

/// <summary>Puts the program in its place. The new version is written in full beside the old one, then they change places;
/// until that is done, nothing of the old one is touched, and if it can not be done, the old one is put back.</summary>
sealed class Install {
    const string Unwritable = "文件写入失败，安装未完成。请检查磁盘空间后重试。";
    readonly Payload payload;
    readonly string target, staged, old;
    readonly bool update, portable;
    readonly List<string> swapped = new List<string>();
    public Action<double> Progress = delegate { };
    public Action<string> Step = delegate { };
    public Action Committing = delegate { };

    public Install(Payload payload, string target, bool update) {
        this.payload = payload;
        this.target = Path.GetFullPath(target).TrimEnd('\\');
        this.update = update;
        // The folder out of the zip has no uninstaller, no shortcuts and no entry in Windows; an update leaves it so.
        portable = update && !File.Exists(Path.Combine(this.target, "Uninstall.exe"));
        string mark = Guid.NewGuid().ToString("N").Substring(0, 8);
        staged = Path.Combine(this.target, ".new-" + mark);
        old = Path.Combine(this.target, ".old-" + mark);
    }

    /// <summary>Null when Kopu can go there.</summary>
    public static string Unfit(string target, long size) {
        try {
            if (!Path.IsPathRooted(target) || target.Length < 4 || Path.GetFullPath(target).TrimEnd('\\').Length < 4) return "请选择一个文件夹，例如 D:\\Kopu。";
            if (target.Length > 80 + 260 - 170) return "路径过长，请选择其他位置。";
            if (File.Exists(target)) return "该位置是一个文件，请选择其他位置。";
            if (Directory.Exists(Path.Combine(target, "engine")) && !File.Exists(Path.Combine(target, @"engine\Luma.exe")) && Directory.GetFileSystemEntries(Path.Combine(target, "engine")).Length > 0)
                return "该文件夹中已有其他程序的文件，请选择其他位置。";
            long free = Folder.Free(target);
            if (free == -1) return "该位置无法使用，请选择其他位置。";
            if (free < size + (64 << 20)) return String.Format("磁盘空间不足。需要 {0}，可用 {1}。", Size(size), Size(free));
            return null;
        } catch (Exception) { return "路径无效，请重新输入。"; }
    }
    public static string Size(long bytes) { return bytes >= 1L << 30 ? (bytes / (double)(1L << 30)).ToString("0.0") + " GB" : (bytes >> 20) + " MB"; }

    public void Stop() { payload.Stop(); }

    public void Run() {
        if (!update && Folder.Running(target)) throw new StopException(3, Product.Name + " 正在运行。请从系统托盘完全退出后重试。");
        bool fresh = !Directory.Exists(target);
        try {
            try {
                Step("正在复制文件");
                if (!fresh) foreach (string left in Directory.GetDirectories(target, ".new-*")) Folder.DeleteAll(left);
                Directory.CreateDirectory(staged);
                new DirectoryInfo(staged).Attributes |= FileAttributes.Hidden;
                payload.Extract(staged, done => Progress(done * .97 / Math.Max(1, payload.Size)));
            } catch (DamagedException) { throw new StopException(5, "安装文件不完整或已损坏。请重新下载后安装。"); }
            catch (OperationCanceledException) { throw; }
            catch (UnauthorizedAccessException) { throw new StopException(5, "没有写入权限，安装未完成。请更改安装位置后重试。"); }
            catch (Exception) { throw new StopException(5, Unwritable); }
            Committing();
            Step(File.Exists(Path.Combine(target, "Kopu.exe")) ? "正在替换旧版本，保留现有数据" : "正在完成安装");
            Swap();
            if (!update) {
                try { RemoveOldName(); }
                catch (Exception) { RestoreOld(); throw; }
            }
        } catch (Exception) {
            Folder.DeleteAll(staged);
            if (fresh) Folder.DeleteEmpty(target);
            throw;
        }
        Folder.DeleteAll(staged);
        if (!update) {
            // An update changes neither place nor name, and what the owner did with the shortcuts since is theirs.
            Windows_.AddShortcuts(target);
            Register();
        }
        Progress(1);
    }

    public void Register() {
        if (portable) return;
        try { Windows_.Register(target); } catch (Exception) { if (!update) throw new StopException(5, "无法写入系统的程序列表，安装未完成。请重试。"); }
    }

    /// <summary>It was called Lumako before: that program goes, and its chats, keys and settings are used from here on.</summary>
    void RemoveOldName() {
        if (Product.Name != "Kopu") return;
        string before = Windows_.Installed("Lumako", "InstallLocation");
        if (before == "") return;
        string beforeFull;
        try { beforeFull = Path.GetFullPath(before).TrimEnd('\\'); } catch (Exception) { return; }
        if (String.Equals(beforeFull, target, StringComparison.OrdinalIgnoreCase)) {
            // Installed into Lumako's own folder: Swap already moved old files into `old`, and `before\Uninstall.exe` is now Kopu's.
            Folder.Delete(Path.Combine(target, "Lumako.exe"));
            Windows_.Forget("Lumako");
            return;
        }
        string remove = Path.Combine(beforeFull, "Uninstall.exe");
        if (!File.Exists(remove)) return;
        int code = -1;
        try {
            using (Process run = Process.Start(new ProcessStartInfo(remove, "/S _?=" + beforeFull) { UseShellExecute = false })) { run.WaitForExit(); code = run.ExitCode; }
        } catch (Exception) { }
        if (code != 0) throw new StopException(4, "旧版本 Lumako 替换失败。请从系统托盘完全退出 Lumako 后重试。");
        Folder.Delete(remove);
        Folder.DeleteEmpty(beforeFull);
    }

    void Swap() {
        var names = new List<string>();
        foreach (string entry in Directory.GetFileSystemEntries(staged)) {
            string name = Path.GetFileName(entry);
            if (!portable || name != "Uninstall.exe") names.Add(name);
        }
        // Started by Kopu itself, it has up to a minute to close; otherwise only a virus scanner may still hold a file.
        for (int tries = update ? 120 : 10; ; tries--) {
            if (!(update && Folder.Running(target)) && TrySwap(names)) { swapped.AddRange(names); return; }
            if (tries <= 1) throw new StopException(update ? 5 : 4, "旧版本替换失败。请完全退出 " + Product.Name + " 后重试。");
            Thread.Sleep(500);
        }
    }
    bool TrySwap(List<string> names) {
        var undo = new Stack<string[]>();
        try {
            Directory.CreateDirectory(old);
            new DirectoryInfo(old).Attributes |= FileAttributes.Hidden;
            foreach (string name in names) {
                string mine = Path.Combine(staged, name), place = Path.Combine(target, name), aside = Path.Combine(old, name);
                if (Folder.There(place)) { Folder.Move(place, aside); undo.Push(new [] { aside, place }); }
                Folder.Move(mine, place);
                undo.Push(new [] { place, mine });
            }
            return true;
        } catch (Exception) {
            while (undo.Count > 0) {
                string[] step = undo.Pop();
                for (int tries = 0; tries < 20; tries++)
                    try { Folder.Move(step[0], step[1]); break; } catch (Exception) { Thread.Sleep(250); }
            }
            Folder.DeleteEmpty(old);
            return false;
        }
    }

    /// <summary>Puts the replaced version back when the new one fails to start or a post-swap step fails. False when some of it could not be.</summary>
    public bool RestoreOld() {
        if (!Directory.Exists(old) && swapped.Count == 0) return true;
        Directory.CreateDirectory(staged);
        new DirectoryInfo(staged).Attributes |= FileAttributes.Hidden;
        var remaining = new List<string>(swapped);
        for (int tries = 0; tries < 20 && remaining.Count > 0; tries++) {
            for (int i = remaining.Count - 1; i >= 0; i--) {
                string place = Path.Combine(target, remaining[i]), aside = Path.Combine(staged, remaining[i]);
                try { if (Folder.There(place)) Folder.Move(place, aside); remaining.RemoveAt(i); }
                catch (Exception) { }
            }
            if (remaining.Count > 0) Thread.Sleep(250);
        }
        if (Directory.Exists(old)) {
            for (int tries = 0; tries < 20; tries++) {
                string[] entries = Directory.GetFileSystemEntries(old);
                if (entries.Length == 0) break;
                bool done = true;
                foreach (string entry in entries) {
                    string place = Path.Combine(target, Path.GetFileName(entry));
                    try { if (!Folder.There(place)) Folder.Move(entry, place); }
                    catch (Exception) { done = false; }
                }
                if (done) break;
                Thread.Sleep(250);
            }
        }
        Folder.DeleteAll(staged);
        Folder.DeleteEmpty(old);
        return !Directory.Exists(old);
    }

    /// <summary>Takes the replaced version away, after the new one is open: what was installed goes, what somebody added stays.</summary>
    public void RemoveOld() {
        foreach (string left in Directory.GetDirectories(target, ".old-*"))
            try { RemoveOld(left); } catch (Exception) { }
    }
    void RemoveOld(string folder) {
        var known = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "Uninstall.exe" };
        foreach (Entry file in payload.Files) known.Add(file.Path);
        foreach (string file in Product.Before) known.Add(file); // of the NSIS versions, which left no list
        string before = Path.Combine(folder, "Uninstall.exe");
        if (File.Exists(before)) {
            Payload names = null;
            try { names = Payload.Open(before); } catch (Exception) { }
            if (names != null) foreach (Entry file in names.Files) known.Add(file.Path);
        }
        Parallel.ForEach(Folder.Files(folder), file => {
            string whole = Path.Combine(folder, file);
            bool ours = known.Contains(file) ||
                file.StartsWith(@"engine\app\out\", StringComparison.OrdinalIgnoreCase) || // built anew for each version, other names every time
                file.StartsWith(@"engine\app\node_modules\", StringComparison.OrdinalIgnoreCase) ||
                file.StartsWith(@"engine\providers\dsh\node_modules\", StringComparison.OrdinalIgnoreCase);
            if (ours) { Folder.Delete(whole); return; }
            string back = Path.Combine(target, file);
            try {
                if (Folder.There(back)) return;
                Directory.CreateDirectory(Folder.Long(Path.GetDirectoryName(back)));
                File.Move(Folder.Long(whole), Folder.Long(back));
            } catch (Exception) { }
        });
        Folder.DeleteEmpty(folder);
    }
}

sealed class Uninstall {
    readonly string target;
    readonly bool stays; // somebody else takes this very program away
    public Action<double> Progress = delegate { };
    public Uninstall(string target, bool stays) { this.target = target; this.stays = stays; }
    public void Run() {
        if (Folder.Running(target)) throw new StopException(3, Product.Name + " 正在运行。请从系统托盘完全退出后重试。");
        // Exactly what was put there; anything else in the folder is the user's and stays.
        List<Entry> files = Payload.Open(Application.ExecutablePath).Files;
        int done = 0, held = 0;
        Parallel.ForEach(files, file => {
            if (!Folder.Delete(Path.Combine(target, file.Path))) Interlocked.Increment(ref held);
            Progress(Interlocked.Increment(ref done) / (double)files.Count);
        });
        if (held > 0) throw new StopException(3, "文件被占用，卸载未完成。请完全退出 " + Product.Name + " 后重新卸载。");
        var tops = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (Entry file in files) if (file.Path.IndexOf('\\') > 0) tops.Add(file.Path.Substring(0, file.Path.IndexOf('\\')));
        foreach (string top in tops) Folder.DeleteEmpty(Path.Combine(target, top));
        Windows_.Forget();
        if (stays) return;
        Folder.Delete(Path.Combine(target, "Uninstall.exe"));
        try { Directory.Delete(target); } catch (Exception) { }
    }
}

static class Setup {
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int process);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string title);

    static bool silent, update;
    static string folder = "", from = "";
    static int result = 1;

    static void Read(string line) {
        // The first word is the program. The folder is the rest of the line, blanks and all.
        int at = 0;
        if (line.StartsWith("\"")) at = line.IndexOf('"', 1) + 1; else while (at < line.Length && line[at] != ' ') at++;
        string rest = line.Substring(at);
        int cut = rest.IndexOf(" _?=", StringComparison.Ordinal);
        if (cut >= 0) { from = rest.Substring(cut + 4).Trim().Trim('"'); rest = rest.Substring(0, cut); }
        cut = rest.IndexOf(" /D=", StringComparison.Ordinal);
        if (cut >= 0) { folder = rest.Substring(cut + 4).Trim().Trim('"'); rest = rest.Substring(0, cut); }
        foreach (string word in rest.Split(new [] { ' ' }, StringSplitOptions.RemoveEmptyEntries)) {
            if (word == "/S") silent = true;
            if (word == "--updated") update = true;
        }
    }

    static void Unlock(ref Mutex gate) {
        if (gate == null) return;
        try { gate.ReleaseMutex(); } catch (Exception) { }
        gate.Dispose();
        gate = null;
    }

    [STAThread]
    static int Main() {
        Read(Environment.CommandLine);
        string self = Application.ExecutablePath;
        bool uninstaller;
        try { uninstaller = Payload.IsUninstaller(self); } catch (Exception) { return 5; }
        bool first;
        Mutex gate = new Mutex(true, "KopuSetup-" + Product.Name, out first);
        if (!first) {
            gate.Dispose();
            if (!silent && !update) {
                IntPtr open = FindWindow(null, Title(false));
                if (open == IntPtr.Zero) open = FindWindow(null, Title(true));
                if (open != IntPtr.Zero) SetForegroundWindow(open);
            }
            return 6;
        }
        try {
            if (uninstaller) return RunUninstaller(self, ref gate);
            if (update) return Update(self);
            if (folder == "") folder = Windows_.Installed(Product.Name, "InstallLocation");
            if (folder == "") folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\" + Product.Name);
            if (silent) {
                try {
                    Payload payload = Payload.Open(self);
                    if (payload == null || Install.Unfit(folder, payload.Size) != null) return 5;
                    var install = new Install(payload, folder, false);
                    install.Run();
                    install.RemoveOld();
                    return 0;
                } catch (StopException stop) { return stop.Code; } catch (Exception) { return 5; }
            }
            Application.EnableVisualStyles();
            ShowInstaller(self);
            return result;
        } finally {
            Unlock(ref gate);
        }
    }
    static string Title(bool remove) { return Product.Name + (remove ? " 卸载程序" : " 安装程序"); }

    static int Update(string self) {
        try {
            string bin = Environment.GetEnvironmentVariable("LUMA_BIN");
            string target = String.IsNullOrEmpty(bin) ? "" : Path.GetDirectoryName(bin);
            if (String.IsNullOrEmpty(target) || !File.Exists(Path.Combine(target, "Kopu.exe")) || !File.Exists(Path.Combine(target, @"engine\Luma.exe"))) return 5;
            var install = new Install(Payload.Open(self), target, true);
            install.Run();
            string ready = Path.Combine(Path.GetTempPath(), "kopu-ready-" + Guid.NewGuid().ToString("N") + ".txt");
            Folder.Delete(ready);
            Process started = null;
            bool ok = false;
            try {
                var launch = new ProcessStartInfo(Path.Combine(target, "Kopu.exe"), "--updated") { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() };
                launch.EnvironmentVariables["LUMA_UPDATE_READY"] = ready;
                started = Process.Start(launch);
                ok = WaitForStart(started, ready);
            } catch (Exception) { ok = false; }
            Folder.Delete(ready);
            if (ok) {
                if (started != null) started.Dispose();
                install.Register();
                install.RemoveOld();
                return 0;
            }
            StopTarget(target, started);
            if (started != null) started.Dispose();
            if (!install.RestoreOld()) {
                MessageBox.Show("更新未完成，程序无法启动。请重新下载并运行安装程序，对话和设置不受影响。", Product.Name);
                return 4;
            }
            try { Process.Start(new ProcessStartInfo(Path.Combine(target, "Kopu.exe"), "--updated") { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() }).Dispose(); } catch (Exception) { }
            return 4;
        } catch (Exception) { return 5; }
    }

    static bool HasWindow(string target) {
        string engine = Path.Combine(target, @"engine\Luma.exe");
        foreach (Process process in Process.GetProcessesByName("Luma"))
            using (process)
                try {
                    if (process.MainWindowHandle != IntPtr.Zero && String.Equals(process.MainModule.FileName, engine, StringComparison.OrdinalIgnoreCase)) return true;
                } catch (Exception) { }
        return false;
    }

    /// <summary>Only its own word counts: a window may as well be the one that says it could not start.</summary>
    static bool WaitForStart(Process started, string ready) {
        for (var clock = Stopwatch.StartNew(); clock.ElapsedMilliseconds < 60000 && !started.HasExited; Thread.Sleep(150))
            if (File.Exists(ready)) return true;
        return File.Exists(ready);
    }

    static void StopTarget(string target, Process started) {
        try { if (started != null && !started.HasExited) started.Kill(); } catch (Exception) { }
        string kopu = Path.Combine(target, "Kopu.exe"), engine = Path.Combine(target, @"engine\Luma.exe");
        foreach (string name in new [] { "Luma", "Kopu" })
            foreach (Process process in Process.GetProcessesByName(name))
                using (process)
                    try {
                        string file = process.MainModule.FileName;
                        if (String.Equals(file, engine, StringComparison.OrdinalIgnoreCase) || String.Equals(file, kopu, StringComparison.OrdinalIgnoreCase))
                            process.Kill();
                    } catch (Exception) { }
        for (int tries = 0; tries < 20 && Folder.Running(target); tries++) Thread.Sleep(250);
    }

    static void ShowInstaller(string self) {
        var window = new Shell(Title(false)) { Place = folder };
        Payload payload = null;
        Install install = null;
        bool damaged = false, working = false;
        string before = Windows_.Installed(Product.Name, "DisplayVersion");
        string kept = folder;
        Action start = null;
        Action first = () => window.Show(Page.Start, new Words {
            Title = "安装 " + Product.Name, Sub = "版本 " + Product.Version, Main = "安装",
            Note = before != "" && before != Product.Version ? "将替换已安装的版本 " + before : ""
        });
        Action<string> failed = words => { working = false; window.Show(Page.Failed, new Words { Title = "安装未完成", Sub = words, Main = "重试", Small = "关闭" }); };
        Action check = () => {
            if (window.Current != Page.Place || payload == null) return;
            string unfit = Install.Unfit(window.Place, payload.Size);
            window.CanGo = unfit == null;
            window.Say("Kopu 将安装到以下文件夹", unfit ?? "需要 " + Install.Size(payload.Size) + "，可用 " + Install.Size(Folder.Free(window.Place)));
        };
        start = () => {
            if (damaged) { failed("安装文件不完整或已损坏。请重新下载后安装。"); return; }
            string target = window.Place.Trim();
            working = true;
            window.Show(Page.Working, new Words { Title = "正在安装", Sub = "请稍候，完成后将自动打开 " + Product.Name, Note = "正在准备", Small = "取消" });
            new Thread(() => {
                try {
                    // The button may be quicker than the list of files.
                    if (payload == null) payload = Payload.Open(self);
                    if (payload == null) throw new DamagedException();
                    string unfit = Install.Unfit(target, payload.Size);
                    if (unfit != null) throw new StopException(5, unfit);
                    install = new Install(payload, target, false) {
                        Progress = window.Progress,
                        Step = words => window.BeginInvoke((Action)(() => window.Say(null, words))),
                        Committing = () => window.Invoke((Action)window.Committing)
                    };
                    install.Run();
                    result = 0;
                    window.BeginInvoke((Action)(() => { working = false; window.Show(Page.Done, new Words { Title = "安装完成", Sub = "正在打开 " + Product.Name }); }));
                    AllowSetForegroundWindow(-1);
                    Process.Start(new ProcessStartInfo(Path.Combine(target, "Kopu.exe")) { UseShellExecute = false, WorkingDirectory = target }).Dispose();
                    WaitForWindow(target);
                    window.BeginInvoke((Action)window.Close);
                } catch (OperationCanceledException) { result = 1; window.BeginInvoke((Action)(() => { working = false; first(); })); }
                catch (DamagedException) { result = 5; window.BeginInvoke((Action)(() => failed("安装文件不完整或已损坏。请重新下载后安装。"))); }
                catch (StopException stop) { result = stop.Code; window.BeginInvoke((Action)(() => failed(stop.Message))); }
                catch (Exception) {
                    if (result == 0) { window.BeginInvoke((Action)window.Close); return; } // installed; only opening it did not work
                    result = 5;
                    window.BeginInvoke((Action)(() => failed("文件写入失败，安装未完成。请检查磁盘空间后重试。")));
                }
            }) { IsBackground = false }.Start();
        };
        window.MainPressed += () => { if (window.Current == Page.Place) { kept = window.Place = window.Place.Trim(); first(); } else start(); };
        window.SmallPressed += () => { if (window.Current == Page.Working) { if (install != null) install.Stop(); } else window.Close(); };
        window.ChangePressed += () => {
            kept = window.Place;
            window.Show(Page.Place, new Words { Title = "更改安装位置", Sub = "Kopu 将安装到以下文件夹", Main = "确定" });
            check();
        };
        window.BackPressed += () => { window.Place = kept; first(); };
        window.PlaceEdited += check;
        window.BrowsePressed += () => {
            string picked = Windows_.PickFolder(window.Handle, window.Place);
            if (picked == null) return;
            if (!File.Exists(Path.Combine(picked, "Kopu.exe")) && !String.Equals(Path.GetFileName(picked), Product.Name, StringComparison.OrdinalIgnoreCase)) picked = Path.Combine(picked, Product.Name);
            window.Place = picked;
        };
        window.FormClosing += (sender, e) => {
            if (!working) return;
            // Closing it halfway is calling it off; that is done as soon as what was written is gone again.
            e.Cancel = true;
            if (window.MayClose && install != null) install.Stop();
        };
        window.Shown += delegate {
            new Thread(() => {
                try { payload = Payload.Open(self); damaged = payload == null; } catch (Exception) { damaged = true; }
                try { window.BeginInvoke(check); } catch (Exception) { }
            }) { IsBackground = true }.Start();
        };
        first();
        Application.Run(window);
        if (result == 0 && install != null) install.RemoveOld();
    }

    /// <summary>「正在打开」 stands until it has opened.</summary>
    static void WaitForWindow(string target) {
        for (var clock = Stopwatch.StartNew(); clock.ElapsedMilliseconds < 20000; Thread.Sleep(150))
            if (clock.ElapsedMilliseconds > 900 && HasWindow(target)) return;
    }

    static int RunUninstaller(string self, ref Mutex gate) {
        bool stays = from != "" && String.Equals(Path.GetFullPath(from).TrimEnd('\\'), Path.GetDirectoryName(self), StringComparison.OrdinalIgnoreCase);
        if (from == "") {
            // It can not take itself away while it runs, so a copy does the work.
            string temp = Path.Combine(Path.GetTempPath(), "Kopu-Uninstall-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            try {
                foreach (string left in Directory.GetDirectories(Path.GetTempPath(), "Kopu-Uninstall-*")) { Folder.Delete(Path.Combine(left, "Uninstall.exe")); Folder.DeleteEmpty(left); }
                Directory.CreateDirectory(temp);
                string copy = Path.Combine(temp, "Uninstall.exe");
                File.Copy(self, copy);
                Unlock(ref gate);
                Process.Start(new ProcessStartInfo(copy, (silent ? "/S " : "") + "_?=" + Path.GetDirectoryName(self)) { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() }).Dispose();
                return 0;
            } catch (Exception) { return 5; }
        }
        string target = Path.GetFullPath(from).TrimEnd('\\');
        var work = new Uninstall(target, stays);
        if (silent) {
            try { work.Run(); return 0; } catch (StopException stop) { return stop.Code; } catch (Exception) { return 5; }
        }
        Application.EnableVisualStyles();
        var window = new Shell(Title(true));
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Lumako\Data");
        bool working = false;
        Action start = () => {
            working = true;
            window.Show(Page.Working, new Words { Title = "正在卸载", Sub = "请稍候", Note = "正在移除文件" });
            window.Committing();
            new Thread(() => {
                try {
                    work.Progress = window.Progress;
                    work.Run();
                    result = 0;
                    window.BeginInvoke((Action)(() => { working = false; window.Show(Page.Done, new Words { Title = "卸载完成", Sub = "对话、密钥和设置已保留", Main = "完成" }); }));
                } catch (Exception error) {
                    var stop = error as StopException;
                    result = stop == null ? 5 : stop.Code;
                    window.BeginInvoke((Action)(() => { working = false; window.Show(Page.Failed, new Words { Title = "卸载未完成", Sub = stop == null ? "部分文件无法移除。请重试。" : stop.Message, Main = "重试", Small = "关闭" }); }));
                }
            }).Start();
        };
        window.MainPressed += () => { if (window.Current == Page.Done) window.Close(); else start(); };
        window.SmallPressed += window.Close;
        window.FormClosing += (sender, e) => { if (working) e.Cancel = true; };
        window.Show(Page.Start, new Words { Title = "卸载 " + Product.Name, Sub = "仅卸载程序。对话、密钥和设置将保留在：\n" + data + "\n如不再需要，可手动删除此文件夹。", Main = "卸载", Small = "取消" });
        Application.Run(window);
        return result;
    }
}
