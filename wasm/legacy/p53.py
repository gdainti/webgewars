#!/usr/bin/env python3
"""Make the 0.9.23 engine (protocol 53) convertible by the 1.0.0 pas2c.

usage: p53.py <hw clone at 0.9.23> <hw clone at 1.0.0> [--lenient]
Resets hedgewars/ first. Only changes that do not touch the simulation (see p55.py).
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import prepare, patcher
HW, NEW = sys.argv[1], sys.argv[2]
P = prepare(HW, NEW)
patch = patcher(P, '--lenient' in sys.argv)

# 1.0.0 dropped GLEW (WebGL has the GL2 calls built in)
patch('uRender.pas', [
    ("{$IFDEF PAS2C}\n    if glewInit() <> GLEW_OK then\n        begin\n        WriteLnToConsole('Failed to initialize GLEW.');\n        halt(HaltStartupError);\n        end;\n{$ENDIF}\n\n", ''),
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

# the GL2 renderer loads shaders through PhysFS; 0.9.23 forgot the unit (0.9.24 adds it)
patch('uRender.pas', [
    ('     {$IFDEF GL2}, uMatrix, uConsole{$ENDIF}, uConsts;', '     {$IFDEF GL2}, uMatrix, uConsole, uPhysFSLayer, uDebug{$ENDIF}, uConsts;'),
])

# additive tint (crosshair, team colours) through the shader as 0.9.24 does it; legacy GL has no
# glTexEnvi in WebGL. The page uses 0.9.24's shaders for this version.
patch('uRender.pas', [
    ('procedure setTintAdd(f: boolean); inline;\nbegin\n    if f then\n        glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_ADD)\n    else\n        glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_MODULATE);\nend;',
     "procedure setTintAdd(f: boolean); inline;\nbegin\n    {$IFDEF GL2}\n    if f then\n        glUniform1i(glGetUniformLocation(shaderMain, pchar('tintAdd')), 1)\n    else\n        glUniform1i(glGetUniformLocation(shaderMain, pchar('tintAdd')), 0);\n    {$ELSE}\n    if f then\n        glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_ADD)\n    else\n        glTexEnvi(GL_TEXTURE_ENV, GL_TEXTURE_ENV_MODE, GL_MODULATE);\n    {$ENDIF}\nend;"),
])

# the original developers' "rejoin desyncs" fix (0.9.23 branch, January 2018, in 0.9.24): a message
# without a timestamp (chat, team gone, ...) must not take over the timestamp of the move message before
# it. A replay reads all messages at once, where that happens; it stopped with "queue error" or "Desync".
patch('uIO.pas', [
    ("    if (lastcmd <> nil) and (lastcmd^.cmd = '+') then\n",
     "    if (lastcmd <> nil)\n            and (lastcmd^.cmd = '+') // don't overwrite timestamped msg with non-timestamped one\n"
     "            and (str[1] <> 'F')\n            and (str[1] <> 'G')\n            and (str[1] <> 's')\n            and (str[1] <> 'h')\n            and (str[1] <> 'b')\n    then\n"),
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

# The shader attribute slots, set as 0.9.24 sets them. 0.9.23 leaves all three at 0, which desktop GL
# lets pass; WebGL refuses to link the water shader ("Attribute 'color' aliases attribute 'vertex'").
patch('uVariables.pas', [
    ('    ZoomValue       := cDefaultZoomLevel;\n',
     '    ZoomValue       := cDefaultZoomLevel;\n    aVertex:= 0;\n    aTexCoord:= 1;\n    aColor:= 2;\n'),
])

# The mouse moves the camera by how far it is from the middle of the screen, and is then put back in
# the middle. A browser cannot move the pointer, so the camera ran off by the same distance every
# frame, to the edge of what it may show, and no map was drawn. The page moves the camera (HW_Pan).
patch('uCursor.pas', [
    ('var x, y: LongInt;\nbegin\n    SDL_GetMouseState(@x, @y);\n',
     'var x, y: LongInt;\nbegin\n{$IFDEF WEBGL}\n    exit;\n{$ENDIF}\n    SDL_GetMouseState(@x, @y);\n'),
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
