#!/usr/bin/env python3
"""Make the 0.9.24.1 engine (protocol 55) convertible by the 1.0.0 pas2c.

usage: p55.py <hw clone at 0.9.24.1> <hw clone at 1.0.0>
Resets hedgewars/ first. Only changes that do not touch the simulation: renames, string types, and the
pas2c runtime (pas2cSystem/pas2cRedo, the C rtl) taken from 1.0.0, which is what the converter expects.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import prepare, patcher
HW, NEW = sys.argv[1], sys.argv[2]
P = prepare(HW, NEW)
patch = patcher(P, '--lenient' in sys.argv)

# a local variable named like the built-in length() (1.0.0 renamed it too)
patch('uGearsHandlersMess.pas', [
    ('fromX, fromY, toX, toY, dX, dY, length, stepLength: real;', 'fromX, fromY, toX, toY, dX, dY, len, stepLength: real;'),
    ('    length:= sqrt(dX * dX + dY * dY);\n    dX:= dX / length;\n    dY:= dY / length;',
     '    len:= sqrt(dX * dX + dY * dY);\n    dX:= dX / len;\n    dY:= dY / len;'),
    ('        length:= length - 45;', '        len:= len - 45;'),
    ('minD(stepLength, length)', 'minD(stepLength, len)', 2),
    ('toX:= fromX + dX * length;', 'toX:= fromX + dX * len;'),
    ('toY:= fromY + dY * length;', 'toY:= fromY + dY * len;'),
    ('            if length > 0 then', '            if len > 0 then'),
    ('                length:= length - stepLength;', '                len:= len - stepLength;'),
])

# pas2c compares only shortstrings with string literals (1.0.0 made these shortstring)
patch('uInputHandler.pas', [
    ('function  KeyBindToName(bind: shortstring): ansistring;', 'function  KeyBindToName(bind: shortstring): shortstring;'),
    ('function KeyBindToName(bind: shortstring): ansistring;\nvar code: LongInt;\n    name: ansistring;',
     'function KeyBindToName(bind: shortstring): shortstring;\nvar code: LongInt;\n    name: shortstring;'),
    ("else if (name <> '') then\n            KeyBindToName:= name", "else if (length(name) <> 0) then\n            KeyBindToName:= name"),
])

# open-array parameters are not supported: take 1.0.0's Format/FormatA (one to nine arguments) whole
def block(text, start, end):
    i = text.index(start); return i, text.index(end, i)
loc = os.path.join(P, 'uLocale.pas')
s = open(loc, encoding='latin-1').read()
new = open(os.path.join(NEW, 'hedgewars', 'uLocale.pas'), encoding='latin-1').read()
i, j = block(new, 'function Format(fmt: shortstring; arg1, arg2, arg3, arg4, arg5, arg6, arg7, arg8, arg9: shortstring; argCount: Byte): shortstring;\n', '\n{$IFDEF HWLIBRARY}')
decls = new[i:j]
i, j = block(new, '// Format the string fmt.', '{$IFDEF HWLIBRARY}')
impl = new[i:j]
a, b = block(s, 'function  Format(fmt: shortstring; args: array of shortstring): shortstring;', 'function  GetEventString(e: TEventId): ansistring;')
s = s[:a] + decls + '\n' + s[b:]
a, b = block(s, '// Format the string fmt.', '{$IFDEF HWLIBRARY}')
s = s[:a] + impl + s[b:]
open(loc, 'w', encoding='latin-1').write(s)
patch('uStore.pas', [
    ('FormatA(trmsg[sidConfirm], [keyConfirm, keyQuit])', 'FormatA(trmsg[sidConfirm], keyConfirm, keyQuit)'),
])

# 1.0.0 dropped GLEW (WebGL has the GL2 calls built in)
patch('uRender.pas', [
    ("{$IFDEF PAS2C}\n    if glewInit() <> GLEW_OK then\n        begin\n        WriteLnToConsole('Failed to initialize GLEW.');\n        halt(HaltStartupError);\n        end;\n{$ENDIF}\n\n", ''),
])

# chat lines: shortstring concatenation, as 1.0.0 writes them
patch('uTeams.pas', [
    ("AddChatString(#7 + '* '+ FormatA(trmsg[sidTeamGone], TeamName));", "AddChatString(#7 + Format('* '+shortstring(trmsg[sidTeamGone]), TeamName));"),
    ("AddChatString(#8 + '* '+ FormatA(trmsg[sidTeamBack], TeamName));", "AddChatString(#8 + Format('* '+shortstring(trmsg[sidTeamBack]), TeamName));"),
])

# --- backport the water-rise flag 1.0.0 has (only the analysis reads it), so the player patches find it
patch('uVariables.pas', [
    ('    bWaterRising    : boolean;\n', '    bWaterRising    : boolean;\n    bDuringWaterRise: boolean;\n'),
    ('    bWaterRising    := false;\n', '    bWaterRising    := false;\n    bDuringWaterRise:= false;\n'),
])
patch('uGears.pas', [
    ('        if bWaterRising and (cWaterRise > 0) then\n            AddGear(0, 0, gtWaterUp, 0, _0, _0, 0)^.Tag:= cWaterRise;\n',
     '        if bWaterRising and (cWaterRise > 0) then\n            begin\n            bDuringWaterRise:= true;\n            AddGear(0, 0, gtWaterUp, 0, _0, _0, 0)^.Tag:= cWaterRise;\n            end;\n'),
    ('    stChWin2:\n        begin\n        CheckForWin;\n        inc(step)', '    stChWin2:\n        begin\n        CheckForWin;\n        bDuringWaterRise:= false;\n        inc(step)'),
])
# indentation only, so the player patch's anchor matches
patch('uWorld.pas', [
    ('if length(g) > 0 then\n    ShowMission(trgoal[gidCaption], trgoal[gidSubCaption], g, 1, 0);\n',
     'if length(g) > 0 then\n        ShowMission(trgoal[gidCaption], trgoal[gidSubCaption], g, 1, 0);\n'),
])

# string types pas2c does not convert on its own, written as 1.0.0 writes them
patch('uGearsHedgehog.pas', [
    ('AddChatString(#2 + FormatA(trmsg[sidAutoSkip], CurrentTeam^.TeamName));', 'AddChatString(#2 + Format(shortstring(trmsg[sidAutoSkip]), CurrentTeam^.TeamName));'),
])
patch('uWorld.pas', [
    ('s:= Format(trmsg[sidFPS], inttostr(FPS));', 's:= Format(shortstring(trmsg[sidFPS]), inttostr(FPS));'),
])
patch('uTeams.pas', [
    ("                    s:= FormatA(trmsg[TMsgStrId(Ord(sidWinner2) + (TeamsNumber - 2))], ts);\n",
     """                    if (TeamsNumber = 2) then
                        s:= FormatA(trmsg[TMsgStrId(sidWinner2)], ts[0], ts[1])
                    else if (TeamsNumber = 3) then
                        s:= FormatA(trmsg[TMsgStrId(sidWinner3)], ts[0], ts[1], ts[2])
                    else if (TeamsNumber = 4) then
                        s:= FormatA(trmsg[TMsgStrId(sidWinner4)], ts[0], ts[1], ts[2], ts[3])
                    else if (TeamsNumber = 5) then
                        s:= FormatA(trmsg[TMsgStrId(sidWinner5)], ts[0], ts[1], ts[2], ts[3], ts[4])
                    else if (TeamsNumber = 6) then
                        s:= FormatA(trmsg[TMsgStrId(sidWinner6)], ts[0], ts[1], ts[2], ts[3], ts[4], ts[5])
                    else if (TeamsNumber = 7) then
                        s:= FormatA(trmsg[TMsgStrId(sidWinner7)], ts[0], ts[1], ts[2], ts[3], ts[4], ts[5], ts[6]);
"""),
])
# the page's zoom reset (HW_Zoom) goes back to UserZoom, which 0.9.24 does not have yet
patch('uVariables.pas', [
    ('    ZoomValue        : GLfloat;\n', '    ZoomValue        : GLfloat;\n    UserZoom         : GLfloat;\n'),
    ('    ZoomValue       := cDefaultZoomLevel;\n', '    ZoomValue       := cDefaultZoomLevel;\n    UserZoom        := cDefaultZoomLevel;\n'),
])

# The map's bounds as LongInt, as 1.0.0 has them (commit 24678d6a4). FPC works out LongWord mixed
# with LongInt in 64 bits, signed; the C that pas2c writes does it unsigned. The replays agree
# either way (checked on every demo of this version); this keeps the C close to what FPC does.
patch('uVariables.pas', [
    ('    playHeight, playWidth, leftX, rightX, topY, MaxHedgehogs: Longword;',
     '    playHeight, playWidth, leftX, rightX, topY: LongInt; MaxHedgehogs: Longword;'),
])

# texture priority is legacy GL: WebGL refuses it on every texture (rendering only; 1.0.0 dropped it)
patch('uLandTexture.pas', [
    ('glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_PRIORITY, tpHigh);', '{$IFNDEF WEBGL}glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_PRIORITY, tpHigh);{$ENDIF}'),
])
patch('uStore.pas', [
    ('glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_PRIORITY, priority);', '{$IFNDEF WEBGL}glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_PRIORITY, priority);{$ENDIF}'),
])

# The mouse moves the camera by how far it is from the middle of the screen, and is then put back in
# the middle. A browser cannot move the pointer, so the camera ran off by the same distance every
# frame, to the edge of what it may show, and no map was drawn. The page moves the camera (HW_Pan).
patch('uCursor.pas', [
    ('var x, y: LongInt;\nbegin\n    SDL_GetMouseState(@x, @y);\n',
     'var x, y: LongInt;\nbegin\n{$IFDEF WEBGL}\n    exit;\n{$ENDIF}\n    SDL_GetMouseState(@x, @y);\n'),
])

# Text colours left their alpha unset, as 1.0.0 no longer does. SDL 2's text renderer uses it, so a
# label made during the game (a hog's health, a team's name) took whatever that memory held, often
# nearly transparent: dark text in its box. Drawing only.
patch('uRenderUtils.pas', [
    ('    clr.b:= Color and $FF;\n', '    clr.b:= Color and $FF;\n    clr.a:= $FF;\n'),
])
patch('uStore.pas', [
    ('clr.b:= Color and $FF;\n', 'clr.b:= Color and $FF;\nclr.a:= $FF;\n'),
])
