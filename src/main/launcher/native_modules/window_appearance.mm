// Gives one window an appearance of its own, light or dark, whatever the
// rest of the app's is, or lets it follow the app's again. Electron can only
// set that for the whole app (nativeTheme).
// It also rounds a window's corners as continuous curves, which Electron
// can't: its own rounded corners are the system's, of a fixed radius.
// And it gives the menu bar items a name VoiceOver reads, which Electron's
// Tray can't.
// And it says who asked the app to quit, which Electron doesn't: Quit in the
// Dock's menu, another app and logging out all reach the app the same way.
// Build it with `npm run build:window-appearance`; the result,
// window_appearance.node, is committed beside this file.
#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#include <node_api.h>
// The window a native handle names: a Buffer holding its NSView pointer.
static NSWindow *WindowOf(napi_env env, napi_value handle) {
  void *data = nullptr; size_t length = 0; bool isBuffer = false;
  if (napi_is_buffer(env, handle, &isBuffer) != napi_ok || !isBuffer) return nil;
  if (napi_get_buffer_info(env, handle, &data, &length) != napi_ok || length != sizeof(void *)) return nil;
  NSView *view = (__bridge NSView *)*reinterpret_cast<void **>(data);
  return view.window;
}
static napi_value SetDark(napi_env env, napi_callback_info info) {
  size_t argc = 1; napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  napi_value done; napi_get_boolean(env, false, &done);
  if (argc < 1) return done;
  NSWindow *window = WindowOf(env, argv[0]);
  if (!window || !NSThread.isMainThread) return done;
  window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
  napi_get_boolean(env, true, &done); return done;
}
// Clips a view, and all it holds, to a continuous corner of this radius.
static void Round(NSView *view, CGFloat radius) {
  view.wantsLayer = YES;
  view.layer.cornerRadius = radius;
  view.layer.cornerCurve = kCACornerCurveContinuous;
  view.layer.masksToBounds = YES;
}
// Every material view under this one: Electron puts the window's vibrancy
// in one, below the page.
static void RoundMaterials(NSView *view, CGFloat radius, int *found) {
  for (NSView *child in view.subviews) {
    if ([child isKindOfClass:NSVisualEffectView.class]) {
      // Its own mask would draw the system's corner over this one.
      ((NSVisualEffectView *)child).maskImage = nil;
      Round(child, radius);
      *found += 1;
    }
    RoundMaterials(child, radius, found);
  }
}
// Takes a window's native handle and a radius in points; whether its
// material was found and rounded. The window's content is clipped to the
// same corner, so the page's tint doesn't square it off, and its shadow is
// worked out again for the new shape.
static napi_value SetCorner(napi_env env, napi_callback_info info) {
  size_t argc = 2; napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  napi_value done; napi_get_boolean(env, false, &done);
  double radius = 0;
  if (argc < 2 || napi_get_value_double(env, argv[1], &radius) != napi_ok) return done;
  if (!(radius >= 0 && radius <= 200)) return done;
  NSWindow *window = WindowOf(env, argv[0]);
  if (!window || !NSThread.isMainThread || !window.contentView) return done;
  int found = 0;
  RoundMaterials(window.contentView.superview ?: window.contentView, radius, &found);
  Round(window.contentView, radius);
  [window invalidateShadow];
  // Once the new shape has been drawn, as the shadow follows what is drawn.
  dispatch_async(dispatch_get_main_queue(), ^{ [window invalidateShadow]; });
  napi_get_boolean(env, found > 0, &done); return done;
}
// macOS decides whether a click on a panel brings its app forward as the
// panel is made. Electron makes the window first and says it is such a
// panel after, which macOS then doesn't act on, so each click brought the
// whole app forward. This says it again in the one way macOS hears late.
@interface NSWindow (OfflanePanel)
- (void)_setPreventsActivation:(BOOL)prevents;
@end
// Takes a window's native handle; whether its clicks now leave the app in
// front where it is.
static napi_value KeepInactive(napi_env env, napi_callback_info info) {
  size_t argc = 1; napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  napi_value done; napi_get_boolean(env, false, &done);
  if (argc < 1) return done;
  NSWindow *window = WindowOf(env, argv[0]);
  if (!window || !NSThread.isMainThread || !(window.styleMask & NSWindowStyleMaskNonactivatingPanel)) return done;
  if (![window respondsToSelector:@selector(_setPreventsActivation:)]) return done;
  [window _setPreventsActivation:YES];
  napi_get_boolean(env, true, &done); return done;
}
// Electron's menu bar items have no accessibility name: VoiceOver reads
// their tooltip as help, and an item with a picture alone reads as nothing.
// macOS keeps each item in a window of its own, which knows the item, but
// says so only privately: only such windows are asked.
@interface NSWindow (OfflaneStatusItem)
- (NSStatusItem *)statusItem;
@end
// A string argument of at most `size - 1` bytes; nil if it isn't one, or is
// empty or longer.
static NSString *StringOf(napi_env env, napi_value value, char *buffer, size_t size) {
  size_t length = 0;
  if (napi_get_value_string_utf8(env, value, nullptr, 0, &length) != napi_ok) return nil;
  if (length == 0 || length >= size) return nil;
  if (napi_get_value_string_utf8(env, value, buffer, size, &length) != napi_ok) return nil;
  return [NSString stringWithUTF8String:buffer];
}
// Takes a window's native handle and "light", "dark" or "system"; whether
// the window now has that appearance. "system" clears the window's own, so
// it follows the app's, which follows macOS where nativeTheme lets it.
static napi_value SetAppearance(napi_env env, napi_callback_info info) {
  size_t argc = 2; napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  napi_value done; napi_get_boolean(env, false, &done);
  if (argc < 2) return done;
  char lookBuffer[16];
  NSString *look = StringOf(env, argv[1], lookBuffer, sizeof lookBuffer);
  if (!look) return done;
  NSAppearance *appearance = nil;
  if ([look isEqualToString:@"light"]) {
    appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua];
  } else if ([look isEqualToString:@"dark"]) {
    appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
  } else if (![look isEqualToString:@"system"]) {
    return done;
  }
  NSWindow *window = WindowOf(env, argv[0]);
  if (!window || !NSThread.isMainThread) return done;
  window.appearance = appearance;
  napi_get_boolean(env, true, &done); return done;
}
// Takes the name a menu bar item was saved under (the Tray's GUID, which
// Electron gives it as its autosave name) and the label VoiceOver is to
// read; whether such an item was found and labelled. The name is matched
// as part of the autosave name, in case Electron adds to it.
static napi_value LabelStatusItem(napi_env env, napi_callback_info info) {
  size_t argc = 2; napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  napi_value done; napi_get_boolean(env, false, &done);
  if (argc < 2 || !NSThread.isMainThread) return done;
  char nameBuffer[256]; char labelBuffer[1024];
  NSString *name = StringOf(env, argv[0], nameBuffer, sizeof nameBuffer);
  NSString *label = StringOf(env, argv[1], labelBuffer, sizeof labelBuffer);
  if (!name || !label) return done;
  bool found = false;
  for (NSWindow *window in NSApp.windows) {
    if (![NSStringFromClass(window.class) containsString:@"StatusBar"]) continue;
    if (![window respondsToSelector:@selector(statusItem)]) continue;
    id item = [window statusItem];
    if (![item isKindOfClass:NSStatusItem.class]) continue;
    NSStatusItem *statusItem = (NSStatusItem *)item;
    NSString *saved = statusItem.autosaveName;
    if (!saved || [saved rangeOfString:name].location == NSNotFound) continue;
    NSStatusBarButton *button = statusItem.button;
    if (!button) continue;
    button.accessibilityLabel = label;
    if (button.image) button.image.accessibilityDescription = label;
    found = true;
  }
  napi_get_boolean(env, found, &done); return done;
}
// Gives an object a property holding this text.
static void SetText(napi_env env, napi_value object, const char *name, NSString *text) {
  napi_value value;
  napi_create_string_utf8(env, text.UTF8String, NAPI_AUTO_LENGTH, &value);
  napi_set_named_property(env, object, name, value);
}
// The quit Apple event being handled right now, or null when there is none:
// the bundle ID of the app that sent it ("" when it can't be told, as for a
// program that is no app), and its reason, a code of four letters it carries
// when the person logs out, restarts or shuts down ("" for one that can't be
// read, null when it has none). macOS itself writes down the sender's
// process, so an event can't claim another's. Only right during Electron's
// before-quit, which comes while the event is being handled.
static napi_value QuitEvent(napi_env env, napi_callback_info info) {
  napi_value none; napi_get_null(env, &none);
  if (!NSThread.isMainThread) return none;
  NSAppleEventDescriptor *event = NSAppleEventManager.sharedAppleEventManager.currentAppleEvent;
  if (!event || event.eventClass != kCoreEventClass || event.eventID != kAEQuitApplication) return none;
  NSString *sender = nil;
  pid_t pid = [event attributeDescriptorForKeyword:keySenderPIDAttr].int32Value;
  if (pid > 0) sender = [NSRunningApplication runningApplicationWithProcessIdentifier:pid].bundleIdentifier;
  // Apple reads it as an attribute; some senders put it among the parameters.
  NSAppleEventDescriptor *why = [event attributeDescriptorForKeyword:kAEQuitReason]
    ?: [event paramDescriptorForKeyword:kAEQuitReason];
  napi_value asked; napi_create_object(env, &asked);
  SetText(env, asked, "sender", sender ?: @"");
  if (!why) {
    napi_set_named_property(env, asked, "reason", none);
    return asked;
  }
  OSType code = why.typeCodeValue;
  const char letters[] = { (char)(code >> 24), (char)(code >> 16), (char)(code >> 8), (char)code };
  NSString *reason = code == 0 ? nil : [[NSString alloc] initWithBytes:letters length:sizeof letters encoding:NSMacOSRomanStringEncoding];
  SetText(env, asked, "reason", reason ?: @"");
  return asked;
}
NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "setDark", NAPI_AUTO_LENGTH, SetDark, nullptr, &fn); napi_set_named_property(env, exports, "setDark", fn);
  napi_create_function(env, "setAppearance", NAPI_AUTO_LENGTH, SetAppearance, nullptr, &fn); napi_set_named_property(env, exports, "setAppearance", fn);
  napi_create_function(env, "setCorner", NAPI_AUTO_LENGTH, SetCorner, nullptr, &fn); napi_set_named_property(env, exports, "setCorner", fn);
  napi_create_function(env, "keepInactive", NAPI_AUTO_LENGTH, KeepInactive, nullptr, &fn); napi_set_named_property(env, exports, "keepInactive", fn);
  napi_create_function(env, "labelStatusItem", NAPI_AUTO_LENGTH, LabelStatusItem, nullptr, &fn); napi_set_named_property(env, exports, "labelStatusItem", fn);
  napi_create_function(env, "quitEvent", NAPI_AUTO_LENGTH, QuitEvent, nullptr, &fn); napi_set_named_property(env, exports, "quitEvent", fn);
  return exports;
}
