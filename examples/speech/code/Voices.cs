// Which voice reads whom: the characters' names in the game's data, from the original Speech Mod's catalogue
// (Copyright (c) 2026 Arbitality, MIT; see README.md). Everyone else not listed is read by the male voice; the narrator
// and the player's italic thoughts by the narrator voice.
static class Voices
{
    public static readonly HashSet<string> Female = new(StringComparer.Ordinal)
    {
        "Alma Saltana",
        "Angelica Sazon",
        "Beatrice Livingston",
        "Beatrice Livingston (R)",
        "Ciara Walda",
        "Daria de Rava",
        "Deana",
        "Edith Agnoc",
        "Elena Werner",
        "Estela Toras",
        "Evelyn Vectern",
        "Gloria Tory",
        "Isabel Edmonds",
        "Katarina Horten",
        "Leona Sazon",
        "Lileas Graf",
        "Livia Suno",
        "Lucita Azaro",
        "Manoly Suheil",
        "Monica",
        "Nia Morgna",
        "Vina Toras",
    };

    public static readonly HashSet<string> Narrator = new(StringComparer.Ordinal) { "Narrator", "Player_Romus_Italic", "Player_Italic" };
}
