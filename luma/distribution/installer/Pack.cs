// Pack.exe <program> <folder> <Uninstall.exe> <Setup.exe>: makes the last two out of the first two (see Payload.cs).
using System;
static class Pack {
    static int Main(string[] args) {
        try {
            Payload.WriteUninstaller(args[0], args[1], args[2]);
            Payload.Write(args[0], args[1], args[2], args[3]);
            return 0;
        } catch (Exception error) { Console.Error.WriteLine(error); return 1; }
    }
}
