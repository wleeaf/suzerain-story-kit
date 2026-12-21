using HarmonyLib;
using Il2Cpp;
using UnityEngine;

namespace ModKit.Runtime;

/// <summary>
/// The playtest on the war map: deploys the army on the deployment panel, ends war turns, takes tiles the flag file
/// names (a test shortcut, not a battle: the defender is removed, the tile and a city change hands with the game's own
/// calls, so capture events, objectives and the captured-city count run as after a battle), and ends the phase.
/// </summary>
static class PlaytestWar
{
    static int _deployedFor = -1, _endedTurn = -1, _endedPhase = -1;
    static string _deployedFragment;
    static int _beginClicks;

    /// <summary>Set when the game puts up the button that ends the phase (PtWarEndButton). The same continue panel is
    /// the main map's end-turn button, so "the continue panel is showing" alone does not mean the phase is over.</summary>
    public static bool EndButtonShown;

    static Managers Mgr => Managers.Instance;

    /// <summary>The game was loaded again in the same session (a checkpoint): its phases are fought again from the start.</summary>
    public static void Reset() { _deployedFor = _endedTurn = _endedPhase = -1; _deployedFragment = null; _beginClicks = 0; EndButtonShown = false; }

    public static bool OnWarMap()
    {
        try
        {
            var m = Mgr;
            return m?.WarFlowManager?.currentWarFragmentData != null && m.MapManager != null && m.MapManager.GetCurrentMapType() == MapConfiguration.MapType.War;
        }
        catch { return false; }
    }

    public static string Where()
    {
        var wf = Mgr?.WarFlowManager;
        return wf == null ? "" : $"phase {wf.currentPhaseNo} war turn {wf.GetCurrentWarTurn()}";
    }

    /// <summary>The deployment panel is up and the driver has not deployed this phase's army yet.</summary>
    public static bool Deploying()
    {
        var dp = UnityEngine.Object.FindObjectOfType<WarDeploymentPanel>();
        return dp != null && dp.IsShowing() && (_deployedFragment != Mgr?.WarFlowManager?.currentWarFragmentData?.NameInDatabase || _deployedFor != Phase);
    }

    public static int Phase => Mgr?.WarFlowManager?.currentPhaseNo ?? 0;
    public static int Turn => Mgr?.WarFlowManager?.GetCurrentWarTurn() ?? 0;

    /// <summary>The player can act: the operation runs, no enemy moves are being shown and the HUD takes input.</summary>
    public static bool PlayerTurn()
    {
        var wf = Mgr?.WarFlowManager;
        if (wf == null || !wf.IsSetupFinished() || !wf.IsInOperationPhase() || wf.IsDisplayingEnemyMoves() || wf.IsWarFlowPaused()) return false;
        if (wf.GetWarState() != WarFlowManager.WarState.Operation) return false;
        var hud = UnityEngine.Object.FindObjectOfType<WarHUDPanel>();
        return hud == null || hud.IsInteractable();
    }

    /// <summary>Why it isn't the player's turn, for a playtest that waits too long: the flow's state and what the HUD
    /// and the deployment panel show.</summary>
    public static string Why()
    {
        var wf = Mgr?.WarFlowManager;
        if (wf == null) return "no war flow";
        var hud = UnityEngine.Object.FindObjectOfType<WarHUDPanel>();
        var dp = UnityEngine.Object.FindObjectOfType<WarDeploymentPanel>();
        var tiles = Mgr.WarTileManager?.GetEnabledTiles()?.ToArray() ?? Array.Empty<WarTile>();
        var hidden = tiles.Count(t => t != null && !t.gameObject.activeInHierarchy);
        var emptyFront = tiles.Where(t => t != null && t.IsBorderTile() && t.GetCurrentToken() == null).Select(t => t.currentWarTileData?.tileName ?? t.name).ToList();
        return $"{Where()}, state {wf.GetWarState()}, setup finished {wf.IsSetupFinished()}, operation phase {wf.IsInOperationPhase()}, " +
            $"enemy moves {wf.IsDisplayingEnemyMoves()}, paused {wf.IsWarFlowPaused()}, HUD {(hud == null ? "none" : hud.IsInteractable() ? "takes input" : "takes no input")}, " +
            $"deployment panel {(dp != null && dp.IsShowing() ? "showing" : "closed")}; {tiles.Length} enabled tile(s){(hidden > 0 ? $", {hidden} of them not on the table" : "")}" +
            $"{(emptyFront.Count > 0 ? $"; front tiles with no unit: {string.Join(", ", emptyFront.Take(12))}" : "")}";
    }

    /// <summary>One step of war play. Returns false when there is nothing to do on the war map now.</summary>
    public static bool Step(Action<string> say, Action<string> probe, Action<string> shot, out float wait)
    {
        wait = 2;
        var wf = Mgr?.WarFlowManager;
        if (wf == null) return false;

        var dp = UnityEngine.Object.FindObjectOfType<WarDeploymentPanel>();
        if (dp != null && dp.IsShowing())
        {
            var frag = wf.currentWarFragmentData?.NameInDatabase;
            if (_deployedFragment != frag || _deployedFor != Phase)
            {
                _deployedFragment = frag; _deployedFor = Phase; _beginClicks = 0;
                int n = Deploy(dp, say);
                shot("deployed");
                probe("deployed");
                // The war's dice (an attack's random swing, a supporter that doesn't come) from the run's seed, so a
                // scripted war plays the same way every run.
                UnityEngine.Random.InitState(Playtest.Seed * 100 + Phase);
                say($"War: deployed {n} unit(s); begin the operation (dice seeded {Playtest.Seed * 100 + Phase})");
                wait = 3;
                return true;
            }
            if (++_beginClicks > 1) say($"War: the deployment panel is still up after begin ({Why()})");
            dp.OnBeginOperationClick();
            wait = 5;
            return true;
        }

        var cont = UnityEngine.Object.FindObjectOfType<ContinueButtonPanel>();
        if (EndButtonShown && cont != null && cont.IsShowing() && wf.IsShowingEndWarFragmentButton())
        {
            EndButtonShown = false;
            if (_endedPhase != Phase)
            {
                _endedPhase = Phase;
                shot("phase_end");
                probe($"phase{Phase}-end");
            }
            say($"War: end of the phase ({Where()}); continue");
            cont.OnContinueButtonClick();
            wait = 8;
            return true;
        }
        return false;
    }

    /// <summary>Ends the war turn once per turn; returns true if it did.</summary>
    public static bool EndTurn(Action<string> say)
    {
        var wf = Mgr?.WarFlowManager;
        int key = Phase * 1000 + Turn;
        if (wf == null || _endedTurn == key) return false;
        _endedTurn = key;
        say($"War: end turn ({Where()})");
        wf.EndWarTurn();
        return true;
    }

    /// <summary>"place" action: units put on chosen deployment tiles before the rest are deployed.</summary>
    public static readonly List<string> Placements = new();

    static int Deploy(WarDeploymentPanel dp, Action<string> say)
    {
        var tiles = Mgr?.WarTileManager?.allTiles;
        var units = dp.availableDeploymentUnits;
        if (tiles == null || units == null) return 0;
        int placed = 0;
        // The run's own placements first ("place": ["LandUnit_Special_HouseAzaro>80"]), as a player picks who stands where.
        foreach (var pl in Placements)
        {
            var parts = pl.Split('>', StringSplitOptions.TrimEntries);
            var u = parts.Length == 2 ? units.ToArray().FirstOrDefault(x => x != null && x.name == parts[0]) : null;
            var t = parts.Length == 2 ? TileNamed(parts[1]) : null;
            if (u == null || t == null) { say($"War: place {pl}: no {(u == null ? "such unit to deploy" : "such tile")}"); continue; }
            dp.OnDeploymentUnitSelected(u);
            if (t.GetCurrentToken() != null || !t.IsInitialDeploymentTile() || !t.IsSelectedDeploymentUnitDeployableToTile()) { say($"War: place {pl}: the tile doesn't take it"); continue; }
            dp.DeployToken(u, t);
            if (t.GetCurrentToken() != null) { placed++; say($"War: placed {u.name} on {parts[1]}"); }
        }
        Placements.Clear();
        // The mods' own unit types first, so a test sees them on the board.
        foreach (var u in units.ToArray().OrderBy(x => x != null && Kit.UnitTypes.ContainsKey(x.name) ? 0 : 1))
        {
            if (u == null) continue;
            string totalVar = u.unitTotalCountVariableName;
            for (int guard = 0; guard < 20; guard++)
            {
                int before = Count(totalVar);
                if (!string.IsNullOrEmpty(totalVar) && before <= 0) break;
                dp.OnDeploymentUnitSelected(u);
                WarTile target = null;
                // Front tiles first, so the army stands where the fighting is; in an assault, the tiles nearest its cities.
                var order = PlaytestAssault.Active ? PlaytestAssault.ByDistance(tiles.ToArray().ToList()) : tiles.ToArray().OrderByDescending(t => t.IsBorderTile());
                foreach (var t in order)
                    if (t != null && t.gameObject.activeInHierarchy && t.GetCurrentToken() == null && t.IsInitialDeploymentTile() && t.IsSelectedDeploymentUnitDeployableToTile()) { target = t; break; }
                if (target == null) break;
                dp.DeployToken(u, target);
                if (target.GetCurrentToken() == null) break;
                placed++;
                if (string.IsNullOrEmpty(totalVar) || Count(totalVar) >= before) break;   // no count to spend: one of each
            }
        }
        try { dp.CancelUnitDeployment(); } catch { }
        return placed;
    }

    static int Count(string v)
    {
        try { return string.IsNullOrEmpty(v) ? 0 : VeinsLuaHelper.GetVariable(v).AsInt; } catch { return 0; }
    }

    /// <summary>The tile of that name on the board now (the tile manager also keeps the tiles of other operations,
    /// switched off).</summary>
    static WarTile TileNamed(string name) => Mgr?.WarTileManager?.allTiles?.ToArray().FirstOrDefault(t => t != null && t.gameObject.activeInHierarchy && t.currentWarTileData?.tileName == name);
    static string Describe(WarToken t) => t == null ? "nothing" : $"{(t.allegiance == WarToken.WarAllegiance.Player ? "our" : "enemy")} {t.warUnitTypeData?.name} (organization {t.GetRemainingOrganization()})";

    /// <summary>A war order as the player gives it: the player's token on one tile does what it can to another tile
    /// (the game's own action for that tile: move, start a battle, support, overrun, ...). "A>B".</summary>
    public static string Order(string order)
    {
        var parts = order.Split('>', StringSplitOptions.TrimEntries);
        if (parts.Length != 2) return $"{order}: write it as \"from>to\"";
        if (parts.Length == 2 && (parts[0] == "bomb" || parts[0] == "air")) return Air(parts[0] == "bomb", parts[1]);
        var a = TileNamed(parts[0]); var b = TileNamed(parts[1]);
        if (a == null || b == null) return $"{order}: no tile {(a == null ? parts[0] : parts[1])} on the board";
        var tok = a.GetCurrentToken();
        if (tok == null || tok.allegiance != WarToken.WarAllegiance.Player) return $"{order}: no player unit on tile {parts[0]} ({Describe(tok)})";
        return Act(tok, b);
    }

    /// <summary>"bomb>T": an air strike on the enemy unit on tile T; "air>T": air support for the player's unit on T
    /// (in a battle), both as the game's buttons give them (cooldown and anti-air checked by the game).</summary>
    static string Air(bool bomb, string tile)
    {
        var t = TileNamed(tile);
        var tok = t?.GetCurrentToken();
        if (tok == null) return $"{(bomb ? "bomb" : "air")}>{tile}: no unit on tile {tile}";
        var wf = Mgr.WarFlowManager;
        bool ready, can = false;
        if (bomb)
        {
            ready = wf.CanPlayerAirStrike() && wf.currentAirStrikeCooldown <= 0;
            if (!ready) return $"bomb>{tile}: no air strike ready (cooldown {wf.currentAirStrikeCooldown} turn(s))";
            try { Mgr.WarTokenManager.ToggleBombingMode(true); can = tok.IsBombableByPlayer(); if (can) tok.Bomb(); }
            finally { try { Mgr.WarTokenManager.ToggleBombingMode(false); } catch { } }
            return can ? $"bomb>{tile}: air strike on {Describe(tok)}" : $"bomb>{tile}: {Describe(tok)} can't be bombed (anti-air)";
        }
        ready = wf.CanPlayerAirSupport() && wf.currentAirSupportCooldown <= 0;
        if (!ready) return $"air>{tile}: no air support ready (cooldown {wf.currentAirSupportCooldown} turn(s))";
        int v = wf.GetPlayerAirSupportValue();
        try { Mgr.WarTokenManager.ToggleAirSupportMode(true); can = tok.IsAirSupportableByPlayer(); if (can) tok.AirSupport(); }
        finally { try { Mgr.WarTokenManager.ToggleAirSupportMode(false); } catch { } }
        return can ? $"air>{tile}: air support +{v} for {Describe(tok)}" : $"air>{tile}: no air support for {Describe(tok)} (anti-air)";
    }

    static string Act(WarToken tok, WarTile b)
    {
        Mgr.WarTokenManager.SelectToken(tok);
        tok.SetAvailableActions();
        var act = tok.GetAvailableActionToTile(b);
        var from = tok.currentWarTile?.currentWarTileData?.tileName;
        var to = b.currentWarTileData?.tileName;
        if (act == null || act.actionType == WarToken.TokenActionType.None)
        { Mgr.WarTokenManager.DeselectAllTokens(); return $"{from}>{to}: {Describe(tok)} can't act on tile {to} now (holds {Describe(b.GetCurrentToken())})"; }
        var target = Describe(b.GetCurrentToken());
        tok.ExecuteAction(act);
        Mgr.WarTokenManager.DeselectAllTokens();
        return $"{from}>{to}: {Describe(tok)} → {act.actionType} on tile {to} ({b.GetTileAllegiance()}, {target})";
    }

    /// <summary>Every player token of a unit type acts once: it attacks an adjacent enemy if it can, else moves into an
    /// adjacent enemy tile, else into any free adjacent tile.</summary>
    public static List<string> Fight(string unitType)
    {
        var lines = new List<string>();
        var toks = Mgr?.WarTokenManager?.GetWarTokens()?.ToArray().Where(t => t != null && t.allegiance == WarToken.WarAllegiance.Player && t.warUnitTypeData?.name == unitType).ToList() ?? new();
        if (toks.Count == 0) { lines.Add($"{unitType}: no player unit of that type on the board"); return lines; }
        foreach (var tok in toks)
        {
            tok.SetAvailableActions();
            var acts = tok.currentAvailableActions?.ToArray().Where(a => a?.tile != null && a.actionType != WarToken.TokenActionType.None).ToList() ?? new();
            int Rank(WarToken.TokenAction a) => a.actionType switch
            {
                WarToken.TokenActionType.StartBattle => 0, WarToken.TokenActionType.Overrun => 1,
                WarToken.TokenActionType.Move when a.tile.GetTileAllegiance() == WarToken.WarAllegiance.Enemy => 2,
                WarToken.TokenActionType.Move => 3, _ => 9,
            };
            var best = acts.OrderBy(Rank).FirstOrDefault();
            if (best == null || Rank(best) == 9) { lines.Add($"{Describe(tok)} on {tok.currentWarTile?.currentWarTileData?.tileName}: nothing to do ({acts.Count} action(s))"); continue; }
            lines.Add(Act(tok, best.tile));
        }
        return lines;
    }

    /// <summary>Takes a tile for the player without a battle (see the class summary).</summary>
    public static string Capture(string tileName)
    {
        var m = Mgr;
        var tile = TileNamed(tileName);
        if (tile == null) return $"{tileName}: no such tile on the board";
        var before = tile.GetTileAllegiance();
        var tok = tile.GetCurrentToken();
        string what = "empty";
        if (tok != null && tok.allegiance == WarToken.WarAllegiance.Enemy)
        {
            if (tok.IsCity()) { tok.SetTokenAllegiance(WarToken.WarAllegiance.Player); what = $"city {tok.warUnitTypeData?.name} taken"; }
            else { m.WarTokenManager.DestroyToken(tok); what = $"{tok.warUnitTypeData?.name} removed"; }
        }
        tile.SetTileAllegiance(WarToken.WarAllegiance.Player, true);   // runs the capture events and objectives
        return $"{tileName}: {before} -> {tile.GetTileAllegiance()} ({what})";
    }

    /// <summary>The enemy takes a tile: a player city on it changes sides, any other player token is removed; the tile's
    /// capture events run as when the enemy takes it in play.</summary>
    public static string Lose(string tileName)
    {
        var m = Mgr;
        var tile = TileNamed(tileName);
        if (tile == null) return $"{tileName}: no such tile on the board";
        var before = tile.GetTileAllegiance();
        var tok = tile.GetCurrentToken();
        string what = "empty";
        if (tok != null && tok.allegiance == WarToken.WarAllegiance.Player)
        {
            if (tok.IsCity()) { tok.SetTokenAllegiance(WarToken.WarAllegiance.Enemy); what = $"city {tok.warUnitTypeData?.name} lost"; }
            else { m.WarTokenManager.DestroyToken(tok); what = $"{tok.warUnitTypeData?.name} removed"; }
        }
        tile.SetTileAllegiance(WarToken.WarAllegiance.Enemy, true);
        return $"{tileName}: {before} -> {tile.GetTileAllegiance()} ({what})";
    }
}

/// <summary>
/// The playtest's assault ("assault": "1,4,3,2"): a greedy player who spends every action point of every war turn on
/// taking the named cities as fast as the board allows, to test a war's difficulty. Each step it scores every action
/// every player unit can take (the game's own list for the unit) and takes the best: attacks and overruns on a city
/// first, then on tiles nearer a city, ships supporting a battle from the sea, units moving closer; it ends its turn
/// when the points are spent or nothing brings it closer. No reloads: the dice fall as they fall.
/// </summary>
static class PlaytestAssault
{
    static List<string> _targets;
    static int _turnKey = -1;
    static readonly HashSet<IntPtr> _spent = new();
    static readonly HashSet<string> _told = new();
    static int _steps;

    static Managers Mgr => Managers.Instance;
    public static bool Active => _targets != null;

    public static void Start(string targets) { _targets = targets.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList(); _turnKey = -1; }
    public static void Stop() { _targets = null; }

    static string Name(WarTile t) => t?.currentWarTileData?.tileName ?? t?.name ?? "?";

    /// <summary>Steps (land or sea) from every tile to the nearest target city the enemy still holds: land units walk
    /// over land, ships sail to a sea tile next to the city.</summary>
    static Dictionary<IntPtr, int> Distances(List<WarTile> tiles, bool sea)
    {
        var d = new Dictionary<IntPtr, int>();
        var q = new Queue<WarTile>();
        foreach (var t in tiles)
        {
            if (!_targets.Contains(Name(t)) || t.GetTileAllegiance() == WarToken.WarAllegiance.Player) continue;
            if (!sea) { d[t.Pointer] = 0; q.Enqueue(t); }
            else if (t.adjacentWarTiles != null)
                foreach (var a in t.adjacentWarTiles)
                    if (a != null && a.GetTileType() == WarTile.TileType.Sea && !d.ContainsKey(a.Pointer)) { d[a.Pointer] = 0; q.Enqueue(a); }
        }
        while (q.Count > 0)
        {
            var t = q.Dequeue();
            if (t.adjacentWarTiles == null) continue;
            foreach (var a in t.adjacentWarTiles)
            {
                if (a == null || !a.gameObject.activeInHierarchy || d.ContainsKey(a.Pointer)) continue;
                if ((a.GetTileType() == WarTile.TileType.Sea) != sea) continue;
                d[a.Pointer] = d[t.Pointer] + 1; q.Enqueue(a);
            }
        }
        return d;
    }

    /// <summary>The tiles nearest the assault's cities first (land tiles by land, sea tiles by sea), for the deployment.</summary>
    public static IEnumerable<WarTile> ByDistance(List<WarTile> all)
    {
        var tiles = all.Where(t => t != null && t.gameObject.activeInHierarchy && t.currentWarTileData != null).ToList();
        var land = Distances(tiles, false); var sea = Distances(tiles, true);
        return tiles.OrderBy(t => (t.GetTileType() == WarTile.TileType.Sea ? sea : land).TryGetValue(t.Pointer, out var v) ? v : 99);
    }

    /// <summary>One step of the assault: true when it acted (or ended the turn's work) and the driver should wait.</summary>
    public static bool Step(Action<string> say, out float wait)
    {
        wait = 2.5f;
        if (_targets == null) return false;
        var wf = Mgr?.WarFlowManager;
        if (wf == null) return false;
        int key = PlaytestWar.Phase * 1000 + PlaytestWar.Turn;
        if (_turnKey == -key) return false;          // this turn's assault is over
        if (_turnKey != key) { _turnKey = key; _spent.Clear(); _steps = 0; }
        if (Mgr.WarTokenManager.IsAnyTokenMoving()) { wait = 1; return true; }
        int ap = wf.GetCurrentActionPoints();
        var tiles = Mgr.WarTileManager.allTiles.ToArray().Where(t => t != null && t.gameObject.activeInHierarchy && t.currentWarTileData != null).ToList();
        string Held() => string.Join(", ", _targets.Select(n => $"{n} {(tiles.FirstOrDefault(t => Name(t) == n)?.GetTileAllegiance() == WarToken.WarAllegiance.Player ? "ours" : "theirs")}"));
        if (ap <= 0 || ++_steps > 30)
        {
            _turnKey = -key;
            say($"Assault: {PlaytestWar.Where()} done ({(ap <= 0 ? "no action points left" : "step limit")}); cities: {Held()}");
            return false;
        }
        var land = Distances(tiles, false); var sea = Distances(tiles, true);
        int D(Dictionary<IntPtr, int> m, WarTile t) => t != null && m.TryGetValue(t.Pointer, out var v) ? v : 99;
        (WarToken tok, WarToken.TokenAction act, double score) best = (null, null, 0);
        bool Target(WarTile t) => t != null && _targets.Contains(Name(t)) && t.GetTileAllegiance() != WarToken.WarAllegiance.Player;
        bool Guard(WarTile t) => t?.adjacentWarTiles != null && t.adjacentWarTiles.ToArray().Any(Target);   // a sea tile next to a target city
        var battles = new List<WarBattleManager.WarBattle>();
        try { var bl = Mgr.WarBattleManager?.GetCurrentBattles(); if (bl != null) foreach (var x in bl) if (x != null && !x.isBattleOver) battles.Add(x); } catch { }
        WarBattleManager.WarBattle BattleAt(WarTile t) => battles.FirstOrDefault(x => x.defender?.currentWarTile?.Pointer == t.Pointer || x.attacker?.currentWarTile?.Pointer == t.Pointer);
        bool Losing(WarBattleManager.WarBattle x, bool asAttacker) { try { var r = Mgr.WarBattleManager.GetBattleTurnResult(x); return r != null && r.isAttackerWinner != asAttacker; } catch { return false; } }
        // Before attacking a city, what this turn's action points can put against it: the strongest unit next to it
        // attacking, the best of the rest (ships offshore included) supporting, against its defence, the supply bonus
        // and every enemy next to it that could support it. A city is only attacked when that wins; until then the units
        // gather round it and the enemies that would support it are fought first.
        bool CanSup(WarToken k) { try { return k.CanSupport(); } catch { return false; } }
        var ready = new HashSet<IntPtr>();
        var near = new HashSet<IntPtr>();   // tiles next to a target city
        foreach (var c in tiles.Where(Target))
        {
            var ct = c.GetCurrentToken();
            var adj = c.adjacentWarTiles?.ToArray().Where(x => x != null).ToList() ?? new();
            foreach (var x in adj) near.Add(x.Pointer);
            if (ct == null) { ready.Add(c.Pointer); continue; }
            bool bombed = false; try { bombed = ct.IsBombed(); } catch { }
            int own = bombed ? 0 : ct.GetCurrentDefence();   // supply's bonus included
            int def = own, atk = 0;
            var mine = new List<WarToken>();
            foreach (var x in adj)
            {
                var k = x.GetCurrentToken();
                if (k == null || k.IsDead()) continue;
                if (k.allegiance == WarToken.WarAllegiance.Enemy) { if (CanSup(k)) def += k.GetCurrentLandSupport(); }
                else if (k.allegiance == WarToken.WarAllegiance.Player && !k.IsCity()) mine.Add(k);
            }
            var a0 = mine.Where(k => !k.IsNavalUnit()).OrderByDescending(k => k.GetCurrentAttack()).FirstOrDefault();
            if (a0 != null)
                atk = a0.GetCurrentAttack() + mine.Where(k => k != a0 && CanSup(k)).Select(k => k.GetCurrentLandSupport()).OrderByDescending(v => v).Take(Math.Max(0, ap - 1)).Sum();
            if (atk > def) ready.Add(c.Pointer);
            if (_told.Add($"{key}:{Name(c)}")) say($"Assault: {Name(c)} — at most {atk} against {def}{(bombed ? " (bombed)" : "")}{(atk > def ? ": attack" : ": gather first")}");
            // An air strike takes the city's own defence (and its supply bonus) away for the turn: the player's way to
            // open a city the units next to it can't beat, unless anti-air covers it.
            if (atk <= def && a0 != null && ap >= 2 && own > 0 && atk > def - own)
            {
                bool strike = false; try { strike = wf.CanPlayerAirStrike() && wf.currentAirStrikeCooldown <= 0; } catch { }
                if (strike)
                {
                    bool can = false;
                    try { Mgr.WarTokenManager.ToggleBombingMode(true); can = ct.IsBombableByPlayer(); if (can) ct.Bomb(); }
                    catch (Exception e) { say($"Assault: air strike on {Name(c)} failed: {e.Message}"); }
                    finally { try { Mgr.WarTokenManager.ToggleBombingMode(false); } catch { } }
                    if (can) { say($"Assault: air strike on {Name(c)}: its defence {own} → 0 this turn, leaving {def - own} from its supporters against at most {atk}"); wait = 3.5f; return true; }
                    if (_told.Add($"{key}:aa:{Name(c)}")) say($"Assault: {Name(c)} can't be bombed (anti-air)");
                }
            }
            // Air support adds to the attacker, unless the enemy's anti-air covers it.
            if (atk <= def && a0 != null && ap >= 2)
            {
                int air = 0; bool can = false;
                try { if (wf.CanPlayerAirSupport() && wf.currentAirSupportCooldown <= 0) air = wf.GetPlayerAirSupportValue(); } catch { }
                if (air > 0 && atk + air > def)
                {
                    try { Mgr.WarTokenManager.ToggleAirSupportMode(true); can = a0.IsAirSupportableByPlayer(); if (can) a0.AirSupport(); }
                    catch (Exception e) { say($"Assault: air support for {Name(a0.currentWarTile)} failed: {e.Message}"); }
                    finally { try { Mgr.WarTokenManager.ToggleAirSupportMode(false); } catch { } }
                    if (can) { say($"Assault: air support for {a0.warUnitTypeData?.name} on {Name(a0.currentWarTile)}: +{air} against {Name(c)}"); wait = 3.5f; return true; }
                    if (_told.Add($"{key}:as:{Name(c)}")) say($"Assault: no air support next to {Name(c)} (anti-air)");
                }
            }
        }
        foreach (var tok in Mgr.WarTokenManager.GetWarTokens().ToArray())
        {
            if (tok == null || tok.allegiance != WarToken.WarAllegiance.Player || tok.IsCity() || tok.IsDead() || _spent.Contains(tok.Pointer)) continue;
            try { tok.SetAvailableActions(); } catch { continue; }
            var acts = tok.currentAvailableActions;
            if (acts == null) continue;
            bool naval = tok.IsNavalUnit();
            int punch = naval ? tok.GetCurrentLandSupport() : Math.Max(tok.GetCurrentAttack(), tok.GetCurrentLandSupport());
            var from = tok.currentWarTile;
            foreach (var a in acts.ToArray())
            {
                if (a?.tile == null) continue;
                var t = a.tile;
                bool city = Target(t);
                int dt = D(naval ? sea : land, t), df = D(naval ? sea : land, from);
                bool enemyTile = t.GetTileAllegiance() == WarToken.WarAllegiance.Enemy;
                var foe = t.GetCurrentToken();
                var bt = BattleAt(t);
                bool ours = bt?.attacker != null && bt.attacker.allegiance == WarToken.WarAllegiance.Player;
                // The player's way: one city at a time, every support piled into the battle against it, the sea cleared
                // of the ships that guard it first.
                double sc = a.actionType switch
                {
                    WarToken.TokenActionType.Overrun => city ? 300 : near.Contains(t.Pointer) ? 120 : 90 - 3 * dt,
                    WarToken.TokenActionType.Move when city && foe == null => 300,
                    WarToken.TokenActionType.StartBattle when city => ready.Contains(t.Pointer) ? 200 + tok.GetCurrentAttack() : 0,
                    WarToken.TokenActionType.StartBattle when naval => Guard(t) ? 130 + tok.GetCurrentAttack() : 45 - 2 * dt,
                    WarToken.TokenActionType.StartBattle when near.Contains(t.Pointer) && tok.GetCurrentAttack() > (foe?.GetCurrentDefence() ?? 0) => 110 + tok.GetCurrentAttack() - (foe?.GetCurrentDefence() ?? 0),
                    WarToken.TokenActionType.StartBattle => (dt < df || dt <= 1) ? 60 + tok.GetCurrentAttack() - (foe?.GetCurrentDefence() ?? 0) : 25,
                    WarToken.TokenActionType.Move when dt == (naval ? 0 : 1) && df > dt => 100 + 5 * punch,
                    WarToken.TokenActionType.SupportAttacker or WarToken.TokenActionType.SupportLandBattleAttackerFromSea when ours =>
                        (Target(bt.defender?.currentWarTile) ? 250 : Losing(bt, true) ? 90 : 55) + (naval ? tok.GetCurrentLandSupport() : 0),
                    WarToken.TokenActionType.SupportDefender or WarToken.TokenActionType.SupportLandBattleDefenderFromSea => bt != null && Losing(bt, false) ? 70 : 20,
                    WarToken.TokenActionType.Move when enemyTile => dt < df ? 65 - 3 * dt : 30,
                    WarToken.TokenActionType.Move when dt < df => (naval ? 25 : 20) + (naval ? 5 : 4) * (df - dt),
                    _ => 0,
                };
                if (sc > best.score) best = (tok, a, sc);
            }
        }
        if (best.tok == null)
        {
            _turnKey = -key;
            say($"Assault: {PlaytestWar.Where()} nothing brings a city closer with {ap} action point(s) left; cities: {Held()}");
            return false;
        }
        var target = best.act.tile;
        var line = $"{best.tok.warUnitTypeData?.name} on {Name(best.tok.currentWarTile)} → {best.act.actionType} {Name(target)} ({target.GetTileAllegiance()}, {target.GetCurrentToken()?.warUnitTypeData?.name ?? "empty"}; score {best.score:0})";
        try
        {
            Mgr.WarTokenManager.SelectToken(best.tok);
            best.tok.ExecuteAction(best.act);
            Mgr.WarTokenManager.DeselectAllTokens();
        }
        catch (Exception e) { line += " failed: " + e.Message; }
        int after = wf.GetCurrentActionPoints();
        if (after >= ap) _spent.Add(best.tok.Pointer);   // it cost nothing: don't pick it again this turn
        say($"Assault: {line}; action points {ap} → {after}");
        wait = 3.5f;
        return true;
    }
}

[HarmonyPatch(typeof(WarFlowManager), nameof(WarFlowManager.ShowEndWarFragmentButton))]
static class PtWarEndButton { static void Postfix() => PlaytestWar.EndButtonShown = true; }
