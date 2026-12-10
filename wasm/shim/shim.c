/* Entry point and JS bridge for the web build: the engine is built as a library (HWLIBRARY). */
#include <emscripten.h>

int hwengine_RunEngine(int argc, char **argv);

int main(int argc, char **argv) {
    /* the library entry expects the arguments without the program name */
    return hwengine_RunEngine(argc - 1, argv + 1);
}

/* analysis events raised by the patched engine (see patch-engine.py) */
EM_JS(void, hw_event, (int kind, int a, int b, int c, int d), {
    if (Module.onHWEvent) Module.onHWEvent(kind, a, b, c, d);
});

/* headless runs (analysis) have no canvas: give the GL layer a context whose every call is a no-op */
EM_JS(void, hw_stub_gl, (void), {
    var nop = function() { return 0; };
    GLctx = new Proxy({}, { get: function() { return nop; } });
});

EMSCRIPTEN_KEEPALIVE void hw_headless(void) { hw_stub_gl(); }

/* values a mission or campaign keeps between games (high scores, progress): the page stores them */
EM_JS_DEPS(hw_var_deps, "$UTF8ToString,$stringToUTF8");
EM_JS(void, hw_var_set, (int kind, const char *name, const char *value), {
    if (Module.hwSetVar) Module.hwSetVar(kind, UTF8ToString(name), UTF8ToString(value));
});
EM_JS(void, hw_var_read, (int kind, const char *name, char *out, int size), {
    var v = Module.hwGetVar ? Module.hwGetVar(kind, UTF8ToString(name)) : "";
    stringToUTF8(v == null ? "" : String(v), out, size);
});
static char hw_var_buf[256];
const char *hw_var_get(int kind, const char *name) { hw_var_read(kind, name, hw_var_buf, 255); return hw_var_buf; }
