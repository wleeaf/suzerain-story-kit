namespace ModKit.Runtime;

/// <summary>
/// The shape of a keepsake's picture, for its card in the Collections view (<see cref="KeepsakeCard"/>): the parts of
/// the picture that aren't clear, as rectangles. A picture on a clear background (as the editor asks for) then stands
/// in the view as its object, not on a square; the game's room has no shader variant that cuts a picture out, so the
/// card's mesh is the cut. The picture is cut into a grid of square cells (<see cref="Cells"/> along its longer side);
/// a cell is kept when every pixel sampled in it is opaque, so no clear pixel's colour shows at the edges; the kept
/// cells are joined into runs along each row, and runs that repeat on the next rows into one rectangle.
/// Game-independent, so the merge test covers it.
/// </summary>
public static class KeepsakeShape
{
    public const int Cells = 128;
    /// <summary>An alpha at or above this counts as opaque.</summary>
    public const byte Opaque = 128;

    /// <summary>A part of the picture, from 0 to 1 across and up (rows from the bottom, as Unity keeps them).</summary>
    public readonly record struct Part(float U0, float V0, float U1, float V1);

    /// <summary>
    /// The picture's opaque parts; null when the whole picture is one card (no alpha, nothing clear, or nothing opaque).
    /// </summary>
    /// <param name="channels">4 (RGBA) or 3 (RGB: no alpha).</param>
    /// <param name="data">The pixels, rows from the bottom.</param>
    public static List<Part> Parts(int w, int h, int channels, byte[] data, int cells = Cells)
    {
        if (channels != 4 || w <= 0 || h <= 0 || data == null || data.Length < (long)w * h * 4) return null;
        float size = Math.Max(w, h) / (float)Math.Max(1, cells);
        int cols = Math.Max(1, (int)Math.Ceiling(w / size)), rows = Math.Max(1, (int)Math.Ceiling(h / size));
        var kept = new bool[rows, cols];
        int n = 0;
        for (int r = 0; r < rows; r++)
            for (int c = 0; c < cols; c++)
                if (kept[r, c] = Solid(c * size, r * size, Math.Min(w, (c + 1) * size), Math.Min(h, (r + 1) * size))) n++;
        if (n == 0 || n == rows * cols) return null;

        bool Solid(float x0, float y0, float x1, float y1)
        {
            // 3 x 3 samples spread over the cell, its edges included.
            for (int i = 0; i < 3; i++)
                for (int j = 0; j < 3; j++)
                {
                    int x = Math.Clamp((int)(x0 + (x1 - x0 - 1) * i / 2f), 0, w - 1);
                    int y = Math.Clamp((int)(y0 + (y1 - y0 - 1) * j / 2f), 0, h - 1);
                    if (data[((long)y * w + x) * 4 + 3] < Opaque) return false;
                }
            return true;
        }

        // Runs along each row; a run that repeats on the row above grows upward.
        var parts = new List<Part>();
        var open = new Dictionary<(int c0, int c1), int>();   // run → the row it began on
        for (int r = 0; r <= rows; r++)
        {
            var runs = new HashSet<(int, int)>();
            if (r < rows)
                for (int c = 0; c < cols;)
                {
                    if (!kept[r, c]) { c++; continue; }
                    int s = c;
                    while (c < cols && kept[r, c]) c++;
                    runs.Add((s, c));
                }
            foreach (var (run, from) in open.ToList())
                if (!runs.Contains(run))
                {
                    parts.Add(new Part(Math.Min(1f, run.c0 * size / w), Math.Min(1f, from * size / h), Math.Min(1f, run.c1 * size / w), Math.Min(1f, r * size / h)));
                    open.Remove(run);
                }
            foreach (var run in runs) open.TryAdd(run, r);
        }
        return parts;
    }
}
