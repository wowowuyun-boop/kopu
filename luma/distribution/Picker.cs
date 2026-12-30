// The window that picks files and folders, apart from Kopu itself: Kopu runs with private folders in place of the owner's,
// and Windows would look there for 「桌面」 and 「文档」. Here they are the owner's own.
// Picker.exe files|folders one|many <owner window> <title> <start folder> <filter>; picked paths come out one a line, UTF-8.
using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

static class Picker {
    const BindingFlags Inner = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
    const uint PickFolders = 0x20, FileSystemOnly = 0x40;
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    sealed class Owner : IWin32Window { public IntPtr Handle { get; set; } }

    static bool Folders(OpenFileDialog dialog, IntPtr owner) {
        // .NET Framework has the folder window of Windows inside its file window, but no public way to ask for it.
        Type files = typeof(FileDialog), native = files.Assembly.GetType("System.Windows.Forms.FileDialogNative+IFileDialog", true);
        object window = typeof(OpenFileDialog).GetMethod("CreateVistaDialog", Inner).Invoke(dialog, null);
        typeof(OpenFileDialog).GetMethod("OnBeforeVistaDialog", Inner).Invoke(dialog, new [] { window });
        uint options = Convert.ToUInt32(files.GetMethod("GetOptions", Inner).Invoke(dialog, null)) | PickFolders | FileSystemOnly;
        MethodInfo set = native.GetMethod("SetOptions");
        set.Invoke(window, new [] { Enum.ToObject(set.GetParameters()[0].ParameterType, options) });
        object events = Activator.CreateInstance(files.GetNestedType("VistaDialogEvents", BindingFlags.NonPublic), Inner, null, new object[] { dialog }, null);
        object[] advise = { events, 0u };
        native.GetMethod("Advise").Invoke(window, advise);
        try { return (int)native.GetMethod("Show").Invoke(window, new object[] { owner }) == 0; }
        finally { native.GetMethod("Unadvise").Invoke(window, new [] { advise[1] }); }
    }

    [STAThread]
    static int Main(string[] args) {
        try {
            // Before anything of the shell is loaded, which reads them.
            using (RegistryKey signedIn = Registry.CurrentUser.OpenSubKey("Volatile Environment"))
                foreach (string name in new [] { "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA" }) {
                    string value = signedIn == null ? null : signedIn.GetValue(name) as string;
                    if (!String.IsNullOrEmpty(value)) Environment.SetEnvironmentVariable(name, value);
                }
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            var owner = new Owner { Handle = new IntPtr(Int64.Parse(args[2])) };
            using (var dialog = new OpenFileDialog { Multiselect = args[1] == "many", RestoreDirectory = true, DereferenceLinks = true }) {
                if (args[3] != "") dialog.Title = args[3];
                if (Directory.Exists(args[4])) dialog.InitialDirectory = args[4];
                bool picked;
                if (args[0] == "folders") {
                    dialog.CheckFileExists = false;
                    picked = Folders(dialog, owner.Handle);
                } else {
                    if (args[5] != "") dialog.Filter = args[5];
                    picked = dialog.ShowDialog(owner) == DialogResult.OK;
                }
                using (var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)))
                    foreach (string path in picked ? dialog.FileNames : new string[0]) output.Write(path + "\n");
            }
            return 0;
        } catch (Exception) { return 1; }
    }
}
