using HarmonyLib;
using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// New places on the national map (kit/MapPlace.json). The game's map places are objects in the scene (a Token with
/// its model, collider and name panel), listed on Managers; there is no way to make one from data. Before the game sets
/// its tokens up, each mod place becomes a copy of the game place it names as its base, moved by east/north map units,
/// renamed and pointed at the mod's MapTokenData record. From then on the game treats it as its own: the record decides
/// whether it shows (EnableToken/DisableToken), its title, picture and description, its statuses, and what is placed at
/// it (decisions, reports).
/// </summary>
static class PlaceBridge
{
    static readonly Dictionary<string, Token> _made = new(StringComparer.Ordinal);

    public static void BeforeSetup()
    {
        if (Kit.Places.Count == 0) return;
        var tokens = Managers.Instance?.tokens;
        if (tokens == null) return;
        foreach (var p in Kit.Places.Values)
        {
            if (_made.TryGetValue(p.Name, out var have) && have != null && tokens.Contains(have)) continue;
            Token from = null;
            foreach (var t in tokens) if (t != null && t.tokenDataEntityName == p.Base) { from = t; break; }
            if (from == null) { Plugin.Log.Warning($"Places: {p.Mod}: {p.Name} copies '{p.Base}', which is not a place on the map now; not placed."); _made[p.Name] = null; continue; }
            var wasActive = from.gameObject.activeSelf;
            var go = UnityEngine.Object.Instantiate(from.gameObject, from.transform.parent);
            go.name = "Token_" + p.Name;
            var tok = go.GetComponent<Token>();
            tok.tokenDataEntityName = p.Name;
            tok.isSelected = false; tok.isHovering = false;
            // The copy is taken for the kind of place the mod says, not its base's: the panel of a place names its
            // information button after it ("Open City Information" on a copy of a city would be wrong for an event).
            if (p.Kind != null && Enum.TryParse<Token.TokenType>(p.Kind, out var kind)) tok.tokenType = kind;
            // Map units: x is east, z is north on the national map (the camera looks down the y axis).
            go.transform.position = from.transform.position + new Vector3((float)p.East, 0, (float)p.North);
            go.SetActive(wasActive);
            tokens.Add(tok);
            _made[p.Name] = tok;
            var at = go.transform.position;
            // The nearest places of the game, for a sense of the map's scale.
            var near = new List<(string n, float dx, float dz)>();
            foreach (var t in tokens) if (t != null && t != tok && t != from && t.gameObject.activeInHierarchy)
                { var d = t.transform.position - from.transform.position; near.Add((t.tokenDataEntityName, d.x, d.z)); }
            var nearText = string.Join(", ", near.OrderBy(x => x.dx * x.dx + x.dz * x.dz).Take(3).Select(x => $"{x.n} ({x.dx:0.##}, {x.dz:0.##})"));
            Plugin.Log.Msg($"Places: {p.Mod}: {p.Name} placed as a copy of {p.Base} at ({at.x:0.###}, {at.z:0.###}), {p.East:0.###} east and {p.North:0.###} north of it; " +
                $"the base's nearest places (east, north): {nearText}.");
        }
    }
}

[HarmonyPatch(typeof(TokenManager), nameof(TokenManager.SetupAllTokens))]
static class PlacesBeforeTokenSetup
{
    static void Prefix() { using var _ = Perf.Time("Places"); try { PlaceBridge.BeforeSetup(); } catch (Exception e) { Plugin.Log.Error("Places: " + e.Message); } }
}
