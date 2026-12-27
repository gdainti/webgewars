# How wasm/patch-engine.py's edits look in 0.9.22 (used by legacy/apply-player-patches.py).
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
    # four refusal sites, as in 1.0.0
    'PlaySound(sndDenied)': ('PlaySound(sndDenied)', 'uStats.AmmoRefused; PlaySound(sndDenied)', 4),
    # no EraseLandRectRaw (hand-drawn map clearing) in 0.9.24
    "        LandPixels[ty, tx]:= 0;\n        Land[Y + ty, X + tx]:= 0;": None,
    # one music load (no separate Sudden Death music yet)
    'Mix_LoadMUS_RW(rwopsOpenRead(s))': ('Mix_LoadMUS_RW(rwopsOpenRead(s))', 'Mix_LoadMUS_RW(rwopsOpenRead(s), 1)', 1),
    # the main loop: no wheel event yet, and Game runs MainLoop itself (no GameRoutine)
    '    while (not isTerminated) and allOK do\n    begin\n        wheelEvent:= false;':
        ('    while isTerminated = false do\n    begin\n', '    {$IFNDEF WEBGL}while isTerminated = false do{$ENDIF}\n    begin\n', 1),
    '    MainLoop;\nend;\n\nprocedure Game;':
        ('    MainLoop;\n    // clean up all the memory allocated\n    freeEverything(true);\nend;',
         '    {$IFNDEF WEBGL}MainLoop;{$ENDIF}\n    // clean up all the memory allocated\n    {$IFNDEF WEBGL}freeEverything(true);{$ENDIF}\nend;', 1),
    '    GameRoutine;\n    // clean up all the memory allocated\n    freeEverything(true);': None,
    # not declared in 0.9.22
    'procedure SDL_SetWindowFullscreen(window: PSDL_Window; flags: LongWord);': None,
    # analysis: no giant tick (0.9.22 asks for High(LongInt) at once)
    '            Lag:= maxCheckedGameDuration + 60000;':
        ('        else if cOnlyStats then\n            Lag:= High(LongInt)\n',
         '{$IFNDEF WEBGL}\n        else if cOnlyStats then\n            Lag:= High(LongInt)\n{$ENDIF}\n', 1),
    # uStats: no poison event yet (no HedgehogPoisoned), uDebug in the uses
    'procedure AmmoUsed(am: TAmmoType);\nprocedure HedgehogPoisoned':
        ('procedure AmmoUsed(am: TAmmoType);\nprocedure HedgehogDamaged',
         'procedure WebTurnStart;\nprocedure AmmoUsed(am: TAmmoType);\nprocedure AmmoRefused;\nprocedure HedgehogDamaged', 1),
    'uses uSound, uLocale, uVariables, uUtils, uIO, uCaptions, uMisc, uConsole, uScript;':
        ('uses uSound, uLocale, uVariables, uUtils, uIO, uCaptions, uDebug, uMisc, uConsole, uScript;',
         'uses uSound, uLocale, uVariables, uUtils, uIO, uCaptions, uDebug, uMisc, uConsole, uScript, SDLh;', 1),
    'procedure HedgehogPoisoned(Gear: PGear; Attacker: PHedgehog);\nbegin\n':
        ('procedure HedgehogDamaged(Gear: PGear; Attacker: PHedgehog; Damage: Longword; killed: boolean);\nbegin\n',
         """// team index * 16 + hedgehog index, or -1
function WebHogId(h: PHedgehog): LongInt;
var t, i: LongInt;
begin
    WebHogId:= -1;
    if h = nil then exit;
    for t:= 0 to Pred(TeamsCount) do
        for i:= 0 to cMaxHHIndex do
            if @(TeamsArray[t]^.Hedgehogs[i]) = h then
                begin
                WebHogId:= t * 16 + i;
                exit
                end
end;

procedure WebTurnStart;
begin
    hw_event(1, WebHogId(CurrentHedgehog), 0, 0, 0)
end;

procedure HedgehogDamaged(Gear: PGear; Attacker: PHedgehog; Damage: Longword; killed: boolean);
begin
""", 1),
    # bots: the thread call has another form
    "ThinkThread:= SDL_CreateThread(@Think, PChar('think'), Me);\nSDL_DetachThread(ThinkThread);":
        ("ThinkThread:= SDL_CreateThread(@Think{$IFDEF SDL2}, 'think'{$ENDIF}, Me);",
         "{$IFDEF WEBGL}\nThink(Me);\n{$ELSE}\nThinkThread:= SDL_CreateThread(@Think{$IFDEF SDL2}, 'think'{$ENDIF}, Me);\n{$ENDIF}", 1),
}
# the browser's mouse kept from the engine while a turn is tried: trying a turn is for 1.0.0 games only
ADAPT['                    ProcessMouseMotion(event.motion.xrel, event.motion.yrel);'] = None
ADAPT['                        if (GameState >= gsGame) then ProcessMouseButton(event.button, true);'] = None
ADAPT['                    if (GameState >= gsGame) then ProcessMouseButton(event.button, false);'] = None
