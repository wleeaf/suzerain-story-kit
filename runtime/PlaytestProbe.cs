using System.Text.Json;
using System.Text.Json.Nodes;
using Il2Cpp;
using UnityEngine;
using IlList = Il2CppSystem.Collections.Generic;

namespace ModKit.Runtime;

/// <summary>
/// The playtest's probes: at points the flag file names, a JSON snapshot of what the player would see goes to
/// StoryMods/playtest/probe-NNN-label.json: this turn's news by newspaper, the decrees on the decree panels (with
/// councillor approvals, blocked messages and availability for the watched ones), situations and policies, the HUD
/// stats with their modifiers, named variables, the watched texts as shown, and the war: operation, phase, war turn,
/// tiles with owners and tokens, objectives and the war settings in force. Only used by the playtest.
/// </summary>
static class PlaytestProbe
{
    /// <summary>Names (or name prefixes) of items the probes describe in full, whether shown or not.</summary>
    public static List<string> Watch = new();
    /// <summary>Variable names, or prefixes ending with a dot, whose values every probe records.</summary>
    public static List<string> Vars = new();
    static int _n;

    static bool Watched(string name) => !string.IsNullOrEmpty(name) && Watch.Any(w => name.StartsWith(w, StringComparison.Ordinal));
    static JsonArray Arr(IEnumerable<JsonNode> xs) => new(xs.ToArray());
    static JsonArray Strs(IEnumerable<string> xs) => new(xs.Select(x => (JsonNode)JsonValue.Create(x)).ToArray());

    /// <summary>The text as the game shows it, {Set.Var} placeholders filled in.</summary>
    public static string Shown(string s)
    {
        if (string.IsNullOrEmpty(s)) return s ?? "";
        try { return StringExtensions.ToVariableFormatted(s); }
        catch (Exception e) { return "(formatting failed: " + e.Message + ") " + s; }
    }

    static bool Holds(string cond)
    {
        if (string.IsNullOrWhiteSpace(cond)) return true;
        try { return VeinsLuaHelper.IsTrue(cond); } catch { return false; }
    }

    public static JsonNode Var(string name)
    {
        try
        {
            var vars = VeinsRuntimeManager.Variables;
            if (vars == null || !vars.ContainsKey(name)) return JsonValue.Create("(no such variable)");
            // The type from the declared variables, the value from the running Lua state (the declared entry can
            // hold an older value).
            var v = vars[name];
            var r = VeinsLuaHelper.GetVariable(name);
            if (r.IsNil) return JsonValue.Create("(nil)");
            return v.Type switch
            {
                VariableValue.VarType.Boolean => JsonValue.Create(r.AsBool),
                VariableValue.VarType.Integer => JsonValue.Create(r.AsInt),
                _ => JsonValue.Create(r.AsString),
            };
        }
        catch (Exception e) { return JsonValue.Create("(unreadable: " + e.Message + ")"); }
    }

    static int Int(string name)
    {
        try { return string.IsNullOrEmpty(name) ? 0 : VeinsLuaHelper.GetVariable(name).AsInt; } catch { return 0; }
    }

    /// <summary>Writes one probe and returns its path.</summary>
    public static string Write(string dir, string label, string state)
    {
        var doc = new JsonObject
        {
            ["label"] = label, ["time"] = DateTime.Now.ToString("HH:mm:ss"), ["turn"] = GameFlow.CurrentTurnNo, ["step"] = GameFlow.CurrentStepNo,
            ["state"] = state,
            // the Lua chunk cache (LuaChunkCache) and the process's memory, to see a leak while a run plays
            ["lua"] = $"{LuaChunkCache.Compiled} strings compiled, {LuaChunkCache.Hits} runs from the cache",
            ["memoryMB"] = System.Diagnostics.Process.GetCurrentProcess().WorkingSet64 / (1024 * 1024),
        };
        void Part(string key, Func<JsonNode> f)
        {
            try { doc[key] = f(); }
            catch (Exception e) { doc[key] = "(probe failed: " + e.Message + ")"; }
        }
        // What the .NET side holds, to tell the loader's share of the process from the game's.
        Part("dotnet", () =>
        {
            var gc = GC.GetGCMemoryInfo();
            var proc = System.Diagnostics.Process.GetCurrentProcess();
            return new JsonObject
            {
                ["host"] = Plugin.Host?.Name, ["gcHeapMB"] = GC.GetTotalMemory(false) >> 20, ["gcCommittedMB"] = gc.TotalCommittedBytes >> 20,
                ["privateMB"] = proc.PrivateMemorySize64 >> 20, ["serverGC"] = System.Runtime.GCSettings.IsServerGC,
                ["gcMode"] = System.Runtime.GCSettings.LatencyMode.ToString(), ["assemblies"] = AppDomain.CurrentDomain.GetAssemblies().Length,
                ["collections"] = $"{GC.CollectionCount(0)}/{GC.CollectionCount(1)}/{GC.CollectionCount(2)}",
            };
        });
        Part("variables", Variables);
        Part("news", NewsPart);
        Part("reports", Reports);
        Part("decrees", DecreesPart);
        Part("overview", Overview);
        Part("hud", HudPart);
        Part("texts", Texts);
        Part("fragments", Fragments);
        Part("scene", ScenePart);
        Part("war", War);
        Part("gates", Gates);
        Part("mapPaints", () => { var o = new JsonObject(); foreach (var (k, v) in MapPaintBridge.Shown) o[k] = v; return o; });
        Part("tokenStatuses", TokenStatuses);
        Part("summary", Summary);
        Part("credits", CreditsPart);
        var path = Path.Combine(dir, $"probe-{++_n:D3}-{Safe(label)}.json");
        Files.WriteAtomic(path, doc.ToJsonString(Files.JsonIndented));
        return path;
    }

    /// <summary>The mods' game scene gates and game instruction gates ("$andRule"), as the running game has them: the
    /// whole rule and whether it holds, the game's own part of it, and the mod's part.</summary>
    static JsonNode Gates()
    {
        var o = new JsonObject();
        var entities = VeinsRuntimeManager.Entities;
        if (entities == null) return o;
        bool? Holds(string rule)
        {
            if (string.IsNullOrWhiteSpace(rule)) return true;
            try { return VeinsRuntimeManager.Lua.EvalBool(rule); } catch { return null; }
        }
        // AndRule writes "(game rule) && (mod rule)", or "(mod rule)" alone where the game had no rule ("" holds).
        static string GamePart(string full, string modRule)
        {
            var tail = " && (" + modRule.Trim() + ")";
            if (full != null && full.Trim() == "(" + modRule.Trim() + ")") return "";
            if (full == null || !full.EndsWith(tail, StringComparison.Ordinal)) return null;
            var g = full[..^tail.Length];
            return g.StartsWith('(') && g.EndsWith(')') ? g[1..^1] : g;
        }
        foreach (var rec in Plugin.LastMerge)
        {
            if (rec.Error != null || rec.ModLeftOut) continue;
            foreach (var item in rec.Items)
            {
                if (!item.TryGetProperty("$andRule", out var ar) || ar.ValueKind != JsonValueKind.Object) continue;
                var name = item.TryGetProperty("NameInDatabase", out var nm) && nm.ValueKind == JsonValueKind.String ? nm.GetString() : null;
                if (name == null) continue;
                var e = entities.GetByNameInDatabase(name);
                foreach (var p in ar.EnumerateObject())
                {
                    var v = p.Value;
                    string modRule = v.ValueKind == JsonValueKind.String ? v.GetString() : v.ValueKind == JsonValueKind.Object && v.TryGetProperty("rule", out var r) ? r.GetString() : null;
                    string where = v.ValueKind == JsonValueKind.Object && v.TryGetProperty("where", out var w) && w.ValueKind == JsonValueKind.Object
                        && w.TryGetProperty("Instruction", out var wi) ? wi.GetString() : null;
                    if (modRule == null) continue;
                    var ci = e?.TryCast<ConditionalInstructionData>();
                    if (ci != null)
                    {
                        var rows = new JsonArray();
                        var list = ci.ConditionalInstructionProperties?.ConditionalInstructions;
                        if (list != null)
                            foreach (var row in list)
                            {
                                if (row == null || (where != null && !(row.Instruction ?? "").Contains(where, StringComparison.Ordinal))) continue;
                                var game = GamePart(row.Condition, modRule);
                                rows.Add(new JsonObject { ["instruction"] = row.Instruction, ["holds"] = Holds(row.Condition), ["gamePart"] = game, ["gamePartHolds"] = game == null ? null : Holds(game) });
                            }
                        o[$"{name} / {where ?? "every row"}"] = new JsonObject { ["kind"] = "instruction", ["modRule"] = modRule, ["modRuleHolds"] = Holds(modRule), ["rows"] = rows };
                        continue;
                    }
                    string cond = e?.TryCast<ConversationData>()?.StoryFragmentCondition ?? e?.TryCast<DecisionData>()?.StoryFragmentCondition
                        ?? e?.TryCast<NarrationData>()?.StoryFragmentCondition ?? e?.TryCast<BillData>()?.StoryFragmentCondition;
                    bool? enabled = e?.TryCast<ConversationData>()?.IsEnabled ?? e?.TryCast<DecisionData>()?.IsEnabled ?? e?.TryCast<NarrationData>()?.IsEnabled ?? e?.TryCast<BillData>()?.IsEnabled;
                    bool? done = e?.TryCast<ConversationData>()?.IsDone ?? e?.TryCast<DecisionData>()?.IsDone ?? e?.TryCast<NarrationData>()?.IsDone ?? e?.TryCast<BillData>()?.IsDone;
                    var gp = GamePart(cond, modRule);
                    o[name] = new JsonObject
                    {
                        ["kind"] = "scene", ["found"] = e != null, ["holds"] = Holds(cond), ["enabled"] = enabled, ["done"] = done,
                        ["gamePartHolds"] = gp == null ? null : Holds(gp), ["modRule"] = modRule, ["modRuleHolds"] = Holds(modRule),
                    };
                }
            }
        }
        return o;
    }

    static string Safe(string s) => new string((s ?? "").Select(c => char.IsLetterOrDigit(c) || c == '-' || c == '_' ? c : '_').ToArray());

    static JsonNode Variables()
    {
        var o = new JsonObject();
        var all = VeinsRuntimeManager.Variables;
        var names = new List<string>();
        foreach (var v in Vars)
        {
            if (v.EndsWith(".", StringComparison.Ordinal) && all != null)
            {
                foreach (var kv in all) if (kv.Key.StartsWith(v, StringComparison.Ordinal)) names.Add(kv.Key);
            }
            else names.Add(v);
        }
        foreach (var n in names.Distinct().OrderBy(x => x, StringComparer.Ordinal)) o[n] = Var(n);
        return o;
    }

    static JsonNode NewsPart()
    {
        var turn = new JsonObject();
        var list = News.OfThisTurn();
        if (list != null)
            foreach (var n in list)
            {
                var p = n.NewsProperties;
                var paper = p?.Newspaper ?? "?";
                if (turn[paper] is not JsonArray a) turn[paper] = a = new JsonArray();
                a.Add(new JsonObject { ["name"] = n.NameInDatabase, ["title"] = Shown(p?.Title), ["turn"] = n.TurnNo, ["index"] = n.Index, ["read"] = n.IsRead });
            }
        var watched = new JsonArray();
        foreach (var n in EntityDataManager.NewsData)
            if (Watched(n.NameInDatabase))
                watched.Add(new JsonObject
                {
                    ["name"] = n.NameInDatabase, ["enabled"] = n.IsEnabled, ["turn"] = n.TurnNo, ["newspaper"] = n.NewsProperties?.Newspaper,
                    ["title"] = Shown(n.NewsProperties?.Title), ["text"] = Shown(n.NewsProperties?.Description),
                });
        return new JsonObject { ["thisTurn"] = turn, ["watched"] = watched };
    }

    static JsonNode Reports()
    {
        static JsonObject R(ReportData r, bool full) => new()
        {
            ["name"] = r.NameInDatabase, ["title"] = Shown(r.ReportProperties?.Title), ["enabled"] = r.IsEnabled, ["done"] = r.IsDone, ["turn"] = r.TurnNo,
            ["text"] = full ? Shown(r.ReportProperties?.Description) : null,
        };
        var cur = new JsonArray();
        var ct = GameFlow.CurrentTurnReports;
        if (ct != null) foreach (var r in ct) cur.Add(R(r, Watched(r.NameInDatabase)));
        var watched = new JsonArray();
        foreach (var r in EntityDataManager.ReportsData) if (Watched(r.NameInDatabase)) watched.Add(R(r, true));
        return new JsonObject { ["thisTurn"] = cur, ["watched"] = watched };
    }

    static TemplateDecreeApproval _approvalTemplate;

    static JsonNode DecreesPart()
    {
        var o = new JsonObject();
        var chars = new Dictionary<string, DecreeApprovalCharacterData>(StringComparer.Ordinal);
        foreach (var c in EntityDataManager.DecreeApprovalCharacterData) chars[c.NameInDatabase] = c;
        var approvals = new Dictionary<string, DecreeApprovalData>(StringComparer.Ordinal);
        foreach (var a in EntityDataManager.DecreeApprovalData) approvals[a.NameInDatabase] = a;
        if (_approvalTemplate == null) _approvalTemplate = Resources.FindObjectsOfTypeAll<TemplateDecreeApproval>().FirstOrDefault();

        foreach (var panel in EntityDataManager.ReusableDecreesPanelData)
        {
            var listed = Decrees.Listed(panel.NameInDatabase);
            var names = new List<string>();
            var full = new JsonArray();
            if (listed != null)
                foreach (var d in listed)
                {
                    names.Add(d.NameInDatabase);
                    if (Watched(d.NameInDatabase)) full.Add(Decree(d, chars, approvals));
                }
            var notListed = new JsonArray();
            foreach (var d in EntityDataManager.DecreesData)
                if (d.DecreeProperties?.AssignedDecreePanel == panel.NameInDatabase && Watched(d.NameInDatabase) && !names.Contains(d.NameInDatabase))
                    notListed.Add(Decree(d, chars, approvals));
            o[panel.NameInDatabase] = new JsonObject
            {
                ["panelCondition"] = panel.ReusableDecreesPanelProperties?.PanelCondition, ["panelOpen"] = Holds(panel.ReusableDecreesPanelProperties?.PanelCondition),
                ["listedCount"] = names.Count, ["listed"] = Strs(names), ["watchedListed"] = full, ["watchedNotListed"] = notListed,
            };
        }
        return o;
    }

    static JsonObject Decree(DecreeData d, Dictionary<string, DecreeApprovalCharacterData> chars, Dictionary<string, DecreeApprovalData> approvals)
    {
        var p = d.DecreeProperties;
        var blocked = new JsonArray();
        if (p?.ErrorValidationDatas != null)
            foreach (var e in p.ErrorValidationDatas)
                blocked.Add(new JsonObject { ["rule"] = e.ErrorCondition, ["holds"] = Holds(e.ErrorCondition), ["message"] = Shown(e.ErrorMessage) });
        var reacts = new JsonArray();
        if (p?.DecreeApprovals != null)
            foreach (var an in p.DecreeApprovals)
            {
                if (!approvals.TryGetValue(an, out var a)) { reacts.Add(new JsonObject { ["approval"] = an, ["missing"] = true }); continue; }
                var ap = a.DecreeApprovalProperties;
                chars.TryGetValue(ap?.DecreeApprovalCharacter ?? "", out var ch);
                int? value = null;
                try { if (_approvalTemplate != null) value = _approvalTemplate.GetApprovalValue(a); } catch { }
                int? firstTrue = null;
                var conds = new JsonArray();
                if (ap?.DecreeApprovalConditions != null)
                    foreach (var c in ap.DecreeApprovalConditions)
                    {
                        bool h = Holds(c.Condition);
                        if (h && firstTrue == null) firstTrue = c.Approval;
                        conds.Add(new JsonObject { ["rule"] = c.Condition, ["holds"] = h, ["approval"] = c.Approval });
                    }
                reacts.Add(new JsonObject
                {
                    ["approval"] = an, ["councillor"] = ap?.DecreeApprovalCharacter, ["character"] = ch?.DecreeApprovalCharacterProperties?.Character,
                    ["councillorShown"] = Holds(ch?.DecreeApprovalCharacterProperties?.Condition),
                    ["value"] = value.HasValue ? JsonValue.Create(value.Value) : JsonValue.Create("(game value unreadable)"), ["firstRuleThatHolds"] = firstTrue, ["rules"] = conds,
                });
            }
        return new JsonObject
        {
            ["name"] = d.NameInDatabase, ["title"] = Shown(p?.Title), ["description"] = Shown(p?.Description), ["cost"] = Shown(p?.CostText),
            ["category"] = p?.DecreeCategoryString, ["isEnabledRule"] = p?.IsEnabled, ["enabled"] = d.IsEnabled, ["valid"] = d.IsValid, ["enacted"] = d.IsEnacted, ["notice"] = d.IsNotificationActive,
            ["hiddenUntil"] = $"turn {p?.HiddenUntilTurnNo} step {p?.HiddenUntilStepNo}", ["onEnact"] = p?.OnDecreeEnact,
            ["blocked"] = blocked, ["reactions"] = reacts,
        };
    }

    static JsonNode Overview()
    {
        var sit = new JsonArray();
        foreach (var s in EntityDataManager.SituationsData)
            if (s.IsEnabled || Watched(s.NameInDatabase))
                sit.Add(new JsonObject
                {
                    ["name"] = s.NameInDatabase, ["enabled"] = s.IsEnabled, ["title"] = Shown(s.SituationProperties?.Title), ["category"] = s.OverviewCategory.ToString(),
                    ["severity"] = s.SituationSeverity.ToString(), ["shownWhile"] = s.SituationProperties?.IsEnabledVariable,
                    ["text"] = Watched(s.NameInDatabase) ? Shown(s.SituationProperties?.Description) : null,
                });
        var pol = new JsonArray();
        foreach (var s in EntityDataManager.PoliciesData)
            if (s.IsEnabled || Watched(s.NameInDatabase))
                pol.Add(new JsonObject
                {
                    ["name"] = s.NameInDatabase, ["enabled"] = s.IsEnabled, ["title"] = Shown(s.PolicyProperties?.Title), ["category"] = s.OverviewCategory.ToString(),
                    ["shownWhile"] = s.PolicyProperties?.IsEnabledVariable, ["text"] = Watched(s.NameInDatabase) ? Shown(s.PolicyProperties?.Description) : null,
                });
        return new JsonObject { ["situations"] = sit, ["policies"] = pol };
    }

    static TemplateHUDStat _hudTemplate;

    static JsonNode HudPart()
    {
        var o = new JsonObject();
        string pack = null;
        try { pack = StoryPackManager.GetDefinitionOfDetails(StoryPackManager.CurrentStoryPackDetails?.NameInDatabase)?.NameInDatabase; } catch { }
        var mods = new Dictionary<string, HUDPeriodicStatModifierData>(StringComparer.Ordinal);
        foreach (var m in EntityDataManager.HUDPeriodicStatModifierData) mods[m.NameInDatabase] = m;
        if (_hudTemplate == null) _hudTemplate = Resources.FindObjectsOfTypeAll<TemplateHUDStat>().FirstOrDefault();
        foreach (var s in EntityDataManager.HUDStatData)
        {
            if (pack != null && s.StoryPacks != null && !s.StoryPacks.Contains(pack)) continue;
            var p = s.HUDStatProperties;
            var active = new HashSet<string>(StringComparer.Ordinal);
            var act = Hud.GetActiveStatModifiers(s);
            if (act != null) foreach (var m in act) active.Add(m.NameInDatabase);
            var list = new JsonArray();
            if (p?.Modifiers != null)
                foreach (var mn in p.Modifiers)
                {
                    if (!mods.TryGetValue(mn, out var m)) { list.Add(new JsonObject { ["name"] = mn, ["missing"] = true }); continue; }
                    if (!active.Contains(mn) && !Watched(mn)) continue;
                    var mp = m.HUDPeriodicStatModifierProperties;
                    string shown = null;
                    try { if (_hudTemplate != null) shown = _hudTemplate.GetModifierText(m); } catch { }
                    list.Add(new JsonObject
                    {
                        ["name"] = mn, ["active"] = active.Contains(mn), ["rule"] = mp?.Condition, ["variable"] = mp?.Variable, ["amount"] = Int(mp?.Variable),
                        ["description"] = Shown(mp?.Description), ["shownAs"] = shown,
                    });
                }
            string tooltip = null;
            try { if (_hudTemplate != null) tooltip = _hudTemplate.GetTooltipModifierTextString(s); } catch { }
            o[s.NameInDatabase] = new JsonObject
            {
                ["title"] = Shown(p?.Title), ["variable"] = p?.StatVariable, ["value"] = Int(p?.StatVariable), ["modifiersTotal"] = Int(p?.ModifiersTotalVariable),
                ["modifiersTotalVariable"] = p?.ModifiersTotalVariable, ["activeCount"] = active.Count, ["modifiers"] = list, ["tooltipModifierText"] = tooltip,
            };
        }
        return o;
    }

    /// <summary>The watched records' texts as the game shows them, raw and filled in.</summary>
    static JsonNode Texts()
    {
        var o = new JsonObject();
        void Add(string name, string field, string raw) { if (o[name] is not JsonObject e) o[name] = e = new JsonObject(); e[field] = new JsonObject { ["raw"] = raw, ["shown"] = Shown(raw) }; }
        foreach (var n in EntityDataManager.NewsData) if (Watched(n.NameInDatabase)) { Add(n.NameInDatabase, "Title", n.NewsProperties?.Title); Add(n.NameInDatabase, "Description", n.NewsProperties?.Description); }
        foreach (var r in EntityDataManager.ReportsData) if (Watched(r.NameInDatabase)) { Add(r.NameInDatabase, "Title", r.ReportProperties?.Title); Add(r.NameInDatabase, "Description", r.ReportProperties?.Description); }
        foreach (var d in EntityDataManager.DecreesData) if (Watched(d.NameInDatabase)) { Add(d.NameInDatabase, "Title", d.DecreeProperties?.Title); Add(d.NameInDatabase, "CostText", d.DecreeProperties?.CostText); Add(d.NameInDatabase, "Description", d.DecreeProperties?.Description); }
        var store = VeinsRuntimeManager.Entities;
        foreach (var w in Watch)
        {
            var e = store?.GetByNameInDatabase(w);
            if (e == null) continue;
            if (e.TryCast<CodexEntryData>() is { } c) { Add(w, "Title", c.CodexEntryProperties?.Title); Add(w, "Description", c.CodexEntryProperties?.Description); o[w]["enabled"] = c.IsEnabled; }
            if (e.TryCast<DecisionData>() is { } dd) { Add(w, "Title", dd.DecisionProperties?.Title); Add(w, "Description", dd.DecisionProperties?.Description); }
        }
        return o;
    }

    /// <summary>The story fragments open now, and whether the map place each is assigned to is shown.</summary>
    /// <summary>The statuses on the map places (a badge such as "Under Occupation"): every place that has a watched
    /// status or is itself watched, with all its statuses.</summary>
    static JsonNode TokenStatuses()
    {
        var o = new JsonObject();
        foreach (var t in EntityDataManager.MapTokensData)
        {
            var list = t?.StatusEffectsProperties?.StatusEffects;
            var names = new List<string>();
            if (list != null) foreach (var x in list) names.Add(x);
            if (!Watched(t?.NameInDatabase) && !names.Any(Watched)) continue;
            // the statuses the map shows on it now (the game keeps them on the token on the map, Tokens.IsStatusInToken)
            var onMap = new List<string>();
            foreach (var se in EntityDataManager.TokenStatusEffectsData)
            {
                var sn = se?.NameInDatabase;
                if (string.IsNullOrEmpty(sn)) continue;
                try { if (Tokens.IsStatusInToken(t.NameInDatabase, sn)) onMap.Add(sn); } catch { }
            }
            o[t.NameInDatabase] = new JsonObject { ["enabled"] = t.MapTokenProperties?.IsTokenEnabled, ["subtitle"] = Shown(t.MapTokenProperties?.Subtitle), ["statuses"] = Strs(names), ["onMap"] = Strs(onMap), ["foundOnMap"] = FoundOnMap(t.NameInDatabase) };
        }
        return o;
    }

    static bool FoundOnMap(string name) { try { return Tokens.FindTokenOnMap(name) != null; } catch { return false; } }

    /// <summary>The summary page and the ruler's title as the game would show them now: for each segment of each story's
    /// summary, the first row whose rule holds (else the segment's default), and the first title whose rule holds.</summary>
    static JsonNode Summary()
    {
        var segs = new Dictionary<string, SummarySegmentData>(StringComparer.Ordinal);
        foreach (var s in EntityDataManager.SummarySegmentData) if (s != null) segs[s.NameInDatabase] = s;
        var o = new JsonObject();
        foreach (var sum in EntityDataManager.SummaryData)
        {
            var a = new JsonArray();
            var names = sum?.SummaryProperties?.Segments;
            if (names == null) continue;
            foreach (var n in names)
            {
                if (!segs.TryGetValue(n, out var seg)) { a.Add(new JsonObject { ["segment"] = n, ["missing"] = true }); continue; }
                string shown = null; int row = -1, i = 0;
                var rows = seg.SummarySegmentProperties?.SegmentConditions;
                if (rows != null)
                    foreach (var r in rows)
                    {
                        if (r != null && !string.IsNullOrEmpty(r.Text) && !string.IsNullOrEmpty(r.Condition) && Holds(r.Condition)) { shown = r.Text; row = i; break; }
                        i++;
                    }
                a.Add(new JsonObject { ["segment"] = n, ["row"] = row, ["rows"] = rows?.Count ?? 0, ["text"] = Shown(shown ?? seg.SummarySegmentProperties?.DefaultSegmentText) });
            }
            o[sum.NameInDatabase] = a;
        }
        var titles = new JsonObject();
        foreach (var t in EntityDataManager.CompassTitleData)
        {
            var rows = t?.CompassTitleProperties?.TitleConditions;
            string shown = null; int row = -1, i = 0;
            if (rows != null)
                foreach (var r in rows)
                {
                    if (r != null && !string.IsNullOrEmpty(r.Condition) && Holds(r.Condition)) { shown = r.Text; row = i; break; }
                    i++;
                }
            titles[t.NameInDatabase] = new JsonObject { ["row"] = row, ["rows"] = rows?.Count ?? 0, ["title"] = Shown(shown), ["rowsText"] = Strs((rows == null ? new List<string>() : Enumerable.Range(0, rows.Count).Select(k => rows[k]?.Text ?? "")).Take(6)) };
        }
        o["compassTitles"] = titles;
        return o;
    }

    /// <summary>The first rows of each story's credits as the game would get them (CreditsPanel.GetCreditsCSV, with the
    /// mods' lines in).</summary>
    static JsonNode CreditsPart()
    {
        var o = new JsonObject();
        var panel = Resources.FindObjectsOfTypeAll<CreditsPanel>().FirstOrDefault();
        if (panel == null) return "(no credits panel loaded)";
        foreach (var pack in new[] { "StoryPack_Rizia", "StoryPack_Main", "StoryPack_Stories_NeutralLens" })
        {
            var csv = panel.GetCreditsCSV(pack)?.text;
            o[pack] = csv == null ? null : Strs(csv.Split('\n').Take(8).Select(l => l.TrimEnd('\r')));
        }
        return o;
    }

    static JsonNode Fragments()
    {
        var a = new JsonArray();
        var gfm = UnityEngine.Object.FindObjectOfType<GameFlowManager>();
        var frs = gfm?.GetEnabledNotDoneStoryFragments();
        var tokens = new Dictionary<string, MapTokenData>(StringComparer.Ordinal);
        foreach (var t in EntityDataManager.MapTokensData) tokens[t.NameInDatabase] = t;
        if (frs != null)
            foreach (var f in frs)
            {
                var name = Playtest.NameOf(f);
                string token = f.TryCast<DecisionData>()?.AssignedTokenProperties?.AssignedToken ?? f.TryCast<ConversationData>()?.AssignedTokenProperties?.AssignedToken
                    ?? f.TryCast<WarFragmentData>()?.AssignedTokenProperties?.AssignedToken ?? f.TryCast<BillData>()?.AssignedTokenProperties?.AssignedToken;
                tokens.TryGetValue(token ?? "", out var td);
                a.Add(new JsonObject { ["name"] = name, ["token"] = token, ["tokenEnabled"] = td?.MapTokenProperties?.IsTokenEnabled });
            }
        return a;
    }

    /// <summary>What a war token draws: its mesh (or "no mesh", when the model went with its unit type's), whether it is
    /// shown, and its unit type's own mesh.</summary>
    static string Model(WarToken t)
    {
        try
        {
            var mf = t.meshFilter; var mr = t.meshRenderer;
            var mesh = mf != null ? mf.sharedMesh : null;
            var um = t.warUnitTypeData != null ? t.warUnitTypeData.defaultModel.mesh : null;
            var mat = mr != null ? mr.sharedMaterial : null;
            return $"{(mesh == null ? "no mesh" : mesh.name)}{(mr == null ? ", no renderer" : mr.enabled && mr.gameObject.activeInHierarchy ? "" : ", hidden")}" +
                $"{(mr != null && mat == null ? ", no material" : "")}; unit type's mesh {(um == null ? "none" : um.name)}";
        }
        catch (Exception e) { return "? " + e.Message; }
    }

    /// <summary>The game scene's setup for wars: its scene, the map configurations it can switch to, and which war
    /// managers and war panels exist (the stories' scenes differ: only Rizia's was built with a war table).</summary>
    static JsonNode ScenePart()
    {
        var mgr = Managers.Instance;
        var o = new JsonObject();
        var sc = UnityEngine.SceneManagement.SceneManager.GetActiveScene();
        o["scene"] = sc.name;
        o["kitWarTable"] = WarStage.Added;
        var maps = new JsonArray();
        try
        {
            var l = mgr?.SceneSettings?.MapConfigurations;
            if (l != null) foreach (var m in l) if (m != null) maps.Add($"{m.name}: {m.mapType}, asset {m.mapAssetReference?.AssetGUID}, bounds centre {m.bounds.center.x:0.###} {m.bounds.center.y:0.###} {m.bounds.center.z:0.###} size {m.bounds.size.x:0.###} {m.bounds.size.y:0.###} {m.bounds.size.z:0.###}, zoom {m.zoomMin:0.###}..{m.zoomMax:0.###}");
        }
        catch (Exception e) { maps.Add("unreadable: " + e.Message); }
        o["mapConfigurations"] = maps;
        try { var lm = mgr?.MapManager?.CurrentlyLoadedMap; o["loadedMap"] = lm == null ? null : $"{lm.gameObject.name} at {lm.transform.position}, active {lm.gameObject.activeInHierarchy}"; } catch (Exception e) { o["loadedMap"] = "unreadable: " + e.Message; }
        try
        {
            string T(Transform t) => t == null ? null : $"{t.name} pos {t.position} rot {t.rotation.eulerAngles} scale {t.lossyScale} parent {t.parent?.name}";
            var war = mgr?.WarOperationManager?.transform;
            o["warObject"] = T(war);
            var mc = new JsonArray();
            var conts = mgr?.mapContainers;
            if (conts != null) foreach (var c in conts) if (c != null) mc.Add($"{T(c.transform)}; config {c.mapConfiguration?.name}; loaded {c.isLoaded}; map {T(c.mapGameObject?.transform)}");
            o["mapContainers"] = mc;
            var tiles = mgr?.WarTileManager?.allTiles;
            if (tiles != null) foreach (var t in tiles) if (t != null && t.gameObject.activeInHierarchy && t.currentWarTileData?.tileName == "21") { o["tile21"] = $"{T(t.transform)}; token {(t.GetCurrentToken() == null ? "none" : T(t.GetCurrentToken().transform) + " active " + t.GetCurrentToken().gameObject.activeInHierarchy)}"; break; }
        }
        catch (Exception e) { o["warObject"] = "unreadable: " + e.Message; }
        try { var cam = Camera.main; o["camera"] = cam == null ? null : $"{cam.transform.position}"; } catch { }
        try { var cfg = mgr?.MapManager?.GetCurrentMapConfiguration(); o["currentMapConfiguration"] = cfg == null ? null : $"{cfg.name}, key valid {cfg.mapAssetReference?.RuntimeKeyIsValid()}"; } catch (Exception e) { o["currentMapConfiguration"] = "unreadable: " + e.Message; }
        try { var r = mgr?.WarTileRaycaster; if (r != null) o["raycaster"] = $"layer mask {r.raycastLayerMask.value}, camera {r.mainCamera?.name}, configuration {r.warConfiguration?.name}, hover {r.currentHoverColor}"; } catch (Exception e) { o["raycaster"] = "unreadable: " + e.Message; }
        try { var w = GameObject.Find("Environments")?.transform; if (w != null) { var ch = new JsonArray(); for (int i = 0; i < w.childCount; i++) ch.Add(w.GetChild(i).name); o["environments"] = ch; } } catch { }
        string Of(UnityEngine.Component c) => c == null ? null : $"{c.gameObject.name} (in {c.transform.root.name})";
        o["managers"] = new JsonObject
        {
            ["WarFlowManager"] = Of(mgr?.WarFlowManager), ["WarTileManager"] = Of(mgr?.WarTileManager), ["WarTokenManager"] = Of(mgr?.WarTokenManager),
            ["WarBattleManager"] = Of(mgr?.WarBattleManager), ["WarOperationManager"] = Of(mgr?.WarOperationManager), ["WarSupplyLineManager"] = Of(mgr?.WarSupplyLineManager),
            ["WarNavalBlockadeManager"] = Of(mgr?.WarNavalBlockadeManager), ["WarObjectiveManager"] = Of(mgr?.WarObjectiveManager), ["WarTileRaycaster"] = Of(mgr?.WarTileRaycaster),
            ["MapManager"] = Of(mgr?.MapManager), ["currentMapType"] = mgr?.MapManager?.GetCurrentMapType().ToString(),
        };
        int N<T>() where T : UnityEngine.Object { try { return Resources.FindObjectsOfTypeAll<T>().Length; } catch { return -1; } }
        o["warPanels"] = new JsonObject
        {
            ["WarDeploymentPanel"] = N<WarDeploymentPanel>(), ["WarPlayerActionsPanel"] = N<WarPlayerActionsPanel>(), ["WarConfiguration"] = N<WarConfiguration>(),
            ["WarOperationData"] = N<WarOperationData>(), ["MapConfiguration"] = N<MapConfiguration>(),
        };
        return o;
    }

    static JsonNode War()
    {
        var mgr = Managers.Instance;
        var wf = mgr?.WarFlowManager;
        if (wf == null) return null;
        var c = wf.warConfiguration;
        // Outside a war phase only the settings in force: the game's own once a mod operation is over.
        if (wf.currentWarFragmentData == null || mgr.MapManager?.GetCurrentMapType() != MapConfiguration.MapType.War)
            return new JsonObject { ["onWarMap"] = false, ["lastFragment"] = wf.currentWarFragmentData?.NameInDatabase, ["turnLimitInForce"] = c?.phaseWarTurnLimit };
        var o = new JsonObject
        {
            ["fragment"] = wf.currentWarFragmentData.NameInDatabase, ["operationData"] = wf.currentOperationData?.NameInDatabase,
            ["boardOperation"] = mgr.WarOperationManager?.GetCurrentOperation()?.warOperationData?.operationNameInDatabase,
            ["phase"] = wf.currentPhaseNo, ["warTurn"] = wf.GetCurrentWarTurn(), ["state"] = wf.GetWarState().ToString(), ["actionPoints"] = wf.GetCurrentActionPoints(),
            ["inOperationPhase"] = wf.IsInOperationPhase(), ["setupFinished"] = wf.IsSetupFinished(), ["capturedCities"] = wf.CapturedCityCountVariable,
            ["mapType"] = mgr.MapManager?.GetCurrentMapType().ToString(),
        };
        if (c != null)
            o["settings"] = new JsonObject
            {
                ["turnLimit"] = c.phaseWarTurnLimit, ["reinforcementThreshold"] = c.enemyReinforcementThreshold, ["reinforcementCount"] = c.enemyReinforcementNumber,
                ["paratrooperChance"] = c.enemyParatrooperChance, ["airStrikeDamage"] = c.airStrikeBaseDamage, ["airSupportValue"] = c.airSupportBaseValue,
                ["enemyAirStrikeChance"] = c.startingEnemyAirStrikeChance, ["enemyAirStrikeChanceIncrease"] = c.enemyAirStrikeChanceIncrease,
                ["musicIntro"] = c.warMapIntroTrackName, ["musicLoop"] = c.warMapLoopTrackName, ["blockades"] = c.navalBlockades?.Count ?? 0,
                ["coastalArtilleryDamage"] = c.coastalArtilleryDamageAmount, ["crossingAttackPenalty"] = c.crossingAttackPenalty,
                ["randomAttackPercentage"] = c.randomAttackPercentage, ["randomDontSupportPercentage"] = c.randomDontSupportPercentage,
                ["fortifyDefence"] = c.fortifyDefenceModifier, ["supplyDefence"] = c.supplyDefenceModifier,
            };
        var tiles = new JsonArray();
        var all = mgr.WarTileManager?.allTiles;
        if (all != null)
            foreach (var t in all.ToArray().OrderBy(x => x.currentWarTileData?.tileName ?? "", Comparer<string>.Create(WarIndex.CompareTiles)))
            {
                var d = t.currentWarTileData;
                if (d == null || !t.gameObject.activeInHierarchy) continue;
                var tok = t.GetCurrentToken();
                var flags = new List<string>();
                if (t.IsInitialDeploymentTile()) flags.Add("deployment");
                if (t.IsBorderTile()) flags.Add("border");
                if (t.IsShoreTile()) flags.Add("shore");
                if (t.IsAntiAirTile()) flags.Add("antiAir");
                if (t.IsCoastalArtilleryTile()) flags.Add("coastalArtillery");
                if (t.IsEnemyAirfieldTile()) flags.Add("enemyAirfield");
                if (t.IsSupplyLineConnectionBroken()) flags.Add("supplyBroken");
                if (t.IsLocked()) flags.Add("locked");
                tiles.Add(new JsonObject
                {
                    ["tile"] = d.tileName, ["owner"] = t.GetTileAllegiance().ToString(), ["type"] = t.GetTileType().ToString(), ["ground"] = d.groundType.ToString(),
                    ["fort"] = t.fortLevel, ["defence"] = t.GetTileDefenceType().ToString(), ["flags"] = Strs(flags), ["supplied"] = t.IsSupplied(),
                    ["token"] = tok == null ? null : new JsonObject { ["unit"] = tok.warUnitTypeData?.name, ["side"] = tok.allegiance.ToString(), ["organization"] = tok.GetRemainingOrganization(), ["attack"] = tok.GetCurrentAttack(), ["defence"] = tok.GetCurrentDefence(), ["model"] = Model(tok) },
                });
            }
        o["tiles"] = tiles;
        var battles = new JsonArray();
        try
        {
            string Side(WarToken t) => t == null ? "none" : $"{t.warUnitTypeData?.name} on {t.currentWarTile?.currentWarTileData?.tileName} ({t.allegiance}, org {t.GetRemainingOrganization()})";
            JsonArray Sup(IlList.List<WarToken> l) { var a = new JsonArray(); if (l != null) foreach (var x in l) if (x != null) a.Add(Side(x)); return a; }
            var bm = mgr.WarBattleManager;
            var bl = bm?.GetCurrentBattles();
            if (bl != null)
                foreach (var b in bl)
                {
                    if (b == null || b.isBattleOver) continue;
                    var r = bm.GetBattleTurnResult(b);
                    battles.Add(new JsonObject
                    {
                        ["type"] = b.battleType.ToString(), ["attacker"] = Side(b.attacker), ["defender"] = Side(b.defender),
                        ["attackerSupport"] = Sup(b.attackersSupporters), ["defenderSupport"] = Sup(b.defendersSupporters),
                        ["attack"] = b.totalAttack, ["defence"] = b.totalDefence,
                        ["result"] = r == null ? null : $"{(r.isAttackerWinner ? "attacker" : "defender")} wins by {r.damage}",
                    });
                }
        }
        catch (Exception e) { battles.Add("battles unreadable: " + e.Message); }
        o["battles"] = battles;
        // How open each city of the enemy's is to the player's quick ways in, by the game's own checks: an air strike
        // (its defence gone for the turn), paratroopers dropped next to it, and what defends it.
        var cover = new JsonArray();
        var tm = mgr.WarTokenManager;
        try
        {
            bool CanSup(WarToken k) { try { return k.CanSupport(); } catch { return false; } }
            foreach (var t in mgr.WarTileManager.allTiles.ToArray())
            {
                var k = t?.GetCurrentToken();
                if (k == null || !t.gameObject.activeInHierarchy || !k.IsCity() || k.allegiance != WarToken.WarAllegiance.Enemy) continue;
                var adj = t.adjacentWarTiles?.ToArray().Where(x => x != null && x.gameObject.activeInHierarchy).ToList() ?? new();
                int sup = 0; var guards = new List<string>(); int drops = 0; bool bomb = false;
                foreach (var x in adj)
                {
                    var n = x.GetCurrentToken();
                    if (n != null && n.allegiance == WarToken.WarAllegiance.Enemy && !n.IsDead())
                    {
                        if (CanSup(n)) sup += n.GetCurrentLandSupport();
                        if (n.IsNavalUnit()) guards.Add($"{n.warUnitTypeData?.name} on {x.currentWarTileData?.tileName}");
                    }
                }
                try { tm.ToggleBombingMode(true); bomb = k.IsBombableByPlayer(); } finally { tm.ToggleBombingMode(false); }
                try { tm.ToggleParatrooperMode(true); drops = adj.Count(x => x.CanPlayerDeployParatrooper()); } finally { tm.ToggleParatrooperMode(false); }
                cover.Add(new JsonObject
                {
                    ["tile"] = t.currentWarTileData?.tileName, ["city"] = k.warUnitTypeData?.name, ["organization"] = k.GetRemainingOrganization(),
                    ["defence"] = k.GetCurrentDefence(), ["supplied"] = t.IsSupplied(), ["supporters"] = sup, ["guardShips"] = Strs(guards),
                    ["antiAirCover"] = t.IsInAntiAirProtection() || t.IsAntiAirTile(), ["coastalArtillery"] = t.IsCoastalArtilleryTile(),
                    ["bombableByPlayer"] = bomb, ["paratrooperDropTilesNextToIt"] = drops,
                });
            }
        }
        catch (Exception e) { cover.Add("city cover unreadable: " + e.Message); }
        o["cityCover"] = cover;
        // What each of the player's units can do now (target tile and action), for writing a war's "order" actions.
        var can = new JsonObject();
        try
        {
            foreach (var k in tm.GetWarTokens().ToArray())
            {
                if (k == null || k.allegiance != WarToken.WarAllegiance.Player || k.IsCity() || k.IsDead()) continue;
                k.SetAvailableActions();
                var l = new List<string>();
                if (k.currentAvailableActions != null)
                    foreach (var a in k.currentAvailableActions.ToArray())
                        if (a?.tile != null && a.actionType != WarToken.TokenActionType.None) l.Add($"{a.actionType} {a.tile.currentWarTileData?.tileName}");
                can[$"{k.currentWarTile?.currentWarTileData?.tileName} {k.warUnitTypeData?.name}"] = Strs(l);
            }
            tm.DeselectAllTokens();
        }
        catch (Exception e) { can["error"] = e.Message; }
        o["playerActions"] = can;
        // Terrain bonuses as the game finds them for each mod unit type and for its base, on the board's first
        // mountain and fort tiles: a copy should get what its base gets.
        var terr = new JsonArray();
        try
        {
            var board = mgr.WarTileManager.allTiles.ToArray().Where(t => t != null && t.currentWarTileData != null).ToList();
            var spots = new List<(string what, WarTile t)>();
            var m = board.FirstOrDefault(t => t.currentWarTileData.groundType.ToString() == "Mountain"); if (m != null) spots.Add(("mountain", m));
            var f1 = board.FirstOrDefault(t => t.fortLevel == 1); if (f1 != null) spots.Add(("fort 1", f1));
            var f2 = board.FirstOrDefault(t => t.fortLevel == 2); if (f2 != null) spots.Add(("fort 2", f2));
            string Sum(WarTile t, WarUnitTypeData u)
            {
                var fx = t.GetAllWarTileEffects(u);
                if (fx == null || fx.Count == 0) return "none";
                int a = 0, d = 0, ls = 0;
                foreach (var e in fx) if (e != null) { a += e.attackModifier; d += e.defenceModifier; ls += e.landSupportModifier; }
                return $"attack {a:+0;-0;0}, defence {d:+0;-0;0}, land support {ls:+0;-0;0}";
            }
            foreach (var (n, spec) in Kit.UnitTypes)
            {
                var u = UnitBridge.Get(n); var b = UnitBridge.GameUnit(spec.Base);
                if (u == null || b == null) continue;
                foreach (var (what, t) in spots)
                    terr.Add($"{n} on {what} ({t.currentWarTileData.tileName}): {Sum(t, u)}; its base {spec.Base}: {Sum(t, b)}");
            }
        }
        catch (Exception e) { terr.Add("terrain unreadable: " + e.Message); }
        o["terrain"] = terr;
        try { o["playerAir"] = $"air strike {(!wf.CanPlayerAirStrike() ? "none left" : wf.currentAirStrikeCooldown > 0 ? $"in {wf.currentAirStrikeCooldown} turn(s)" : "ready")}, air support {(!wf.CanPlayerAirSupport() ? "none" : wf.currentAirSupportCooldown > 0 ? $"in {wf.currentAirSupportCooldown} turn(s)" : $"ready (+{wf.GetPlayerAirSupportValue()})")}"; } catch { }
        var objs = new JsonArray();
        var om = mgr.WarObjectiveManager;
        var list = om?.GetAllObjectives();
        if (list != null)
            foreach (var x in list)
                if (x != null && (x.state != WarObjectiveData.WarObjectiveState.Inactive || Watched(x.name)))
                    objs.Add(new JsonObject { ["name"] = x.name, ["title"] = x.ObjectiveName, ["tile"] = x.tileName, ["state"] = x.state.ToString(), ["onComplete"] = x.onComplete });
        o["objectives"] = objs;
        var sl = new JsonArray();
        var op = mgr.WarOperationManager?.GetCurrentOperation()?.warOperationData;
        if (op?.supplyLines != null) foreach (var s in op.supplyLines) if (s?.tileNames != null) sl.Add(Strs(s.tileNames.ToArray()));
        o["supplyLines"] = sl;
        return o;
    }
}
