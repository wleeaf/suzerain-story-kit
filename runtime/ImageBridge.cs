using Il2Cpp;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// Mod pictures in the game. Any image field the game loads by key (a newspaper's logo and buttons, a map place's
/// picture, a portrait, a unit's picture and icon) can name a mod picture as "mod:&lt;mod id&gt;/&lt;name&gt;". The asset
/// hook (<see cref="AssetHook"/>) passes such a key here; the PNG (StoryMods/&lt;mod&gt;/images/&lt;name&gt;.png, checked
/// when the mod loaded) becomes a texture and a sprite the first time it is asked for, kept for the session.
/// </summary>
static class ImageBridge
{
    static readonly Dictionary<string, Sprite> _sprites = new(StringComparer.Ordinal);
    static readonly HashSet<string> _missing = new(StringComparer.Ordinal);

    public static void Install()
    {
        AssetHook.Handlers.Add((path, method) =>
        {
            string key = path;
            if (!path.StartsWith(ImageKit.Prefix, StringComparison.Ordinal))
            {
                // a game picture a mod replaces (images/game/<name>.png, lang/<Language>/<name>.png), by the last part of its path
                if (!Kit.AnyGameImages) return IntPtr.Zero;
                key = Kit.ReplacementOf(ImageKit.GameNameOf(path));
                if (key == null) return IntPtr.Zero;
            }
            var s = Sprite(key);
            if (s == null) return IntPtr.Zero;
            if (method != IntPtr.Zero && method == AssetHook.TextureMethod) return s.texture.Pointer;
            return s.Pointer;
        });
    }

    /// <summary>A texture of a .dds file (checked when the mod loaded), straight to the graphics card.</summary>
    public static Texture2D DdsTexture(string file)
    {
        var bytes = File.ReadAllBytes(file);
        var (w, h, alpha, problem) = Dds.Read(bytes, bytes.Length);
        if (problem != null) throw new InvalidDataException($"{file} {problem}");
        var (data, levels) = Dds.Pixels(bytes, w, h, alpha);
        var tex = new Texture2D(w, h, alpha ? TextureFormat.DXT5 : TextureFormat.DXT1, levels > 1);
        var pin = System.Runtime.InteropServices.GCHandle.Alloc(data, System.Runtime.InteropServices.GCHandleType.Pinned);
        try { tex.LoadRawTextureData(pin.AddrOfPinnedObject(), data.Length); }
        finally { pin.Free(); }
        tex.Apply(false, true);
        return tex;
    }

    /// <summary>The sprite of a mod picture, or null (reported once) when no loaded mod has it.</summary>
    public static Sprite Sprite(string key)
    {
        if (_sprites.TryGetValue(key, out var have) && have != null) return have;
        if (!Kit.Images.TryGetValue(key, out var file))
        {
            if (_missing.Add(key)) Plugin.Log.Warning($"Images: no loaded mod has the picture {key} (StoryMods/<mod>/images/<name>.png); the game shows nothing there.");
            return null;
        }
        Texture2D tex;
        // a big picture decoded in the background once the mods loaded (ImagePrep) is only uploaded here
        var pre = ImagePrep.Take(key);
        if (pre != null) tex = ImagePrep.Texture(pre);
        else if (Dds.Is(file)) tex = DdsTexture(file);
        else
        {
            var bytes = File.ReadAllBytes(file);
            tex = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            if (!ImageConversion.LoadImage(tex, new Il2CppStructArray<byte>(bytes)))
            {
                if (_missing.Add(key)) Plugin.Log.Warning($"Images: {key} ({file}) could not be read as a picture.");
                return null;
            }
        }
        tex.name = key;
        tex.wrapMode = TextureWrapMode.Clamp;
        tex.filterMode = FilterMode.Bilinear;
        tex.hideFlags = HideFlags.DontUnloadUnusedAsset;
        var s = UnityEngine.Sprite.Create(tex, new Rect(0, 0, tex.width, tex.height), new Vector2(0.5f, 0.5f), 100f);
        s.name = key;
        s.hideFlags = HideFlags.DontUnloadUnusedAsset;
        _sprites[key] = s;
        Plugin.Log.Msg($"Images: {key} loaded ({tex.width}x{tex.height}).");
        return s;
    }
}

/// <summary>
/// Pictures on news articles (kit/NewsPicture.json). The game's article template has a title and a text, no
/// picture: when the news panel sets up an article that has one, an image is added above the text, as wide as the
/// text and as tall as the picture's shape asks.
/// </summary>
static class NewsPictures
{
    const string Child = "ModKitPicture";
    static bool _described;

    public static void OnArticle(TemplateNewsArticle a, NewsData news)
    {
        var holder = a.newsDescriptionContainer;
        if (holder == null) return;
        var old = holder.Find(Child);
        Kit.NewsPictures.TryGetValue(news?.NameInDatabase ?? "", out var spec);
        var sprite = spec == null ? null : spec.Image.StartsWith(ImageKit.Prefix, StringComparison.Ordinal) ? ImageBridge.Sprite(spec.Image) : AssetLoader.LoadAsset<Sprite>(spec.Image, FileExtension.PNG);
        if (sprite == null) { if (old != null) old.gameObject.SetActive(false); return; }
        if (!_described) { _described = true; Plugin.Log.Msg("News: article text holder: " + Describe(holder)); }

        GameObject go;
        if (old != null) go = old.gameObject;
        else
        {
            go = new GameObject(Child);
            go.layer = holder.gameObject.layer;
            go.transform.SetParent(holder, false);
            go.AddComponent<RectTransform>();
            go.AddComponent<UnityEngine.UI.Image>();
            go.AddComponent<UnityEngine.UI.LayoutElement>();
        }
        go.SetActive(true);
        go.transform.SetSiblingIndex(0);
        var img = go.GetComponent<UnityEngine.UI.Image>();
        img.sprite = sprite;
        img.preserveAspect = true;
        img.raycastTarget = false;
        // As wide as the article's text; the height follows the picture's shape, at most 60% of the width.
        var text = a.newsDescription != null ? a.newsDescription.rectTransform : holder;
        float width = text.rect.width > 10 ? text.rect.width : holder.rect.width > 10 ? holder.rect.width : 640;
        float height = Mathf.Min(width * sprite.rect.height / sprite.rect.width, width * 0.6f);
        var le = go.GetComponent<UnityEngine.UI.LayoutElement>();
        le.preferredHeight = height; le.minHeight = height; le.flexibleHeight = 0;
        le.preferredWidth = width; le.flexibleWidth = 0;
        var rt = (RectTransform)go.transform;
        // Without a layout group, place it at the top of the holder and move the text below it.
        if (holder.GetComponent<UnityEngine.UI.LayoutGroup>() == null)
        {
            rt.anchorMin = new Vector2(0, 1); rt.anchorMax = new Vector2(1, 1); rt.pivot = new Vector2(0.5f, 1);
            rt.sizeDelta = new Vector2(0, height); rt.anchoredPosition = Vector2.zero;
        }
        else rt.sizeDelta = new Vector2(width, height);
        UnityEngine.UI.LayoutRebuilder.ForceRebuildLayoutImmediate(holder);
    }

    static string Describe(Transform t)
    {
        string Comps(Transform x) => string.Join(",", x.GetComponents<Component>().Select(c => c.GetIl2CppType().Name));
        var parts = new List<string> { $"{t.name}[{Comps(t)}] {((RectTransform)t).rect.width:0}x{((RectTransform)t).rect.height:0}" };
        for (int i = 0; i < t.childCount; i++) parts.Add($"  {t.GetChild(i).name}[{Comps(t.GetChild(i))}]");
        if (t.parent != null) parts.Add($"  parent {t.parent.name}[{Comps(t.parent)}]");
        return string.Join("; ", parts);
    }
}

[HarmonyLib.HarmonyPatch(typeof(TemplateNewsArticle), nameof(TemplateNewsArticle.Setup))]
static class NewsPictureOnArticle
{
    static void Postfix(TemplateNewsArticle __instance, NewsData newsData)
    {
        if (Kit.NewsPictures.Count == 0) return;
        try { NewsPictures.OnArticle(__instance, newsData); } catch (Exception e) { Plugin.Log.Error("News: article picture: " + e.Message); }
    }
}
