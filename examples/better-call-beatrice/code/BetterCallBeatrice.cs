// Better Call Beatrice: opens two of the game's own Rumburg events by setting the variables that gate them, every time
// the game checks the step (StepEvaluating), so the gate holds when the event's turn comes.
public class BetterCallBeatrice : StoryCode
{
    public override void Start()
    {
        bool reparations = Settings.Bool("reparations", true, "Turn 9: Rumburg's reparations proposal is always available");
        bool queenCall = Settings.Bool("queenCall", true, "Turn 10: the Queen of Rumburg calls, unless war on Rumburg was declared");

        Story.StepEvaluating += () =>
        {
            if (!Story.IsSordland) return;
            if (reparations && Story.Turn == 9 && !Vars.Bool("BaseGame.Enable_RumburgPeaceSummit"))
            {
                Vars.Set("BaseGame.Enable_RumburgPeaceSummit", true);
                Log.Info("Turn 9: the reparations proposal is available.");
            }
            if (queenCall && Story.Turn == 10)
            {
                bool call = !Vars.Bool("BaseGame.RumburgIncident_DeclareWar");
                if (Vars.Bool("BaseGame.Enable_QueenPhoneCall") != call)
                {
                    Vars.Set("BaseGame.Enable_QueenPhoneCall", call);
                    Log.Info(call ? "Turn 10: the Queen will call." : "Turn 10: no call (war on Rumburg was declared).");
                }
            }
        };
    }
}
