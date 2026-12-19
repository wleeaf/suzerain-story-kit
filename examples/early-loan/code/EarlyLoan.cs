// Early Loan: when the MFI loan decisions show, and the one effect the game's own instructions can't say.
// The decisions themselves (texts, options, their instructions) are data: data/DecisionData.json, as the editor makes.
public class EarlyLoan : StoryCode
{
    const string Loan = "EarlyLoan_Turn03_MfiLoan";
    const string Repayment = "EarlyLoan_Turn09_MfiRepayment";

    public override void Start()
    {
        // Each step, offer a decision when its time has come and it hasn't been offered yet.
        Story.StepStarted += () =>
        {
            if (!Story.IsSordland) return;
            if (Story.Turn == 3 && Story.Step == 1 && !Answered(Loan, "Taken", "Declined"))
                Story.Enable(Loan);
            if (Story.Turn == 9 && Story.Step == 2 && Vars.Bool("EarlyLoan.Taken") && !Answered(Repayment, "Repaid", "RepaymentDeclined"))
                Story.Enable(Repayment);
        };

        // Public opinion takes the hit only when the media isn't under control.
        Story.DecisionFinished += d =>
        {
            if (!d.Is(Loan) || !d.Chose(0)) return;
            bool mediaControlled = Vars.Bool("BaseGame.Situation_Law_MediaCensored") || Vars.Bool("BaseGame.Situation_Law_MediaBias");
            if (!mediaControlled) Vars.Add("BaseGame.Public_Opinion", -3);
            Log.Info($"Loan taken; public opinion {(mediaControlled ? "spared (the media is controlled)" : "-3")}.");
        };
    }

    static bool Answered(string decision, string yes, string no) =>
        Story.IsDone(decision) || Story.IsWaiting(decision) || Vars.Bool("EarlyLoan." + yes) || Vars.Bool("EarlyLoan." + no);
}
