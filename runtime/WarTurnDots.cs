using HarmonyLib;
using Il2Cpp;
using UnityEngine;
using UnityEngine.UI;
using IlList = Il2CppSystem.Collections.Generic;

namespace ModKit.Runtime;

/// <summary>
/// The war map's turn counter (WarTurnPanel, at the top of the war map): one dot per turn of the operation, the turns
/// played filled. The game's panel has two rows of the same shape, as many items as the game's own turn limit (ten): a
/// grey row ("Turn Counter Background") and the filled row over it ("Turn Counter Fill Background", the panel's
/// turnFills; Setup shows its first <c>turn</c> items). Each row is a first dot, then lines that each end in a dot of
/// their own, placed by hand (no layout group). An operation with another turn limit ("settings": {"turnLimit": n},
/// put in force by WarBridge.ApplySettings, for a mod's own operation and a game operation a mod rebalances) gets rows
/// of its own here: copies of the last line for more turns, the last lines hidden for fewer, the lines stretched or
/// shrunk to fill the row's own width. The game's rows come back with its limit.
/// </summary>
static class WarTurnDots
{
    sealed class Row
    {
        public readonly List<RectTransform> Items = new();
        /// <summary>The game's items as they were: position and width.</summary>
        public Vector3[] At; public float[] Width;
    }

    static WarTurnPanel _panel;
    static Row _fill, _back;
    static int _game;
    static int _shown = -1;

    public static void Fit(WarTurnPanel p)
    {
        var want = WarBridge.Config(Managers.Instance)?.phaseWarTurnLimit ?? 0;
        if (p != _panel)
        {
            _panel = null; _fill = _back = null; _shown = -1;
            var fills = p.turnFills;
            if (fills == null || fills.Count < 3) return;
            _fill = new Row();
            foreach (var f in fills) _fill.Items.Add(f);
            _game = _fill.Items.Count;
            var parent = _fill.Items[0].parent;
            if (parent == null || _fill.Items.Any(i => i == null || i.parent != parent)) return;
            // The grey row: the fill row's sibling of the same shape.
            var top = parent.parent;
            for (int i = 0; top != null && i < top.childCount && _back == null; i++)
            {
                var t = top.GetChild(i);
                if (t == parent || t.childCount != parent.childCount) continue;
                bool same = true;
                for (int k = 0; k < t.childCount && same; k++) same = t.GetChild(k).name == parent.GetChild(k).name;
                if (!same) continue;
                _back = new Row();
                for (int k = 0; k < t.childCount; k++) _back.Items.Add(t.GetChild(k).Cast<RectTransform>());
            }
            foreach (var r in Rows()) { r.At = r.Items.Select(x => x.localPosition).ToArray(); r.Width = r.Items.Select(x => x.rect.width).ToArray(); }
            _panel = p;
            if (Playtest.Armed) Plugin.Log.Msg("War turn counter: " + Describe(p.transform, 0));
        }
        if (want < 2 || want > 99 || want == _shown) return;
        foreach (var r in Rows())
        {
            while (r.Items.Count < want)
            {
                var src = r.Items[_game - 1];
                var copy = UnityEngine.Object.Instantiate(src.gameObject, src.parent).GetComponent<RectTransform>();
                copy.name = $"{src.name} (kit {r.Items.Count + 1})";
                copy.SetSiblingIndex(r.Items[^1].GetSiblingIndex() + 1);
                r.Items.Add(copy);
            }
            Place(r, want);
        }
        // The game turns the filled row's items on and off (its first "turn" ones); the rest are hidden here.
        for (int i = want; i < _fill.Items.Count; i++) _fill.Items[i].gameObject.SetActive(false);
        if (_back != null) for (int i = 0; i < _back.Items.Count; i++) _back.Items[i].gameObject.SetActive(i < want);
        var row = new IlList.List<RectTransform>();
        foreach (var x in _fill.Items.Take(want)) row.Add(x);
        p.turnFills = row;
        if (want != _game || _shown != -1) Plugin.Log.Msg($"War turn counter: {want} dots for the operation's {want} turns (the game's row has {_game}){(_back == null ? "; the grey row was not found, only the filled one follows" : "")}.");
        _shown = want;
    }

    static IEnumerable<Row> Rows() { if (_fill != null) yield return _fill; if (_back != null) yield return _back; }

    /// <summary>A row's first <paramref name="n"/> items over the game's width: the lines (items 1 on) evenly from the
    /// game's first line's left edge to its last line's right edge; each line's own children (its end dot) kept where
    /// they were against its right end.</summary>
    static void Place(Row r, int n)
    {
        float left0 = Left(r, 1, r.At[1].x, r.Width[1]);
        float right = Left(r, _game - 1, r.At[_game - 1].x, r.Width[_game - 1]) + r.Width[_game - 1];
        float step0 = (right - left0) / (_game - 1);
        float step = (right - left0) / (n - 1);
        for (int j = 1; j < n; j++)
        {
            var it = r.Items[j];
            int g = Math.Min(j, _game - 1);
            float w = n == _game ? r.Width[j] : r.Width[g] * step / step0;
            var ends = new List<(Transform t, float off)>();
            for (int k = 0; k < it.childCount; k++) ends.Add((it.GetChild(k), it.GetChild(k).localPosition.x - it.rect.xMax));
            it.SetSizeWithCurrentAnchors(RectTransform.Axis.Horizontal, w);
            var at = n == _game ? r.At[j] : new Vector3(left0 + (j - 1) * step - it.rect.xMin, r.At[g].y, r.At[g].z);
            it.localPosition = at;
            foreach (var (t, off) in ends) { var lp = t.localPosition; lp.x = it.rect.xMax + off; t.localPosition = lp; }
        }
    }

    /// <summary>An item's left edge in its row, from its position and width as the game had them.</summary>
    static float Left(Row r, int i, float x, float w) => x - r.Items[i].pivot.x * w;

    static string Describe(Transform t, int depth)
    {
        if (depth > 6) return "…";
        var rt = t.TryCast<RectTransform>();
        var comps = string.Join(",", t.GetComponents<Component>().Select(c => c.GetIl2CppType().Name).Where(n => n is not ("RectTransform" or "CanvasRenderer")));
        var s = $"{t.name}[{comps}]{(rt != null ? $"@{rt.anchoredPosition.x:0.#},{rt.anchoredPosition.y:0.#} {rt.rect.width:0.#}x{rt.rect.height:0.#} a{rt.anchorMin.x:0.#}-{rt.anchorMax.x:0.#} p{rt.pivot.x:0.#}" : "")}{(t.gameObject.activeSelf ? "" : " off")}";
        if (t.childCount == 0) return s;
        var kids = new List<string>();
        for (int i = 0; i < t.childCount; i++) kids.Add(Describe(t.GetChild(i), depth + 1));
        return s + " {" + string.Join("; ", kids) + "}";
    }
}

[HarmonyPatch(typeof(WarTurnPanel), nameof(WarTurnPanel.Setup))]
static class WarTurnDotsOnSetup
{
    static void Prefix(WarTurnPanel __instance) { try { WarTurnDots.Fit(__instance); } catch (Exception e) { Plugin.Log.Warning("War turn counter: " + e.Message); } }
}
