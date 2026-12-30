// The one window of the installer and the uninstaller. It only shows and asks; Setup.cs does the work.
// Everything is laid out in units of 1/96 inch and drawn at the screen's own scale. Colours and sizes follow the first-run
// window of the program itself (src/renderer/src/luma/first-run) and the brand rules: gold only in the logo.
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

static class Look {
    public static bool Dark = IsDark();
    public static void Refresh() { Dark = IsDark(); }
    public static Color Shell { get { return Dark ? Hex(0x1A1B1D) : Hex(0xF8F7F3); } }
    public static Color Page { get { return Dark ? Hex(0x242528) : Hex(0xFFFFFF); } }
    public static Color Ink { get { return Dark ? Hex(0xF1F1EF) : Hex(0x242424); } }
    public static Color Quiet { get { return Dark ? Hex(0xABADB2) : Hex(0x5E6063); } }
    public static Color Line { get { return Dark ? Hex(0x3A3C41) : Hex(0xE3E3E1); } }
    public static Color Edge { get { return Dark ? Hex(0x45474C) : Hex(0xDCDCDA); } }
    public static Color Soft { get { return Dark ? Hex(0x2E3034) : Hex(0xF3F3F2); } }
    public static Color Track { get { return Dark ? Hex(0x3A3C41) : Hex(0xE9E9E7); } }
    public static Color Act { get { return Dark ? Hex(0xF1F1EF) : Hex(0x242424); } }
    public static Color ActHover { get { return Dark ? Hex(0xDCDCD9) : Hex(0x3A3A3A); } }
    public static Color OnAct { get { return Dark ? Hex(0x17181A) : Hex(0xFFFFFF); } }
    public static Color Bad { get { return Dark ? Hex(0xFF9A92) : Hex(0xB3261E); } }
    public static readonly Color Gold = Hex(0xEBC344);
    static Color Hex(int rgb) { return Color.FromArgb(255, rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255); }
    static bool IsDark() {
        try {
            return Equals(Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1), 0);
        } catch (Exception) { return false; }
    }
    public static GraphicsPath Round(RectangleF box, float radius) {
        var path = new GraphicsPath();
        float d = Math.Min(radius * 2, Math.Min(box.Width, box.Height));
        if (d <= 0) { path.AddRectangle(box); return path; }
        path.AddArc(box.X, box.Y, d, d, 180, 90);
        path.AddArc(box.Right - d, box.Y, d, d, 270, 90);
        path.AddArc(box.Right - d, box.Bottom - d, d, d, 0, 90);
        path.AddArc(box.X, box.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }
    /// <summary>Leaves out the middle of a path that is too long. Windows' own way of it cuts the end when little is missing.</summary>
    public static string Shorten(Graphics g, string path, Font font, int width) {
        const TextFormatFlags plain = TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix;
        string text = path;
        for (int cut = 1; cut < path.Length && TextRenderer.MeasureText(g, text, font, new Size(int.MaxValue, 99), plain).Width > width; cut++) {
            int from = Math.Max(0, Math.Min(path.Length / 2 + 4, path.Length - 6) - cut); // the start gives way first
            text = path.Substring(0, from) + "…" + path.Substring(Math.Min(path.Length, from + cut));
        }
        return text;
    }
    public static void Fill(Graphics g, RectangleF box, float radius, Color color) {
        using (GraphicsPath path = Round(box, radius)) using (var brush = new SolidBrush(color)) g.FillPath(brush, path);
    }
    /// <summary>The horizontal logo (标志-矢量/横版): the same numbers as in the SVG, 640 by 196.</summary>
    public static void Logo(Graphics g, RectangleF box) {
        GraphicsState before = g.Save();
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        float s = box.Width / 640;
        g.TranslateTransform(box.X, box.Y);
        g.ScaleTransform(s, s);
        GraphicsState logo = g.Save();
        g.TranslateTransform(-37, -53);
        g.ScaleTransform(1.02f, 1.02f);
        using (var gold = new SolidBrush(Gold))
        using (var path = new GraphicsPath()) {
            path.AddArc(40.75f, 58.75f, 158.5f, 158.5f, 269.1f, -268.2f);
            path.AddArc(108.2f, 34.3f, 115.5f, 115.5f, 54.8f, 160.4f);
            path.CloseFigure();
            g.FillPath(gold, path);
            g.FillEllipse(gold, 141.46f, 64.54f, 47, 47);
        }
        g.Restore(logo);
        g.TranslateTransform(200, -10);
        g.ScaleTransform(.94f, .94f);
        using (var pen = new Pen(Ink, 25)) {
            g.DrawLine(pen, 18, 14, 18, 170);
            g.DrawLine(pen, 243, 60, 243, 220);
            using (var u = new GraphicsPath()) {
                u.AddLine(364, 60, 364, 121.5f);
                u.AddArc(364, 84.5f, 74, 74, 180, -180);
                u.AddLine(438, 121.5f, 438, 60);
                g.DrawPath(pen, u);
            }
            g.DrawLine(pen, 438, 60, 438, 170);
            g.DrawEllipse(pen, 117.5f, 72.5f, 85, 85);
            g.DrawEllipse(pen, 243.5f, 72.5f, 85, 85);
            g.SetClip(new RectangleF(0, 60, 130, 110), CombineMode.Intersect);
            g.DrawLine(pen, 100, 46, 22, 126);
            g.DrawLine(pen, 46, 98, 98, 184);
        }
        g.Restore(before);
    }
}

enum KeyLook { Main, Plain, Small, Back, Minimize, Close }

/// <summary>A button. Its own class because the ones Windows draws can be neither round nor dark.</summary>
sealed class Key : Button {
    readonly KeyLook look;
    bool over, down;
    public float Scaling = 1;
    /// <summary>Whoever goes by Tab is shown where they are; who uses the mouse is not.</summary>
    public static bool Tabbing;
    public Key(KeyLook look, string text) {
        this.look = look;
        Text = text;
        AccessibleName = text;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.SupportsTransparentBackColor, true);
        BackColor = Color.Transparent;
        TabStop = look != KeyLook.Minimize && look != KeyLook.Close;
    }
    protected override void OnMouseEnter(EventArgs e) { over = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { over = down = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseDown(MouseEventArgs e) { down = true; Invalidate(); base.OnMouseDown(e); }
    protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
    protected override void OnPaint(PaintEventArgs e) {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        InvokePaintBackground(this, e);
        var box = new RectangleF(0, 0, Width, Height);
        float s = Scaling;
        Color text = Look.Ink;
        if (look == KeyLook.Main) {
            text = Enabled ? Look.OnAct : Look.Quiet;
            Look.Fill(g, box, 12 * s, !Enabled ? Look.Track : over ? Look.ActHover : Look.Act);
        } else if (look == KeyLook.Plain) {
            Look.Fill(g, box, 9 * s, over ? Look.Edge : Look.Track);
        } else if (look == KeyLook.Close) {
            if (over) { using (var red = new SolidBrush(Color.FromArgb(196, 43, 28))) g.FillRectangle(red, box); text = Color.White; } else text = Look.Quiet;
        } else {
            if (over) Look.Fill(g, box, look == KeyLook.Minimize ? 0 : 10 * s, Color.FromArgb(18, Look.Ink));
            text = over ? Look.Ink : Look.Quiet;
        }
        if (Focused && Tabbing)
            using (GraphicsPath ring = Look.Round(new RectangleF(1 * s, 1 * s, Width - 2 * s, Height - 2 * s), 11 * s))
            using (var pen = new Pen(look == KeyLook.Main ? Look.Quiet : Look.Ink, 2 * s)) g.DrawPath(pen, ring);
        float x = Width / 2f, y = Height / 2f, a = 5 * s;
        g.PixelOffsetMode = PixelOffsetMode.Default;
        using (var pen = new Pen(text, Math.Max(1, look == KeyLook.Back ? 1.7f * s : 1 * s))) {
            if (look == KeyLook.Close) { g.DrawLine(pen, x - a, y - a, x + a, y + a); g.DrawLine(pen, x - a, y + a, x + a, y - a); return; }
            if (look == KeyLook.Minimize) { g.SmoothingMode = SmoothingMode.None; g.DrawLine(pen, x - a, y, x + a, y); return; }
            if (look == KeyLook.Back) {
                pen.StartCap = pen.EndCap = LineCap.Round; pen.LineJoin = LineJoin.Round;
                g.DrawLines(pen, new [] { new PointF(x + 2.5f * s, y - a), new PointF(x - 2.5f * s, y), new PointF(x + 2.5f * s, y + a) });
                return;
            }
        }
        using (Font font = Shell.Letters(look == KeyLook.Main ? 15 : 14, look == KeyLook.Main, s))
            TextRenderer.DrawText(g, Text, font, new Rectangle(0, down ? 1 : 0, Width, Height), text,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
    }
}

/// <summary>Stands in for the path while it is not being typed in, and leaves out its middle rather than its end.</summary>
sealed class Short : Control {
    readonly TextBox of;
    public Short(TextBox of) {
        this.of = of;
        AccessibleName = of.AccessibleName;
        Cursor = Cursors.IBeam;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        of.TextChanged += delegate { Invalidate(); };
        of.LostFocus += delegate { if (of.Visible) { Visible = true; of.Visible = false; } };
    }
    void Edit() { of.Visible = true; of.Focus(); of.SelectAll(); Visible = false; }
    protected override void OnGotFocus(EventArgs e) { if (Key.Tabbing) Edit(); }
    protected override void OnMouseDown(MouseEventArgs e) { Edit(); }
    protected override void OnPaint(PaintEventArgs e) {
        e.Graphics.Clear(Look.Soft);
        TextRenderer.DrawText(e.Graphics, Look.Shorten(e.Graphics, of.Text, of.Font, Width), of.Font, ClientRectangle, Look.Ink,
            TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
    }
}

enum Page { Start, Place, Working, Done, Failed }

/// <summary>What a page says. Empty lines and buttons are left out.</summary>
sealed class Words {
    public string Title = "", Sub = "", Note = "", Main = "", Small = "";
}

class Shell : Form {
    const int Wide = 440, High = 468, Top_ = 184;
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr window, int message, IntPtr w, IntPtr l);

    public static Font Letters(float size, bool bold, float scale) {
        return new Font("Microsoft YaHei UI", size * scale, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);
    }

    float scale = 1;
    Page page;
    Words words = new Words();
    double target, shown; // how far, 0 to 1; what is drawn runs after what is so
    readonly Timer clock = new Timer { Interval = 15 };
    readonly Key main = new Key(KeyLook.Main, ""), small = new Key(KeyLook.Small, ""), change = new Key(KeyLook.Small, "更改位置"),
        browse = new Key(KeyLook.Plain, "浏览"), back = new Key(KeyLook.Back, ""), shrink = new Key(KeyLook.Minimize, ""), close = new Key(KeyLook.Close, "");
    readonly TextBox place = new TextBox { BorderStyle = BorderStyle.None, AccessibleName = "安装位置" };
    readonly Short shorted;

    public event Action MainPressed = delegate { }, SmallPressed = delegate { }, ChangePressed = delegate { }, BrowsePressed = delegate { }, BackPressed = delegate { }, PlaceEdited = delegate { };
    public string Place { get { return place.Text; } set { place.Text = value; change.AccessibleDescription = value; Invalidate(); } }
    public Page Current { get { return page; } }
    public bool CanGo { set { main.Enabled = value; main.Invalidate(); } }

    public Shell(string title) {
        Text = title;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        KeyPreview = true;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.UserPaint, true);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
        back.AccessibleName = "返回"; shrink.AccessibleName = "最小化"; close.AccessibleName = "关闭";
        shorted = new Short(place);
        Controls.AddRange(new Control[] { shorted, place, main, change, browse, small, back, shrink, close });
        main.Click += delegate { MainPressed(); };
        small.Click += delegate { SmallPressed(); };
        change.Click += delegate { ChangePressed(); };
        browse.Click += delegate { BrowsePressed(); };
        back.Click += delegate { BackPressed(); };
        shrink.Click += delegate { WindowState = FormWindowState.Minimized; };
        close.Click += delegate { Close(); };
        place.TextChanged += delegate { PlaceEdited(); };
        clock.Tick += delegate {
            shown += (target - shown) * .18;
            if (target - shown < .001) shown = target;
            Invalidate(new Rectangle(0, U(Top_), ClientSize.Width, ClientSize.Height - U(Top_)));
        };
        using (Graphics screen = Graphics.FromHwnd(IntPtr.Zero)) scale = screen.DpiX / 96;
        Rectangle desk = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(U(Wide), U(High));
        Location = new Point(desk.X + (desk.Width - Width) / 2, desk.Y + (desk.Height - Height) / 2);
        Arrange();
    }

    int U(float units) { return (int)Math.Round(units * scale); }
    public float Scaling { get { return scale; } set { scale = value; Size = new Size(U(Wide), U(High)); Arrange(); Shape(); } }

    public void Show(Page next, Words say) {
        page = next;
        words = say;
        main.Text = main.AccessibleName = say.Main;
        small.Text = small.AccessibleName = say.Small;
        main.Enabled = true;
        close.Enabled = true;
        if (next == Page.Working) { target = shown = 0; clock.Start(); } else clock.Stop();
        Arrange();
        if (main.Visible) main.Focus();
    }
    public void Say(string sub, string note) { words.Sub = sub ?? words.Sub; words.Note = note; Invalidate(); }
    /// <summary>From here on it can not be called off any more.</summary>
    public void Committing() { small.Visible = false; close.Enabled = false; }
    public bool MayClose { get { return close.Enabled; } }
    public void Progress(double done) { target = Math.Max(target, Math.Min(1, done)); }

    void Arrange() {
        SuspendLayout();
        foreach (Control control in Controls) { var key = control as Key; if (key != null) key.Scaling = scale; }
        shrink.SetBounds(ClientSize.Width - U(92), 0, U(46), U(34));
        close.SetBounds(ClientSize.Width - U(46), 0, U(46), U(34));
        back.SetBounds(U(8), U(8), U(36), U(36));
        main.SetBounds(U(32), U(page == Page.Failed || page == Page.Start ? 330 : 382), U(Wide - 64), U(46));
        if (page == Page.Failed || (page == Page.Start && words.Small != "")) main.Top = U(356);
        int narrow;
        using (Font font = Letters(14, false, scale)) {
            narrow = TextRenderer.MeasureText(small.Text, font).Width + U(24);
            change.SetBounds(0, U(392), TextRenderer.MeasureText(change.Text, font).Width + U(16), U(32));
            change.Left = ClientSize.Width - U(24) - change.Width;
        }
        small.SetBounds((ClientSize.Width - narrow) / 2, U(412), narrow, U(36));
        browse.SetBounds(U(Wide - 32 - 6 - 64), U(281), U(64), U(34));
        place.Font = Letters(14, false, scale);
        place.SetBounds(U(46), U(276) + (U(44) - place.PreferredHeight) / 2, U(Wide - 46 - 32 - 6 - 64 - 10), place.PreferredHeight);
        place.BackColor = Look.Soft;
        place.ForeColor = Look.Ink;
        shorted.Bounds = place.Bounds;
        BackColor = Look.Page;
        main.Visible = words.Main != "";
        small.Visible = words.Small != "";
        change.Visible = page == Page.Start && words.Small == "";
        place.Visible = false;
        browse.Visible = shorted.Visible = back.Visible = page == Page.Place;
        ResumeLayout();
        Invalidate(true);
    }

    protected override void OnPaintBackground(PaintEventArgs e) {
        e.Graphics.Clear(Look.Page);
        using (var shell = new SolidBrush(Look.Shell)) e.Graphics.FillRectangle(shell, 0, 0, ClientSize.Width, U(Top_));
        using (var line = new SolidBrush(Look.Line)) e.Graphics.FillRectangle(line, 0, U(Top_), ClientSize.Width, Math.Max(1, U(1)));
    }
    void Write(Graphics g, string text, float size, bool bold, Color color, float x, float y, float w, float h, TextFormatFlags flags) {
        using (Font font = Letters(size, bold, scale))
            TextRenderer.DrawText(g, text, font, new Rectangle(U(x), U(y), U(w), U(h)), color, flags | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
    }
    protected override void OnPaint(PaintEventArgs e) {
        Graphics g = e.Graphics;
        const TextFormatFlags middle = TextFormatFlags.HorizontalCenter | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
        const TextFormatFlags broken = TextFormatFlags.HorizontalCenter | TextFormatFlags.WordBreak;
        Look.Logo(g, new RectangleF(U((Wide - 212) / 2f), U(66), U(212), U(65)));
        Write(g, words.Title, 22, true, Look.Ink, 24, 208, Wide - 48, 34, middle);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        if (page == Page.Failed || (page == Page.Start && words.Small != "")) {
            Write(g, words.Sub, 14, false, Look.Quiet, 40, 250, Wide - 80, 96, broken);
            return;
        }
        Write(g, words.Sub, 14, false, Look.Quiet, 24, 244, Wide - 48, 24, middle | TextFormatFlags.EndEllipsis);
        if (page == Page.Start) {
            Write(g, words.Note, 13, false, Look.Quiet, 24, 270, Wide - 48, 24, middle | TextFormatFlags.EndEllipsis);
            Write(g, "安装位置", 13, false, Look.Quiet, 34, 396, 60, 24, TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
            float room = change.Left / scale - 94 - 4;
            string path;
            using (Font font = Letters(13, false, scale)) path = Look.Shorten(g, place.Text, font, U(room));
            Write(g, path, 13, false, Look.Ink, 94, 396, room, 24, TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        } else if (page == Page.Place) {
            Look.Fill(g, new RectangleF(U(32), U(276), U(Wide - 64), U(44)), 12 * scale, Look.Soft);
            using (GraphicsPath edge = Look.Round(new RectangleF(U(32) + .5f, U(276) + .5f, U(Wide - 64) - 1, U(44) - 1), 12 * scale))
            using (var pen = new Pen(Look.Edge, Math.Max(1, scale))) g.DrawPath(pen, edge);
            Write(g, words.Note, 13, false, main.Enabled ? Look.Quiet : Look.Bad, 34, 330, Wide - 68, 40, TextFormatFlags.WordBreak);
        } else if (page == Page.Working) {
            var bar = new RectangleF(U(32), U(306), U(Wide - 64), U(6));
            Look.Fill(g, bar, 3 * scale, Look.Track);
            if (shown > 0) Look.Fill(g, new RectangleF(bar.X, bar.Y, Math.Max(bar.Height, (float)(bar.Width * shown)), bar.Height), 3 * scale, Look.Act);
            Write(g, words.Note, 13, false, Look.Quiet, 34, 322, 260, 24, TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
            Write(g, (int)(shown * 100) + "%", 13, false, Look.Ink, Wide - 134, 322, 100, 24, TextFormatFlags.Right | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
        } else if (page == Page.Done) {
            float x = U(Wide / 2f), y = U(318), r = 22 * scale;
            if (words.Main != "") y = U(326);
            using (var ink = new SolidBrush(Look.Gold)) g.FillEllipse(ink, x - r, y - r, 2 * r, 2 * r);
            using (var pen = new Pen(Color.FromArgb(0x24, 0x24, 0x24), 3 * scale) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                g.DrawLines(pen, new [] { new PointF(x - 9 * scale, y + .5f * scale), new PointF(x - 3 * scale, y + 7 * scale), new PointF(x + 9 * scale, y - 6 * scale) });
        }
    }

    /// <summary>Windows 11 rounds and shades the window itself; Windows 10 does not know how, so it is cut to shape.</summary>
    void Shape() {
        if (!IsHandleCreated) return;
        int round = 2, edge = ColorTranslator.ToWin32(Look.Line), dark = Look.Dark ? 1 : 0;
        DwmSetWindowAttribute(Handle, 20, ref dark, 4);
        if (DwmSetWindowAttribute(Handle, 33, ref round, 4) == 0) { DwmSetWindowAttribute(Handle, 34, ref edge, 4); return; }
        using (GraphicsPath path = Look.Round(new RectangleF(0, 0, Width, Height), 8 * scale)) Region = new Region(path);
    }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Shape(); }
    protected override CreateParams CreateParams {
        get {
            CreateParams with = base.CreateParams;
            with.Style |= 0x00020000 | 0x00080000; // minimise from the taskbar, and a system menu
            with.ClassStyle |= 0x00020000; // a shadow where Windows gives none
            return with;
        }
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x02E0) { // moved to a screen of another scale
            scale = (m.WParam.ToInt32() & 0xFFFF) / 96f;
            var box = (Box)Marshal.PtrToStructure(m.LParam, typeof(Box));
            SetBounds(box.Left, box.Top, U(Wide), U(High));
            Arrange();
            Shape();
            return;
        }
        if (m.Msg == 0x001A) { // light and dark may have been switched
            bool was = Look.Dark;
            Look.Refresh();
            if (was != Look.Dark) { Arrange(); Shape(); }
        }
        base.WndProc(ref m);
    }
    struct Box { public int Left, Top, Right, Bottom; }
    protected override void OnMouseDown(MouseEventArgs e) {
        base.OnMouseDown(e);
        if (e.Button == MouseButtons.Left) { Capture = false; SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero); } // hold it anywhere to move it
    }
    protected override bool ProcessCmdKey(ref Message m, Keys keys) {
        if ((keys & Keys.KeyCode) == Keys.Tab && !Key.Tabbing) { Key.Tabbing = true; Invalidate(true); }
        if (keys == Keys.Escape) { if (page == Page.Place) BackPressed(); else if (page != Page.Working) Close(); return true; }
        if (keys == Keys.Enter && place.Focused && main.Enabled) { MainPressed(); return true; }
        return base.ProcessCmdKey(ref m, keys);
    }
}
