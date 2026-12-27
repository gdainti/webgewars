#!/usr/bin/env python3
"""Apply the web-player patches to the pristine engine sources (idempotent: resets files first)."""
import subprocess, sys, os
HW = sys.argv[1]
P = os.path.join(HW, 'hedgewars')
subprocess.check_call(['git', '-C', HW, 'checkout', '-q', '--', 'hedgewars'])

def patch(name, edits):
    path = os.path.join(P, name)
    s = open(path, encoding='latin-1').read()
    for old, new, *cnt in edits:
        n = s.count(old)
        want = cnt[0] if cnt else 1
        if n != want:
            sys.exit(f'{name}: expected {want} match(es), found {n} for:\n{old}')
        s = s.replace(old, new)
    open(path, 'w', encoding='latin-1').write(s)

# --- declarations that disagree with the real SDL2 signatures (a mismatch traps in wasm)
patch('SDLh.pas', [
    ('function  SDL_DestroyWindow(window: PSDL_Window): LongInt;', 'procedure SDL_DestroyWindow(window: PSDL_Window);'),
    ('procedure SDL_SetWindowFullscreen(window: PSDL_Window; flags: LongWord);', 'function  SDL_SetWindowFullscreen(window: PSDL_Window; flags: LongWord): LongInt;'),
    ('function  Mix_LoadMUS_RW(src: PSDL_RWops): PMixMusic;', 'function  Mix_LoadMUS_RW(src: PSDL_RWops; freesrc: LongInt): PMixMusic;'),
    ('function  Mix_PauseMusic(music: PMixMusic): LongInt;', 'procedure Mix_PauseMusic;'),
    ('function  Mix_ResumeMusic(music: PMixMusic): LongInt;', 'procedure Mix_ResumeMusic;'),
])
patch('uSound.pas', [
    ('Mix_LoadMUS_RW(rwopsOpenRead(s))', 'Mix_LoadMUS_RW(rwopsOpenRead(s), 1)', 2),
    ('Mix_PauseMusic(Mus)', 'Mix_PauseMusic()'),
    ('Mix_ResumeMusic(Mus)', 'Mix_ResumeMusic()'),
])

# --- frame-driven main loop: the browser calls HW_Frame instead of the engine looping forever
patch('hwengine.pas', [
    ('function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;\n\nprocedure preInitEverything();',
     'function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;\n'
     'function HW_Frame(lag: LongInt): LongInt; cdecl; export;\n'
     'function HW_Advance(ticks: LongInt): LongInt; cdecl; export;\n'
     'function HW_GameTicks: LongInt; cdecl; export;\n'
     'function HW_GameState: LongInt; cdecl; export;\n'
     '\nprocedure preInitEverything();'),
    ('///////////////////////////////////////////////////////////////////////////////\nfunction DoTimer(Lag: LongInt): boolean;',
     'var webLag: LongInt;\n    webTerminated: boolean;\n\nfunction DoTimer(Lag: LongInt): boolean;'),
    ('    while (not isTerminated) and allOK do\n    begin\n        wheelEvent:= false;',
     '    {$IFNDEF WEBGL}while (not isTerminated) and allOK do{$ENDIF}\n    begin\n        wheelEvent:= false;'),
    ('        CurrTime:= SDL_GetTicks();\n        if PrevTime + longword(cTimerInterval) <= CurrTime then\n        begin\n'
     '            isTerminated:= isTerminated or DoTimer(CurrTime - PrevTime);\n            PrevTime:= CurrTime;\n        end\n'
     '        else SDL_Delay(1);\n        IPCCheckSock();\n',
     '{$IFDEF WEBGL}\n        isTerminated:= isTerminated or DoTimer(webLag);\n        webTerminated:= isTerminated;\n{$ELSE}\n'
     '        CurrTime:= SDL_GetTicks();\n        if PrevTime + longword(cTimerInterval) <= CurrTime then\n        begin\n'
     '            isTerminated:= isTerminated or DoTimer(CurrTime - PrevTime);\n            PrevTime:= CurrTime;\n        end\n'
     '        else SDL_Delay(1);\n        IPCCheckSock();\n{$ENDIF}\n'),
    ('    MainLoop;\nend;\n\nprocedure Game;',
     '    {$IFNDEF WEBGL}MainLoop;{$ENDIF}\nend;\n\nprocedure Game;'),
    ('    GameRoutine;\n    // clean up all the memory allocated\n    freeEverything(true);',
     '    GameRoutine;\n    // clean up all the memory allocated\n    {$IFNDEF WEBGL}freeEverything(true);{$ENDIF}'),
    ('{$IFDEF HWLIBRARY}\nfunction RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;\nbegin',
     '''{$IFDEF HWLIBRARY}
// one browser frame: pump input, advance the game by lag ms and draw. Returns 1 when the game is over
function HW_Frame(lag: LongInt): LongInt; cdecl; export;
begin
    webLag:= lag;
    webTerminated:= false;
    MainLoop;
    if webTerminated or (not allOK) then
        HW_Frame:= 1
    else
        HW_Frame:= 0;
end;

// simulate without drawing (seeking). Returns the ticks that could not be simulated
function HW_Advance(ticks: LongInt): LongInt; cdecl; export;
var n: LongInt;
begin
    fastScrolling:= true;
    while (ticks > 0) and (GameState = gsGame) and allOK do
        begin
        if ticks > 100 then n:= 100 else n:= ticks;
        inc(RealTicks, n);
        DoGameTick(n);
        // effects that are made even while skipping (the red mark where a girder did not fit, damage
        // numbers) grow old only when told to: without this they all show up where the skipping ends
        if not cOnlyStats then ProcessVisualGears(n);
        dec(ticks, n)
        end;
    fastScrolling:= false;
    // the skipped ticks dropped their visual gears: refresh health bars and the wind indicator
    AddVisualGear(0, 0, vgtTeamHealthSorter);
    AddVisualGear(0, 0, vgtSmoothWindBar);
    // the fade-in and the rules panel only run down while frames are drawn: do not leave them hanging
    ScreenFade:= sfNone;
    HideMission;
    HW_Advance:= ticks
end;

function HW_GameTicks: LongInt; cdecl; export;
begin
    HW_GameTicks:= GameTicks
end;

function HW_GameState: LongInt; cdecl; export;
begin
    HW_GameState:= ord(GameState)
end;

function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;
begin'''),
])
# --- GL2 matrix code self-checks against legacy GL, which WebGL does not have
patch('uMatrix.pas', [
    ('    glPushMatrix;\n    glLoadMatrixf', '{$IFNDEF WEBGL}\n    glPushMatrix;\n    glLoadMatrixf'),
    ('    {$ENDIF}\n\nend;\n\n\nend.', '    {$ENDIF}\n{$ENDIF}\nend;\n\n\nend.'),
])
# --- headless analysis: let JS drive the simulation in chunks instead of one giant tick
patch('uGame.pas', [
    ('            Lag:= maxCheckedGameDuration + 60000;', '            {$IFNDEF WEBGL}Lag:= maxCheckedGameDuration + 60000;{$ENDIF}'),
])

# --- analysis events (turn start, ammo used, damage, poison, skip) reported to JS via hw_event (shim.c)
patch('SDLh.pas', [
    ('procedure SDL_DestroyWindow(window: PSDL_Window);',
     'procedure hw_event(kind, a, b, c, d: LongInt); cdecl; external SDLLibName;\nprocedure SDL_DestroyWindow(window: PSDL_Window);'),
])
patch('uStats.pas', [
    ('procedure AmmoUsed(am: TAmmoType);\nprocedure HedgehogPoisoned',
     'procedure WebTurnStart;\nprocedure AmmoUsed(am: TAmmoType);\nprocedure AmmoRefused;\nprocedure HedgehogPoisoned'),
    ('uses uSound, uLocale, uVariables, uUtils, uIO, uCaptions, uMisc, uConsole, uScript;',
     'uses uSound, uLocale, uVariables, uUtils, uIO, uCaptions, uMisc, uConsole, uScript, SDLh;'),
    ('procedure HedgehogPoisoned(Gear: PGear; Attacker: PHedgehog);\nbegin\n',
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

procedure HedgehogPoisoned(Gear: PGear; Attacker: PHedgehog);
begin
    hw_event(5, WebHogId(Gear^.Hedgehog), WebHogId(Attacker), 0, 0);
"""),
    ('procedure HedgehogDamaged(Gear: PGear; Attacker: PHedgehog; Damage: Longword; killed: boolean);\nbegin\n',
     'procedure HedgehogDamaged(Gear: PGear; Attacker: PHedgehog; Damage: Longword; killed: boolean);\nbegin\n'
     '// a death carries how it came: 3 = drowned, with the health the water took (7 when it was the\n// rising water of Sudden Death, which is nobody\'s doing); 1 = any other\n'
     'if killed and ((Gear^.State and gstDrowning) <> 0) then\n'
     '    hw_event(3, WebHogId(Gear^.Hedgehog), WebHogId(Attacker), Gear^.Health, 3 + 4 * ord(bDuringWaterRise))\n'
     'else\n'
     '    hw_event(3, WebHogId(Gear^.Hedgehog), WebHogId(Attacker), Damage, ord(killed));\n'),
    ('procedure Skipped;\nbegin\n', 'procedure Skipped;\nbegin\nhw_event(4, WebHogId(CurrentHedgehog), 0, 0, 0);\n'),
    ('procedure AmmoUsed(am: TAmmoType);\nbegin\n', 'procedure AmmoUsed(am: TAmmoType);\nbegin\nhw_event(2, WebHogId(CurrentHedgehog), ord(am), 0, 0);\n'),
])
patch('uTeams.pas', [
    ('    s: ansistring;\nbegin\nif PlacingHogs or PlacingKings then', '    s: ansistring;\nbegin\nWebTurnStart;\nif PlacingHogs or PlacingKings then'),
])
# --- more analysis events: wind per turn, sudden death, water rise
patch('uStats.pas', [
    ('procedure WebTurnStart;\nprocedure AmmoUsed', 'procedure WebTurnStart;\nprocedure WebEvent(kind, a, b: LongInt);\nprocedure AmmoUsed'),
    ('procedure WebTurnStart;\nbegin', 'procedure WebEvent(kind, a, b: LongInt);\nbegin\n    hw_event(kind, a, b, 0, 0)\nend;\n\nprocedure WebTurnStart;\nbegin'),
])
patch('uTeams.pas', [
    ('    w:= hwFloat2Float(cWindSpeed);\n', '    w:= hwFloat2Float(cWindSpeed);\n    WebEvent(6, round(w * 100000000), 0);\n'),
])
# a demo is watched, not played: no "Really quit?" question and no rules panel
# (the panel a script shows on its own, e.g. a mission's goals, still appears)
patch('uWorld.pas', [
    ('// if the string has been set, show it for (default timeframe) seconds\nif length(g) > 0 then',
     '// if the string has been set, show it for (default timeframe) seconds\n{$IFNDEF WEBGL}\nif length(g) > 0 then'),
    ('        ShowMission(trgoal[gidCaption], trgoal[gidSubCaption], g, 1, 0);\n',
     '        ShowMission(trgoal[gidCaption], trgoal[gidSubCaption], g, 1, 0);\n{$ENDIF}\n'),
])
# the quit question is raised by one command, whatever sent it (a key, a click, a lost focus): it does nothing here
patch('uCommandHandlers.pas', [
    ('procedure chQuit(var s: shortstring);\nbegin\n    s:= s; // avoid compiler hint\n',
     'procedure chQuit(var s: shortstring);\nbegin\n    s:= s; // avoid compiler hint\n{$IFDEF WEBGL}\n    exit;\n{$ENDIF}\n'),
])
# event 10: this turn only places a hog (gfPlaceHog) or a king; the game proper starts once all are placed
patch('uTeams.pas', [
    ('        ResetWeapons\n        end;\n\n    end;\n', '        ResetWeapons\n        end;\n\n    end;\nif PlacingHogs or PlacingKings then WebEvent(10, 1, 0);\n'),
])
patch('uGears.pas', [
    ("    ScriptCall('onSuddenDeath');", "    WebEvent(7, 0, 0);\n    ScriptCall('onSuddenDeath');"),
    ('            bDuringWaterRise:= true;\n', '            bDuringWaterRise:= true;\n            WebEvent(8, cWaterRise, 0);\n'),
])
# --- stats: hog switches within a turn, and a health query for end-of-game survivors
patch('uStats.pas', [
    ('procedure WebTurnStart;\nprocedure WebEvent', 'procedure WebTurnStart;\nprocedure WebHogSwitch(h: PHedgehog);\nprocedure WebEvent'),
    ('procedure WebTurnStart;\nbegin', 'procedure WebHogSwitch(h: PHedgehog);\nbegin\n    hw_event(9, WebHogId(h), 0, 0, 0)\nend;\n\nprocedure WebTurnStart;\nbegin'),
])
patch('uTeams.pas', [
    ('procedure SwitchCurrentHedgehog(newHog: PHedgehog);\nvar oldCI, newCI: boolean;\n    oldHH: PHedgehog;\nbegin\n',
     'procedure SwitchCurrentHedgehog(newHog: PHedgehog);\nvar oldCI, newCI: boolean;\n    oldHH: PHedgehog;\nbegin\n    WebHogSwitch(newHog);\n'),
])
patch('hwengine.pas', [
    ('function HW_GameState: LongInt; cdecl; export;\n\nprocedure preInitEverything();',
     'function HW_GameState: LongInt; cdecl; export;\nfunction HW_HogHealth(id: LongInt): LongInt; cdecl; export;\n\nprocedure preInitEverything();'),
    ('function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;\nbegin',
     """// health of hog (team index * 16 + hog index), or -1 when it is dead or does not exist
function HW_HogHealth(id: LongInt): LongInt; cdecl; export;
var t, i: LongInt;
begin
    HW_HogHealth:= -1;
    t:= id div 16;
    i:= id mod 16;
    if (id < 0) or (t >= TeamsCount) or (i > cMaxHHIndex) then exit;
    if TeamsArray[t]^.Hedgehogs[i].Gear <> nil then
        HW_HogHealth:= TeamsArray[t]^.Hedgehogs[i].Gear^.Health
    else if TeamsArray[t]^.Hedgehogs[i].GearHidden <> nil then
        HW_HogHealth:= TeamsArray[t]^.Hedgehogs[i].GearHidden^.Health
end;

function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;
begin"""),
])
patch('hwengine.pas', [
    ('     , uPhysFSLayer, uCursor, uRandom', '     , uPhysFSLayer, uVisualGearsList, uCursor, uRandom'),
])
# --- map shape for the games list: 256x128 coverage map of the current land
patch('hwengine.pas', [
    ('function HW_HogHealth(id: LongInt): LongInt; cdecl; export;\n\nprocedure preInitEverything();',
     'function HW_HogHealth(id: LongInt): LongInt; cdecl; export;\nfunction HW_LandPreview: pointer; cdecl; export;\n\nprocedure preInitEverything();'),
    ('var webLag: LongInt;\n', 'var webLag: LongInt;\n    webPreview: array[0..32767] of byte;\n'),
    ('function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;\nbegin',
     """function HW_LandPreview: pointer; cdecl; export;
var x, y, xx, yy, t, lw, lh: LongInt;
begin
    lw:= LAND_WIDTH div 256;
    lh:= LAND_HEIGHT div 128;
    if (lw > 0) and (lh > 0) then
        for y:= 0 to 127 do
            for x:= 0 to 255 do
                begin
                t:= 0;
                for yy:= y * lh to y * lh + lh - 1 do
                    for xx:= x * lw to x * lw + lw - 1 do
                        if Land[yy, xx] <> 0 then
                            inc(t);
                webPreview[y * 256 + x]:= t * 255 div (lh * lw)
                end;
    HW_LandPreview:= @webPreview[0]
end;

function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;
begin"""),
])
# --- sound while seeking, volume, and camera control from the page
patch('hwengine.pas', [
    ('function HW_LandPreview: pointer; cdecl; export;\n\nprocedure preInitEverything();',
     'function HW_LandPreview: pointer; cdecl; export;\nfunction HW_Pan(dx, dy: LongInt): LongInt; cdecl; export;\n'
     'function HW_Zoom(d: LongInt): LongInt; cdecl; export;\nfunction HW_SetVolume(pct: LongInt): LongInt; cdecl; export;\nfunction HW_Restored: LongInt; cdecl; export;\nfunction HW_TeamTags(show: LongInt): LongInt; cdecl; export;\nfunction HW_Camera(follow, announce: LongInt): LongInt; cdecl; export;\nfunction HW_ChatHistory(show: LongInt): LongInt; cdecl; export;\nfunction HW_TakeOver: LongInt; cdecl; export;\nfunction HW_Command(cmd: PChar): LongInt; cdecl; export;\nfunction HW_AmmoCount(a: LongInt): LongInt; cdecl; export;\nfunction HW_Mouse(x, y: LongInt): LongInt; cdecl; export;\n\nprocedure preInitEverything();'),
    ('var n: LongInt;\nbegin\n    fastScrolling:= true;\n',
     'var n: LongInt;\nbegin\n    fastScrolling:= true;\n'
     '    // no sounds for the skipped part, and cut whatever is still playing\n'
     '    if not fastUntilLag then Mix_HaltChannel(-1);\n    fastUntilLag:= true;\n'),
    ('    fastScrolling:= false;\n    // the skipped ticks', '    fastScrolling:= false;\n    fastUntilLag:= false;\n    // the skipped ticks'),
    ('function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;\nbegin',
     """// drag the camera by screen pixels; it stays there until the game focuses on something again
function HW_Pan(dx, dy: LongInt): LongInt; cdecl; export;
begin
    FollowGear:= nil;
    inc(WorldDx, round(dx * zoom / 2));
    inc(WorldDy, round(dy * zoom / 2));
    HW_Pan:= 0
end;

// d = 0 resets the zoom, otherwise zoom by d steps (positive = closer)
function HW_Zoom(d: LongInt): LongInt; cdecl; export;
begin
    if d = 0 then
        ZoomValue:= UserZoom
    else
        ZoomValue:= ZoomValue + d * cZoomDelta;
    if ZoomValue > cMinZoomLevel then ZoomValue:= cMinZoomLevel;
    if ZoomValue < cMaxZoomLevel then ZoomValue:= cMaxZoomLevel;
    HW_Zoom:= 0
end;

// 0..100
function HW_SetVolume(pct: LongInt): LongInt; cdecl; export;
begin
    HW_SetVolume:= ChangeVolume(pct * MIX_MAX_VOLUME div 100 - Volume)
end;

// The page put back an earlier copy of the engine's memory (demo/keyframes.js). What lives on the
// graphics card did not go back with it: upload the land again and forget the cached tint.
function HW_Restored: LongInt; cdecl; export;
begin
    uRender.initModule;
    UpdateLandTexture(0, LAND_WIDTH, 0, LAND_HEIGHT, true);
    HW_Restored:= 0
end;

// show or hide the team name above every hog (the hog's own name and health stay)
function HW_TeamTags(show: LongInt): LongInt; cdecl; export;
begin
    if show <> 0 then
        cTagsMask:= cTagsMask or htTeamName
    else
        cTagsMask:= cTagsMask and (not htTeamName);
    HW_TeamTags:= 0
end;

// Camera mode, as the H key in the game: follow <> 0 lets the engine move the camera to the action,
// 0 leaves it where the viewer put it. With announce the engine shows its own caption about it.
// Returns the mode now in effect (1 = following).
function HW_Camera(follow, announce: LongInt): LongInt; cdecl; export;
begin
    if (follow <> 0) <> autoCameraOn then
        begin
        if announce <> 0 then
            ParseCommand('findhh', true);
        // the command refuses while there is no current hog: set the mode anyway
        if (follow <> 0) <> autoCameraOn then
            begin
            autoCameraOn:= follow <> 0;
            if not autoCameraOn then FollowGear:= nil
            end
        end;
    HW_Camera:= ord(autoCameraOn)
end;

// show (show <> 0) or hide the chat's earlier lines, as T does in the game. A setting, not a toggle:
// the page sets it again after a keyframe restore brings back the engine's memory of another moment.
function HW_ChatHistory(show: LongInt): LongInt; cdecl; export;
begin
    SetChatHistory(show <> 0);
    HW_ChatHistory:= 0
end;

// The viewer plays the rest of the current turn: its team becomes local, as one's own team is in a
// network game, so the turn runs on the viewer's commands (HW_Command), and the demo is no longer
// read (TryTurn, uIO). The page saves the game first and puts that copy back when the try is over,
// which also clears TryTurn. Returns 1 if there is a turn to take over.
function HW_TakeOver: LongInt; cdecl; export;
begin
    HW_TakeOver:= 0;
    if (CurrentTeam = nil) or (CurrentHedgehog = nil) or (CurrentHedgehog^.Gear = nil) then exit;
    TryTurn:= true;
    CurrentTeam^.ExtDriven:= false;
    HW_TakeOver:= 1
end;

// a command of the game's own, as a key bound to it would give: '+left', '-left', 'ljump', '+attack', ...
function HW_Command(cmd: PChar): LongInt; cdecl; export;
begin
    HW_Command:= 0;
    if not TryTurn then exit;
    ParseCommand(StrPas(cmd), true);
    HW_Command:= 1
end;

// the mouse over the picture while a turn is tried, in 1/10000ths of its width and height (see uWorld)
function HW_Mouse(x, y: LongInt): LongInt; cdecl; export;
begin
    TryMouse:= true;
    TryMouseX:= x;
    TryMouseY:= y;
    HW_Mouse:= 0
end;

// what the current hog has of weapon a (1.0.0's numbering): the count (100 = without end), 0 none,
// -2 not usable yet (a delay of some turns), -1 no hog or no such weapon. 1000 + count: the one in hand.
function HW_AmmoCount(a: LongInt): LongInt; cdecl; export;
var p: PAmmo;
begin
    HW_AmmoCount:= -1;
    if (CurrentHedgehog = nil) or (CurrentHedgehog^.Ammo = nil) or (CurrentTeam = nil) or (a <= 0) or (a > ord(High(TAmmoType))) then exit;
    p:= GetAmmoEntry(CurrentHedgehog^, TAmmoType(a));
    if p^.AmmoType <> TAmmoType(a) then
        HW_AmmoCount:= 0
    else if Ammoz[TAmmoType(a)].SkipTurns - CurrentTeam^.Clan^.TurnNumber >= 0 then
        HW_AmmoCount:= -2
    else
        HW_AmmoCount:= p^.Count;
    if (HW_AmmoCount > 0) and (CurrentHedgehog^.CurAmmoType = TAmmoType(a)) then
        HW_AmmoCount:= 1000 + HW_AmmoCount
end;

function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;
begin"""),
])
# A turn taken over by the viewer (HW_TakeOver): the demo's commands are no longer read, and the
# engine does not wait for them
patch('uIO.pas', [
    ('procedure NetGetNextCmd;\nprocedure doPut', 'procedure NetGetNextCmd;\nvar TryTurn: boolean;\n    TryMouse: boolean;\n    TryMouseX, TryMouseY: LongInt;\nprocedure doPut'),
    ('procedure NetGetNextCmd;\nvar tmpflag: boolean;\n    s: shortstring;\n    x32, y32: LongInt;\nbegin\n',
     'procedure NetGetNextCmd;\nvar tmpflag: boolean;\n    s: shortstring;\n    x32, y32: LongInt;\nbegin\nif TryTurn then\n    begin\n    isInLag:= false;\n    exit\n    end;\n'),
])
# T, as in the game: all the chat lines kept, or only the recent ones (what its history command toggles)
patch('uChat.pas', [
    ('procedure chChatMessage(var s: shortstring);\nbegin\n    AddChatString(s)\nend;',
     'procedure chChatMessage(var s: shortstring);\nbegin\n    AddChatString(s)\nend;\n\n'
     'procedure SetChatHistory(show: boolean);\nbegin\n    showAll:= show\nend;'),
    ('procedure AddChatString(s: shortstring);\nprocedure DrawChat;', 'procedure AddChatString(s: shortstring);\nprocedure SetChatHistory(show: boolean);\nprocedure DrawChat;'),
])
# While a turn is tried the page gives the mouse (HW_Mouse): where it is over the picture, in
# 1/10000ths of its width and height. It is the game's cursor while the weapon menu is open (screen
# units, no zoom) or a weapon wants a target (zoomed units, as the target cursor is drawn); otherwise
# the camera stays the viewer's. The browser's own mouse events do not reach the engine then.
patch('uWorld.pas', [
    ('    uCursor.updatePosition();\n{$ENDIF}\n',
     '    uCursor.updatePosition();\n{$ENDIF}\n'
     'if TryTurn and TryMouse and (bShowAmmoMenu or isCursorVisible) then\n'
     '    if bShowAmmoMenu then\n'
     '        begin\n'
     '        CursorPoint.X:= TryMouseX * cScreenWidth div 10000 - cScreenWidth div 2;\n'
     '        CursorPoint.Y:= cScreenHeight - TryMouseY * cScreenHeight div 10000\n'
     '        end\n'
     '    else\n'
     '        begin\n'
     '        CursorPoint.X:= round((TryMouseX / 5000 - 1) * cScreenWidth / zoom);\n'
     '        CursorPoint.Y:= cScreenHeight - round(cScreenHeight / 2 + (TryMouseY / 5000 - 1) * cScreenHeight / zoom)\n'
     '        end;\n'),
])
patch('hwengine.pas', [
    ('                    ProcessMouseMotion(event.motion.xrel, event.motion.yrel);',
     '                    if not TryTurn then ProcessMouseMotion(event.motion.xrel, event.motion.yrel);'),
    ('                        if (GameState >= gsGame) then ProcessMouseButton(event.button, true);',
     '                        if (GameState >= gsGame) and (not TryTurn) then ProcessMouseButton(event.button, true);'),
    ('                    if (GameState >= gsGame) then ProcessMouseButton(event.button, false);',
     '                    if (GameState >= gsGame) and (not TryTurn) then ProcessMouseButton(event.button, false);'),
])
# The zoom eases towards where the wheel asked by game time that passes; in a pause none does, and
# the picture never zoomed. A frame that moves the game on by nothing (paused) goes there at once.
patch('uWorld.pas', [
    ('procedure DrawWorld(Lag: LongInt);\nbegin\n    if ZoomValue < zoom then',
     'procedure DrawWorld(Lag: LongInt);\nbegin\n    if Lag = 0 then\n        zoom:= ZoomValue;\n    if ZoomValue < zoom then'),
])
print('engine patched')

# --- bots: the engine thinks on a thread of its own, which this build does not have. Think inline
# instead, without the pauses that only made sense beside a running game. Demos are not affected:
# a replay never runs the bot code.
patch('uAI.pas', [
    ("ThinkThread:= SDL_CreateThread(@Think, PChar('think'), Me);\nSDL_DetachThread(ThinkThread);",
     "{$IFDEF WEBGL}\nThink(Me);\n{$ELSE}\nThinkThread:= SDL_CreateThread(@Think, PChar('think'), Me);\nSDL_DetachThread(ThinkThread);\n{$ENDIF}"),
    ("            SDL_Delay(700);", "            {$IFDEF WEBGL}Think:= 0{$ELSE}SDL_Delay(700){$ENDIF};"),
    ("        end else SDL_Delay(100)\n", "        end else {$IFDEF WEBGL}Think:= 0{$ELSE}SDL_Delay(100){$ENDIF}\n"),
    ("        if not StopThinking then\n            SDL_Delay(100)\n", "        if not StopThinking then\n            {$IFDEF WEBGL}Think:= 0{$ELSE}SDL_Delay(100){$ENDIF}\n"),
])

# --- missions and campaigns keep values with the game's frontend (high scores, campaign progress)
# and wait for its reply when they ask for one. Here the page keeps them: hw_var_set / hw_var_get
# (shim.c) hand them to Module.hwSetVar / Module.hwGetVar. kind 0: campaign, 1: mission.
patch('SDLh.pas', [
    ('procedure hw_event(kind, a, b, c, d: LongInt); cdecl; external SDLLibName;',
     'procedure hw_event(kind, a, b, c, d: LongInt); cdecl; external SDLLibName;\n'
     'procedure hw_var_set(kind: LongInt; name, value: PChar); cdecl; external SDLLibName;\n'
     'function  hw_var_get(kind: LongInt; name: PChar): PChar; cdecl; external SDLLibName;'),
])
patch('uScript.pas', [
    ("        SendIPCAndWaitReply('V?' + lua_tostring(L, 1) + #0);", "        {$IFDEF WEBGL}CampaignVariable:= StrPas(hw_var_get(0, lua_tolstring(L, 1, nil))){$ELSE}SendIPCAndWaitReply('V?' + lua_tostring(L, 1) + #0){$ENDIF};"),
    ("        SendIPCAndWaitReply('v?' + lua_tostring(L, 1) + #0);", "        {$IFDEF WEBGL}MissionVariable:= StrPas(hw_var_get(1, lua_tolstring(L, 1, nil))){$ELSE}SendIPCAndWaitReply('v?' + lua_tostring(L, 1) + #0){$ENDIF};"),
    ("        SendIPC('V!' + lua_tostring(L, 1) + ' ' + lua_tostring(L, 2) + #0);", "        {$IFDEF WEBGL}hw_var_set(0, lua_tolstring(L, 1, nil), lua_tolstring(L, 2, nil)){$ELSE}SendIPC('V!' + lua_tostring(L, 1) + ' ' + lua_tostring(L, 2) + #0){$ENDIF};"),
    ("        SendIPC('v!' + lua_tostring(L, 1) + ' ' + lua_tostring(L, 2) + #0);", "        {$IFDEF WEBGL}hw_var_set(1, lua_tolstring(L, 1, nil), lua_tolstring(L, 2, nil)){$ELSE}SendIPC('v!' + lua_tostring(L, 1) + ' ' + lua_tostring(L, 2) + #0){$ENDIF};"),
])

# --- hand-drawn maps: clearing the land outside the drawing writes the picture of the land with the
# coordinates of the full-size map. Analysis runs with the half-size picture (reduced quality), where
# that goes past the end of the array and breaks the engine. With the full-size picture nothing
# changes; the land itself, which the game is played on, is cleared as before.
patch('uLandGraphics.pas', [
    ("        LandPixels[ty, tx]:= 0;\n        Land[Y + ty, X + tx]:= 0;",
     "        if (cReducedQuality and rqBlurryLand) = 0 then\n            LandPixels[ty, tx]:= 0\n        else\n            LandPixels[ty div 2, tx div 2]:= 0;\n        Land[Y + ty, X + tx]:= 0;"),
])

# --- analysis (--stats-only) runs with every quality reduction on, among them the half-size picture
# of the land. The game is not blind to that picture: what the Freezer turns to ice is decided from
# its pixels, so a game with ice in it went another way than it was played ("Desync detected").
# Analysis keeps the full-size picture; the other reductions only concern drawing.
patch('ArgParsers.pas', [
    ("    cReducedQuality:= $FFFFFFFF xor rqLowRes;", "    cReducedQuality:= $FFFFFFFF xor rqLowRes{$IFDEF WEBGL} xor rqBlurryLand{$ENDIF};"),
])


# --- a weapon use the game then refuses (a girder that does not fit, a teleport into land) was
# reported as used all the same, so an Engineer with two girders showed four. Event 11 takes the
# last use of that hedgehog back.
patch('uStats.pas', [
    ('procedure AmmoUsed(am: TAmmoType);\nbegin\nhw_event(2,', 'procedure AmmoRefused;\nbegin\nhw_event(11, WebHogId(CurrentHedgehog), 0, 0, 0);\nend;\n\nprocedure AmmoUsed(am: TAmmoType);\nbegin\nhw_event(2,'),
])
patch('uGearsHandlersMess.pas', [
    ('PlaySound(sndDenied)', 'uStats.AmmoRefused; PlaySound(sndDenied)', 4),
])
