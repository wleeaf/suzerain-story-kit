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

    /// <summary>Set when the game puts up the button that ends the phase (PtWarEndButton). The same continue panel is
    /// the main map's end-turn button, so "the continue panel is showing" alone does not mean the phase is over.</summary>
    public static bool EndButtonShown;

    static Managers Mgr => Managers.Instance;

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
                _deployedFragment = frag; _deployedFor = Phase;
                int n = Deploy(dp, say);
                shot("deployed");
                probe("deployed");
                say($"War: deployed {n} unit(s); begin the operation");
                wait = 3;
                return true;
            }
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

    static int Deploy(WarDeploymentPanel dp, Action<string> say)
    {
        var tiles = Mgr?.WarTileManager?.allTiles;
        var units = dp.availableDeploymentUnits;
        if (tiles == null || units == null) return 0;
        int placed = 0;
        foreach (var u in units.ToArray())
        {
            if (u == null) continue;
            string totalVar = u.unitTotalCountVariableName;
            for (int guard = 0; guard < 20; guard++)
            {
                int before = Count(totalVar);
                if (!string.IsNullOrEmpty(totalVar) && before <= 0) break;
                dp.OnDeploymentUnitSelected(u);
                WarTile target = null;
                // Front tiles first, so the army stands where the fighting is.
                foreach (var t in tiles.ToArray().OrderByDescending(t => t.IsBorderTile()))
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

    /// <summary>Takes a tile for the player without a battle (see the class summary).</summary>
    public static string Capture(string tileName)
    {
        var m = Mgr;
        var tile = m?.WarTileManager?.allTiles?.ToArray().FirstOrDefault(t => t?.currentWarTileData?.tileName == tileName);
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
}

[HarmonyPatch(typeof(WarFlowManager), nameof(WarFlowManager.ShowEndWarFragmentButton))]
static class PtWarEndButton { static void Postfix() => PlaytestWar.EndButtonShown = true; }
