# How wasm/patch-engine.py's edits look in 0.9.23 (used by legacy/apply-player-patches.py).
# key: an edit's old text in patch-engine.py; value: (old, new, count) for this version, or None to leave it out.
ADAPT = {
    # 0.9.24 has no king placing
    '    s: ansistring;\nbegin\nif PlacingHogs or PlacingKings then':
        ('    s: ansistring;\nbegin\nif PlacingHogs then', '    s: ansistring;\nbegin\nWebTurnStart;\nif PlacingHogs then', 1),
    '        ResetWeapons\n        end;\n\n    end;\n':
        ('        ResetWeapons\n        end\n    end;\n', '        ResetWeapons\n        end\n    end;\nif PlacingHogs then WebEvent(10, 1, 0);\n', 1),
    # bots: no SDL_DetachThread yet
    "ThinkThread:= SDL_CreateThread(@Think, PChar('think'), Me);\nSDL_DetachThread(ThinkThread);":
        ("ThinkThread:= SDL_CreateThread(@Think, PChar('think'), Me);",
         "{$IFDEF WEBGL}\nThink(Me);\n{$ELSE}\nThinkThread:= SDL_CreateThread(@Think, PChar('think'), Me);\n{$ENDIF}", 1),
    # no mission variables in 0.9.24
    "        SendIPCAndWaitReply('v?' + lua_tostring(L, 1) + #0);": None,
    "        SendIPC('v!' + lua_tostring(L, 1) + ' ' + lua_tostring(L, 2) + #0);": None,
    # three refusal sites (girder, teleport, time box), not four
    'PlaySound(sndDenied)': ('PlaySound(sndDenied)', 'uStats.AmmoRefused; PlaySound(sndDenied)', 3),
    # no EraseLandRectRaw (hand-drawn map clearing) in 0.9.24
    "        LandPixels[ty, tx]:= 0;\n        Land[Y + ty, X + tx]:= 0;": None,
    # one music load (no separate Sudden Death music yet)
    'Mix_LoadMUS_RW(rwopsOpenRead(s))': ('Mix_LoadMUS_RW(rwopsOpenRead(s))', 'Mix_LoadMUS_RW(rwopsOpenRead(s), 1)', 1),
}
# the browser's mouse kept from the engine while a turn is tried: trying a turn is for 1.0.0 games only
ADAPT['                    ProcessMouseMotion(event.motion.xrel, event.motion.yrel);'] = None
ADAPT['                        if (GameState >= gsGame) then ProcessMouseButton(event.button, true);'] = None
ADAPT['                    if (GameState >= gsGame) then ProcessMouseButton(event.button, false);'] = None
