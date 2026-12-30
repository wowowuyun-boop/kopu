// The files inside Setup.exe. They follow the program itself as blocks packed by Windows' own Compression API (cabinet.dll,
// LZMS, in every Windows since 8), so several can be unpacked at once and nothing has to be shipped to do it.
//   program | blocks | index | footer (where the index is, magic)
// All files form one long stream cut into blocks; the index says where each file starts. Equal files are kept once.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.ExceptionServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

// Without it .NET keeps to the path rules of 2010: no more than 260 letters.
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.6.2")]

sealed class Entry { public string Path; public long Start, Length; }
sealed class Block { public long At; public int Packed, Raw; public byte[] Hash; }
sealed class DamagedException : Exception { }

static class Cabinet {
    const uint Lzms = 5;
    const int BlockSizeSetting = 1, TooSmall = 122;
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool CreateCompressor(uint kind, IntPtr memory, out IntPtr handle);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool SetCompressorInformation(IntPtr handle, int setting, ref uint value, IntPtr size);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool Compress(IntPtr handle, byte[] data, IntPtr size, byte[] to, IntPtr room, out IntPtr used);
    [DllImport("cabinet.dll")] static extern bool CloseCompressor(IntPtr handle);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool CreateDecompressor(uint kind, IntPtr memory, out IntPtr handle);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool Decompress(IntPtr handle, byte[] data, IntPtr size, byte[] to, IntPtr room, out IntPtr used);
    [DllImport("cabinet.dll")] static extern bool CloseDecompressor(IntPtr handle);

    /// <summary>What does not get smaller is kept as it is: Packed == Raw says so.</summary>
    public static byte[] Pack(byte[] data, int size) {
        IntPtr handle, used;
        if (!CreateCompressor(Lzms, IntPtr.Zero, out handle)) throw new IOException("CreateCompressor " + Marshal.GetLastWin32Error());
        try {
            uint whole = (uint)Math.Max(size, 1 << 20);
            if (!SetCompressorInformation(handle, BlockSizeSetting, ref whole, (IntPtr)4)) throw new IOException("SetCompressorInformation " + Marshal.GetLastWin32Error());
            var room = new byte[size];
            if (Compress(handle, data, (IntPtr)size, room, (IntPtr)size, out used)) {
                if ((long)used < size) { Array.Resize(ref room, (int)used); return room; }
            } else if (Marshal.GetLastWin32Error() != TooSmall) throw new IOException("Compress " + Marshal.GetLastWin32Error());
            Buffer.BlockCopy(data, 0, room, 0, size);
            return room;
        } finally { CloseCompressor(handle); }
    }
    public static void Unpack(byte[] data, int size, byte[] to, int raw) {
        if (size == raw) { Buffer.BlockCopy(data, 0, to, 0, raw); return; }
        IntPtr handle, used;
        if (!CreateDecompressor(Lzms, IntPtr.Zero, out handle)) throw new IOException("CreateDecompressor " + Marshal.GetLastWin32Error());
        try {
            if (!Decompress(handle, data, (IntPtr)size, to, (IntPtr)raw, out used) || (long)used != raw) throw new DamagedException();
        } finally { CloseDecompressor(handle); }
    }
}

sealed class Payload {
    const long Magic = 0x3130504B55504F4B, NamesOnly = 0x3130554B55504F4B; // "KOPUKP01", "KOPUKU01"
    public const int BlockSize = 16 << 20;
    public readonly List<Entry> Files = new List<Entry>();
    public readonly List<Block> Blocks = new List<Block>();
    public long Size; // on disk, once unpacked
    readonly string source;
    volatile bool stopped;
    Payload(string file) { source = file; }
    public void Stop() { stopped = true; }

    /// <summary>The uninstaller is the same program with nothing behind it but the names of what was installed.</summary>
    public static bool IsUninstaller(string file) {
        using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete)) {
            if (stream.Length < 8) return false;
            stream.Position = stream.Length - 8;
            return new BinaryReader(stream).ReadInt64() == NamesOnly;
        }
    }
    /// <summary>Null when there is nothing behind the program.</summary>
    public static Payload Open(string file) {
        using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete)) {
            var reader = new BinaryReader(stream);
            if (stream.Length < 24) return null;
            stream.Position = stream.Length - 24;
            long at = reader.ReadInt64();
            int packed = reader.ReadInt32(), raw = reader.ReadInt32();
            long kind = reader.ReadInt64();
            if (kind != Magic && kind != NamesOnly) return null;
            if (at < 0 || packed < 0 || raw < 0 || at + packed + 24 != stream.Length) throw new DamagedException();
            stream.Position = at;
            byte[] data = reader.ReadBytes(packed), index = new byte[raw];
            Cabinet.Unpack(data, packed, index, raw);
            var payload = new Payload(file);
            using (var from = new BinaryReader(new MemoryStream(index), Encoding.UTF8)) {
                for (int n = from.ReadInt32(); n > 0; n--)
                    payload.Blocks.Add(new Block { At = from.ReadInt64(), Packed = from.ReadInt32(), Raw = from.ReadInt32(), Hash = from.ReadBytes(32) });
                for (int n = from.ReadInt32(); n > 0; n--) {
                    var entry = new Entry { Path = from.ReadString(), Start = from.ReadInt64(), Length = from.ReadInt64() };
                    if (entry.Path.Contains("..") || Path.IsPathRooted(entry.Path)) throw new DamagedException();
                    payload.Files.Add(entry);
                    payload.Size += entry.Length;
                }
            }
            return payload;
        }
    }

    static string Long(string path) { return path.StartsWith(@"\\") ? path : @"\\?\" + path; }

    /// <summary>Unpacks everything into a folder. `progress` gets the bytes written so far, from any thread.</summary>
    public void Extract(string folder, Action<long> progress) {
        folder = Path.GetFullPath(folder);
        var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (Entry file in Files) {
            string dir = Path.GetDirectoryName(Path.Combine(folder, file.Path));
            if (folders.Add(dir)) Directory.CreateDirectory(Long(dir));
        }
        var inBlock = new List<Entry>[Blocks.Count];
        for (int i = 0; i < inBlock.Length; i++) inBlock[i] = new List<Entry>();
        foreach (Entry file in Files) {
            // One that lies in several blocks is made at its full size first, each block then fills in its part.
            int first = (int)(file.Start / BlockSize), last = (int)((file.Start + Math.Max(file.Length, 1) - 1) / BlockSize);
            if (file.Length == 0 || last > first)
                using (var made = new FileStream(Long(Path.Combine(folder, file.Path)), FileMode.Create, FileAccess.Write)) made.SetLength(file.Length);
            if (file.Length > 0) for (int i = first; i <= last; i++) inBlock[i].Add(file);
        }
        stopped = false;
        int next = -1;
        long written = 0;
        Exception failed = null;
        ThreadStart work = delegate {
            try {
                byte[] packed = new byte[0], raw = new byte[BlockSize];
                using (var stream = new FileStream(source, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete, 1))
                using (var hash = new SHA256Cng())
                    for (int i; failed == null && (i = Interlocked.Increment(ref next)) < Blocks.Count;) {
                        Block block = Blocks[i];
                        if (packed.Length < block.Packed) packed = new byte[block.Packed];
                        stream.Position = block.At;
                        for (int have = 0, got; have < block.Packed; have += got)
                            if ((got = stream.Read(packed, have, block.Packed - have)) == 0) throw new DamagedException();
                        byte[] real = hash.ComputeHash(packed, 0, block.Packed);
                        for (int b = 0; b < 32; b++) if (real[b] != block.Hash[b]) throw new DamagedException();
                        Cabinet.Unpack(packed, block.Packed, raw, block.Raw);
                        long start = (long)i * BlockSize;
                        foreach (Entry file in inBlock[i]) {
                            if (failed != null) return;
                            if (stopped) throw new OperationCanceledException();
                            long from = Math.Max(file.Start, start), to = Math.Min(file.Start + file.Length, start + block.Raw);
                            bool part = to - from != file.Length;
                            using (var target = new FileStream(Long(Path.Combine(folder, file.Path)), part ? FileMode.Open : FileMode.Create, FileAccess.Write, part ? FileShare.ReadWrite : FileShare.Read, 1)) {
                                if (part) target.Position = from - file.Start;
                                target.Write(raw, (int)(from - start), (int)(to - from));
                            }
                            long now = Interlocked.Add(ref written, to - from);
                            if (progress != null) progress(now);
                        }
                    }
            } catch (Exception error) { Interlocked.CompareExchange(ref failed, error, null); }
        };
        var threads = new Thread[Math.Max(2, Math.Min(8, Environment.ProcessorCount))];
        for (int i = 0; i < threads.Length; i++) { threads[i] = new Thread(work) { IsBackground = true }; threads[i].Start(); }
        foreach (Thread thread in threads) thread.Join();
        if (failed != null) ExceptionDispatchInfo.Capture(failed).Throw();
    }

    /// <summary>Uninstall.exe = program + the names of everything in `folder`.</summary>
    public static void WriteUninstaller(string program, string folder, string to) {
        folder = Path.GetFullPath(folder).TrimEnd('\\');
        var files = new List<Entry>();
        foreach (string name in Directory.GetFiles(folder, "*", SearchOption.AllDirectories)) files.Add(new Entry { Path = name.Substring(folder.Length + 1) });
        using (var output = new BinaryWriter(new FileStream(to, FileMode.Create))) {
            output.Write(File.ReadAllBytes(program));
            End(output, new Block[0], files, NamesOnly);
        }
    }
    static void End(BinaryWriter output, Block[] blocks, List<Entry> files, long kind) {
        var index = new MemoryStream();
        var list = new BinaryWriter(index, Encoding.UTF8);
        list.Write(blocks.Length);
        foreach (Block block in blocks) { list.Write(block.At); list.Write(block.Packed); list.Write(block.Raw); list.Write(block.Hash); }
        list.Write(files.Count);
        foreach (Entry file in files) { list.Write(file.Path); list.Write(file.Start); list.Write(file.Length); }
        byte[] whole = index.ToArray(), small = Cabinet.Pack(whole, whole.Length);
        output.Flush();
        long where = output.BaseStream.Position;
        output.Write(small);
        output.Write(where); output.Write(small.Length); output.Write(whole.Length); output.Write(kind);
    }

    /// <summary>Setup.exe = program + everything in `folder` + the uninstaller.</summary>
    public static void Write(string program, string folder, string uninstaller, string to) {
        folder = Path.GetFullPath(folder).TrimEnd('\\');
        var names = new List<string>(Directory.GetFiles(folder, "*", SearchOption.AllDirectories)) { uninstaller };
        // Like next to like packs smaller.
        names.Sort((a, b) => {
            int kind = String.CompareOrdinal(Path.GetExtension(a).ToLowerInvariant(), Path.GetExtension(b).ToLowerInvariant());
            return kind != 0 ? kind : String.CompareOrdinal(a, b);
        });
        var files = new List<Entry>();
        var parts = new List<string>(); // the files the stream is made of, in order
        var known = new Dictionary<string, long>();
        long end = 0;
        var marks = new string[names.Count];
        Parallel.For(0, marks.Length, i => {
            using (var hash = new SHA256Cng())
            using (var stream = File.OpenRead(names[i])) marks[i] = Convert.ToBase64String(hash.ComputeHash(stream));
        });
            for (int i = 0; i < marks.Length; i++) {
                string name = names[i], mark = marks[i];
                long length = new FileInfo(name).Length, start;
                if (length == 0) start = 0;
                else if (!known.TryGetValue(mark, out start)) { known[mark] = start = end; end += length; parts.Add(name); }
                files.Add(new Entry { Path = name == uninstaller ? "Uninstall.exe" : name.Substring(folder.Length + 1), Start = start, Length = length });
            }
        int count = (int)((end + BlockSize - 1) / BlockSize);
        var blocks = new Block[count];
        var ready = new byte[count][];
        int atOnce = Math.Min(6, Environment.ProcessorCount); // each takes a good deal of memory
        var room = new Semaphore(atOnce, atOnce);
        var threads = new List<Thread>();
        Exception failed = null;
        Action<int, byte[], int> pack = (i, data, size) => {
            room.WaitOne();
            var thread = new Thread(() => {
                try {
                    byte[] packed = Cabinet.Pack(data, size);
                    using (var hash = new SHA256Cng()) blocks[i] = new Block { Packed = packed.Length, Raw = size, Hash = hash.ComputeHash(packed) };
                    ready[i] = packed;
                } catch (Exception error) { failed = error; } finally { room.Release(); }
            });
            threads.Add(thread);
            thread.Start();
        };
        var buffer = new byte[BlockSize];
        int have = 0, at = 0;
        foreach (string name in parts)
            using (var stream = File.OpenRead(name))
                for (int got; (got = stream.Read(buffer, have, BlockSize - have)) > 0;)
                    if ((have += got) == BlockSize) { pack(at++, buffer, have); buffer = new byte[BlockSize]; have = 0; }
        if (have > 0) pack(at++, buffer, have);
        foreach (Thread thread in threads) thread.Join();
        if (failed != null) throw failed;
        if (at != count) throw new IOException("Files changed while they were being packed");
        using (var output = new BinaryWriter(new FileStream(to, FileMode.Create))) {
            output.Write(File.ReadAllBytes(program));
            for (int i = 0; i < count; i++) { blocks[i].At = output.BaseStream.Position; output.Write(ready[i]); }
            End(output, blocks, files, Magic);
        }
    }
}
