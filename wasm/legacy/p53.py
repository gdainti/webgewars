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
