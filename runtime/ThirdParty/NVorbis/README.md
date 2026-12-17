# NVorbis (vendored)

A fully managed Ogg Vorbis decoder by Andrew Ward, MIT licence (LICENSE here), from
https://github.com/NVorbis/NVorbis at commit abd594e1b5cd6249552a353a5eb3d32986b8f37a, the `NVorbis/` folder unchanged
except that its project file is left out. It is compiled into ModKit.Runtime.dll, so the kit ships no extra DLL: the
game's Unity build has no module that decodes audio files at run time (UnityWebRequestAudioModule is stripped), and a
mod's music (StoryMods/<mod>/audio/*.ogg) is decoded here (AudioBridge.cs).
