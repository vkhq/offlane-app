// Whether this app's Quick Look panel is on screen, and whether it has the
// keyboard. Electron can open the panel (previewFile) but not say when it
// is closed, or that it took the focus from a window.
// Build it with `npm run build:quick-look`; the result, quick_look.node, is
// committed beside this file.
#import <AppKit/AppKit.h>
#include <node_api.h>
// 0: not on screen. 1: on screen. 2: on screen, with the keyboard.
static napi_value State(napi_env env, napi_callback_info info) {
  int32_t state = 0;
  Class panelClass = NSClassFromString(@"QLPreviewPanel");
  if (panelClass && NSThread.isMainThread) {
    for (NSWindow *window in NSApp.windows) {
      if (![window isKindOfClass:panelClass] || !window.visible) continue;
      state = window.keyWindow ? 2 : 1;
      break;
    }
  }
  napi_value result; napi_create_int32(env, state, &result); return result;
}
NAPI_MODULE_INIT() { napi_value fn; napi_create_function(env, "state", NAPI_AUTO_LENGTH, State, nullptr, &fn); napi_set_named_property(env, exports, "state", fn); return exports; }
