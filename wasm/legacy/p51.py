#!/usr/bin/env python3
"""Make the 0.9.22 engine (protocol 51) convertible by the 1.0.0 pas2c.

usage: p51.py <hw clone at 0.9.22> <hw clone at 1.0.0> [--lenient]
Resets hedgewars/ first. Only changes that do not touch the simulation (see p55.py).
"""
import os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import prepare, patcher
HW, NEW = sys.argv[1], sys.argv[2]
P = prepare(HW, NEW)
patch = patcher(P, '--lenient' in sys.argv)

# 1.0.0 dropped GLEW (WebGL has the GL2 calls built in)
patch('uRender.pas', [
    ("{$IFDEF PAS2C}\n    err := glewInit();\n    if err <> GLEW_OK then\n        begin\n        WriteLnToConsole('Failed to initialize GLEW.');\n        halt(HaltStartupError);\n        end;\n{$ENDIF}\n\n", ''),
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

# the page's zoom reset (HW_Zoom) goes back to UserZoom, which 0.9.24 does not have yet
patch('uVariables.pas', [
    ('    ZoomValue        : GLfloat;\n', '    ZoomValue        : GLfloat;\n    UserZoom         : GLfloat;\n'),
    ('    ZoomValue       := cDefaultZoomLevel;\n', '    ZoomValue       := cDefaultZoomLevel;\n    UserZoom        := cDefaultZoomLevel;\n'),
])

# the GL2 renderer loads shaders through PhysFS; 0.9.22 and 0.9.23 forgot the unit (0.9.24 adds it)
patch('uRender.pas', [
    ('     {$IFDEF GL2}, uMatrix, uConsole{$ENDIF}\n', '     {$IFDEF GL2}, uMatrix, uConsole, uPhysFSLayer, uDebug{$ENDIF}\n'),
])

# exported variables are not Pascal pas2c parses (0.9.23 hides the export from it)
patch('ArgParsers.pas', [
    ('LongInt = 0; export;', 'LongInt = 0; {$IFNDEF PAS2C}export;{$ENDIF}'),
    ('operatingsystem_parameter_argv: pointer = nil; export;', 'operatingsystem_parameter_argv: pointer = nil; {$IFNDEF PAS2C}export;{$ENDIF}'),
    ('operatingsystem_parameter_envp: pointer = nil; export;', 'operatingsystem_parameter_envp: pointer = nil; {$IFNDEF PAS2C}export;{$ENDIF}'),
])

# Trim/ExtractFileDir/ExtractFileName came from FPC's SysUtils, which pas2c does not have; 0.9.23 has its own
# in uUtils, taken from there (same result for the engine's paths)
u53 = subprocess.check_output(['git', '-C', HW, 'show', '4fea0c071:hedgewars/uUtils.pas']).decode('latin-1')
a = u53.index('function Trim(s: shortstring) : shortstring;', u53.index('\nimplementation'))
b = u53.index('procedure SplitBySpace(var a,b: shortstring);', a)
patch('uUtils.pas', [
    ('procedure SplitByCharA(var a, b: ansistring; c: char);\n\nfunction  EnumToStr',
     'procedure SplitByCharA(var a, b: ansistring; c: char);\n\nfunction Trim(s: shortstring) : shortstring;\nfunction ExtractFileDir(s: shortstring) : shortstring;\nfunction ExtractFileName(s: shortstring) : shortstring;\n\nfunction  EnumToStr'),
    ('procedure SplitBySpace(var a,b: shortstring);', u53[a:b] + 'procedure SplitBySpace(var a,b: shortstring);'),
])

# shaders are read from the Data folder through PhysFS, as 0.9.23 does it (0.9.22 opened them as text files)
r53 = subprocess.check_output(['git', '-C', HW, 'show', '4fea0c071:hedgewars/uRender.pas']).decode('latin-1')
new_cs = r53[r53.index('function CompileShader('):r53.index('function CompileProgram(')].replace('checkFails(', 'TryDo(')  # 0.9.22 calls it TryDo
r = os.path.join(P, 'uRender.pas')
s = open(r, encoding='latin-1').read()
s = s[:s.index('function CompileShader(')] + new_cs + s[s.index('function CompileProgram('):]
open(r, 'w', encoding='latin-1').write(s)

# RunEngine as a function, as 1.0.0 has it: the web build's main returns what it gives
patch('hwengine.pas', [
    ('procedure RunEngine(argc: LongInt; argv: PPChar); cdecl; export;\n\nprocedure preInitEverything();',
     'function RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;\n\nprocedure preInitEverything();'),
    ('{$IFDEF HWLIBRARY}\nprocedure RunEngine(argc: LongInt; argv: PPChar); cdecl; export;\nbegin',
     '{$IFDEF HWLIBRARY}\nfunction RunEngine(argc: LongInt; argv: PPChar): LongInt; cdecl; export;\nbegin'),
])

# --- what only the browser needs; no effect on the simulation (see README.md)
# the map's bounds as LongInt, as 1.0.0 has them
patch('uVariables.pas', [
    ('    playHeight, playWidth, leftX, rightX, topY, MaxHedgehogs: Longword;',
     '    playHeight, playWidth, leftX, rightX, topY: LongInt; MaxHedgehogs: Longword;'),
    # the shader attribute slots, set as 0.9.24 sets them (WebGL will not link aliased attributes)
    ('    ZoomValue       := cDefaultZoomLevel;\n',
     '    ZoomValue       := cDefaultZoomLevel;\n    aVertex:= 0;\n    aTexCoord:= 1;\n    aColor:= 2;\n'),
])
# texture priority is legacy GL: WebGL refuses it on every texture
patch('uLandTexture.pas', [
    ('glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_PRIORITY, tpHigh);', '{$IFNDEF WEBGL}glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_PRIORITY, tpHigh);{$ENDIF}'),
])
patch('uStore.pas', [
    ('glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_PRIORITY, priority);', '{$IFNDEF WEBGL}glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_PRIORITY, priority);{$ENDIF}'),
])
# the mouse no longer moves the camera: a browser cannot put the pointer back in the middle
patch('uCursor.pas', [
    ('var x, y: LongInt;\nbegin\n    SDL_GetMouseState(@x, @y);\n',
     'var x, y: LongInt;\nbegin\n{$IFDEF WEBGL}\n    exit;\n{$ENDIF}\n    SDL_GetMouseState(@x, @y);\n'),
])

# the page's frame functions ask allOK, which 1.0.0 clears on a fatal error; 0.9.22 halts instead
patch('uVariables.pas', [
    ('    ZoomValue        : GLfloat;\n', '    ZoomValue        : GLfloat;\n    allOK            : boolean;\n'),
    ('    ZoomValue       := cDefaultZoomLevel;\n', '    ZoomValue       := cDefaultZoomLevel;\n    allOK           := true;\n'),
])

# as 0.9.23 has them: no stereo rendering in WebGL (it needs the EXT framebuffer calls), and the
# current folder as a shortstring for the converter
patch('options.inc', [
    ('    {$DEFINE USE_AM_NUMCOLUMN}\n    {$DEFINE USE_S3D_RENDERING}\n',
     '    {$DEFINE USE_AM_NUMCOLUMN}\n    {$IFNDEF WEBGL}\n        {$DEFINE USE_S3D_RENDERING}\n    {$ENDIF}\n'),
])
patch('uPhysFSLayer.pas', [
    ("    cPhysfsId:= GetCurrentDir() + {$IFDEF DARWIN}", "    cPhysfsId:= shortstring(GetCurrentDir()) + {$IFDEF DARWIN}"),
])
# string constants passed as C strings, written as 0.9.23 writes them
patch('uMisc.pas', [
    ("SDL_CreateThread(@SaveScreenshot{$IFDEF SDL2}, 'snapshot'{$ENDIF}, image);", "SDL_CreateThread(@SaveScreenshot{$IFDEF SDL2}, PChar('snapshot'){$ENDIF}, image);"),
])
patch('uStore.pas', [
    ("SDLwindow:= SDL_CreateWindow('hedgewars video rendering (SDL2 hidden window)',", "SDLwindow:= SDL_CreateWindow(PChar('hedgewars video rendering (SDL2 hidden window)'),"),
    ("SDLwindow:= SDL_CreateWindow('Hedgewars', x, y,", "SDLwindow:= SDL_CreateWindow(PChar('Hedgewars'), x, y,"),
])

# pas2c drops Pascal's external name '...': call SDL 2 by its own names
patch('SDLh.pas', [
    ("function  SDL_GetKeyState(numkeys: PLongInt): PByteArray; cdecl; external SDLLibName {$IFDEF SDL2} name 'SDL_GetKeyboardState'{$ENDIF};",
     "function  SDL_GetKeyboardState(numkeys: PLongInt): PByteArray; cdecl; external SDLLibName;"),
])
patch('uInputHandler.pas', [('SDL_GetKeyState(@k);', 'SDL_GetKeyboardState(@k);', 4)])
# no window icon in a browser (SDL 2 has no SDL_WM_SetIcon)
patch('uStore.pas', [
    ('            SDL_WM_SetIcon(ico, 0);\n', '            {$IFNDEF WEBGL}SDL_WM_SetIcon(ico, 0);{$ENDIF}\n'),
])
# additive tint through the shader, as 0.9.24 does it (WebGL has no glTexEnvi); 1.0.0's shaders
patch('uRender.pas', [
    ('procedure setTintAdd(f: boolean); inline;\nbegin\n    if f then\n        glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_ADD)\n    else\n        glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_MODULATE);\nend;',
     "procedure setTintAdd(f: boolean); inline;\nbegin\n    {$IFDEF GL2}\n    if f then\n        glUniform1i(glGetUniformLocation(shaderMain, pchar('tintAdd')), 1)\n    else\n        glUniform1i(glGetUniformLocation(shaderMain, pchar('tintAdd')), 0);\n    {$ELSE}\n    if f then\n        glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_ADD)\n    else\n        glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_MODULATE);\n    {$ENDIF}\nend;"),
])
# 0.9.22's desktop game used SDL 1.2; with SDL 2 it made a GL context only on mobile. Make it with
# SDL 2, as 0.9.23 does.
patch('uStore.pas', [
    ('{$IFDEF MOBILE}\n    // TODO: this function creates an opengles1.1 context', '{$IFDEF SDL2}\n    // TODO: this function creates an opengles1.1 context'),
])
# SDL_GL_SwapWindow returns nothing (declared as 1.0.0 does); with the wrong type the linker put a
# trap in its place
patch('SDLh.pas', [
    ('function  SDL_GL_SwapWindow(window: PSDL_Window): LongInt; cdecl; external SDLLibName;',
     'procedure SDL_GL_SwapWindow(window: PSDL_Window); cdecl; external SDLLibName;'),
])

# Surface2Tex leaves the new texture's Scale unset (0.9.24 sets it): on a desktop that memory happened
# to hold 1, in the browser it holds what was there before, so health bars, hogs and the cursor were
# drawn at a wrong size. Drawing only: the simulation never reads it.
patch('uTextures.pas', [
    ('new(Surface2Tex);\n', 'new(Surface2Tex);\nSurface2Tex^.Scale:= 1;\n'),
])

# With shaders (GL2, all WebGL has) a sprite's move, turn or scale changes the matrix in memory only,
# and 0.9.23 sends it to the GPU at a few places: most sprites were drawn with the one before's
# (hogs scrambled, a huge cursor, empty health bars). 0.9.24 sends it in each draw routine; here it
# is sent before every draw. Drawing only.
import re
for unit in ('uRender.pas', 'uWorld.pas', 'uGearsRender.pas'):
    path = os.path.join(P, unit)
    src = open(path, encoding='latin-1').read()
    src, n = re.subn(r'glDrawArrays\(((?:[^()]|\([^()]*\))*)\)', r'begin UpdateModelviewProjection; glDrawArrays(\1) end', src)
    if n == 0: sys.exit(f'{unit}: no draw calls found')
    open(path, 'w', encoding='latin-1').write(src)

# With shaders, 0.9.23 skips setting a vertex or texture-coordinate pointer that is the same as the
# last one; drawing the land or the water in between binds GPU buffers, so a sprite drawn after took
# its corners from those (hogs flickering between other pictures). 0.9.24 sets them every time.
patch('uRender.pas', [
    ('    if (p = LastTexCoordPointer) and (n = LastTexCoordPointerN) then\n        exit;\n', ''),
    ('    if (p = LastVertexPointer) and (n = LastVertexPointerN) then\n        exit;\n', ''),
    ('    if (p = LastColorPointer) and (n = LastColorPointerN) then\n        exit;\n', ''),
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
