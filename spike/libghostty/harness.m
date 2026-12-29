// libghostty(描画まで含むほう)と WKWebView の xterm.js を、同じ見本で並べて撮る。
// 使い方: harness <出力先> <このフォルダの絶対パス>
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <IOSurface/IOSurface.h>
#import <CoreImage/CoreImage.h>
#import <ImageIO/ImageIO.h>
#include <mach/mach.h>
#ifdef WITH_GHOSTTY
#include "ghostty.h"
#endif

@interface WKWebView (Spi)
- (void)_setOverrideDeviceScaleFactor:(CGFloat)f;
- (void)_setWindowOcclusionDetectionEnabled:(BOOL)f;
@end

static NSString *out, *dir;
static void spin(double s) {
  NSDate *end = [NSDate dateWithTimeIntervalSinceNow:s];
  while ([end timeIntervalSinceNow] > 0)
    [[NSRunLoop currentRunLoop] runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.02]];
}
static void savePNG(CGImageRef img, NSString *name) {
  if (!img) { printf("NG   %s: no image\n", name.UTF8String); return; }
  NSURL *u = [NSURL fileURLWithPath:[out stringByAppendingPathComponent:name]];
  CGImageDestinationRef d = CGImageDestinationCreateWithURL((CFURLRef)u, CFSTR("public.png"), 1, NULL);
  CGImageDestinationAddImage(d, img, NULL);
  bool ok = CGImageDestinationFinalize(d);
  printf("%s %s %zux%zu\n", ok ? "SAVE" : "NG  ", name.UTF8String, CGImageGetWidth(img), CGImageGetHeight(img));
}
static void screenshot(NSWindow *w, NSString *name) {
  spin(0.5);
  NSTask *t = [NSTask launchedTaskWithLaunchPath:@"/usr/sbin/screencapture"
    arguments:@[@"-x", @"-o", [NSString stringWithFormat:@"-l%ld", (long)w.windowNumber], [out stringByAppendingPathComponent:name]]];
  [t waitUntilExit];
  printf("SHOT %s exit=%d\n", name.UTF8String, t.terminationStatus);
}

// ---- libghostty ----
#ifdef WITH_GHOSTTY
static ghostty_app_t app;
static void wakeup(void *u) { dispatch_async(dispatch_get_main_queue(), ^{ if (app) ghostty_app_tick(app); }); }
static bool action(ghostty_app_t a, ghostty_target_s t, ghostty_action_s x) { return false; }
static ghostty_clipboard_read_result_e readClip(void *u, ghostty_clipboard_e c, void *s, const char *const *m, size_t n, bool b) { return GHOSTTY_CLIPBOARD_READ_UNAVAILABLE; }
static void confirmClip(void *u, const ghostty_clipboard_confirm_s *c, void *s, ghostty_clipboard_request_e r) {}
static void writeClip(void *u, ghostty_clipboard_e c, const ghostty_clipboard_content_s *x, size_t n, bool b) {}
static void closeSurface(void *u, bool b) {}

static bool startGhostty(const char *conf) {
  ghostty_config_t c = ghostty_config_new();
  ghostty_config_load_file(c, conf);
  ghostty_config_finalize(c);
  for (uint32_t i = 0; i < ghostty_config_diagnostics_count(c); i++)
    printf("diag %s\n", ghostty_config_get_diagnostic(c, i).message);
  ghostty_runtime_config_s rt = { .wakeup_cb = wakeup, .action_cb = action, .read_clipboard_cb = readClip,
    .confirm_read_clipboard_cb = confirmClip, .write_clipboard_cb = writeClip, .close_surface_cb = closeSurface };
  app = ghostty_app_new(&rt, c);
  return app != NULL;
}
static ghostty_surface_t newSurface(NSView *v, double scale, NSString *cmd) {
  ghostty_surface_config_s s = ghostty_surface_config_new();
  s.platform_tag = GHOSTTY_PLATFORM_MACOS;
  s.platform.macos.nsview = (__bridge void *)v;
  s.scale_factor = scale;
  s.command = cmd.UTF8String;
  s.working_directory = dir.UTF8String;
  ghostty_surface_t f = ghostty_surface_new(app, &s);
  if (!f) { printf("NG   ghostty_surface_new\n"); return NULL; }
  ghostty_surface_set_content_scale(f, scale, scale);
  ghostty_surface_set_size(f, v.bounds.size.width * scale, v.bounds.size.height * scale);
  ghostty_surface_set_focus(f, true);
  return f;
}
static void dumpSurface(NSView *v, NSString *name) {
  id c = v.layer.contents;
  if (!c || CFGetTypeID((__bridge CFTypeRef)c) != IOSurfaceGetTypeID()) { printf("NG   %s: contents=%s\n", name.UTF8String, [[c description] UTF8String]); return; }
  CIImage *ci = [CIImage imageWithIOSurface:(__bridge IOSurfaceRef)c];
  CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGImageRef img = [[CIContext context] createCGImage:ci fromRect:ci.extent format:kCIFormatRGBA8 colorSpace:cs];
  savePNG(img, name);
}
#endif
static double footprintMB(void) {
  task_vm_info_data_t i; mach_msg_type_number_t n = TASK_VM_INFO_COUNT;
  task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&i, &n); return i.phys_footprint / 1048576.0;
}
static NSWindow *window(CGFloat w, CGFloat h) {
  NSWindow *n = [[NSWindow alloc] initWithContentRect:NSMakeRect(40, 40, w, h) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
  n.releasedWhenClosed = NO;
  [n makeKeyAndOrderFront:nil];
  return n;
}

// ---- WKWebView ----
static WKWebView *web(NSWindow *w, NSString *file, NSString *query, double scale) {
  WKWebViewConfiguration *conf = [WKWebViewConfiguration new];
  conf.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
  WKWebView *v = [[WKWebView alloc] initWithFrame:w.contentView.bounds configuration:conf];
  // CI の画面では「隠れている」と見なされ、requestAnimationFrame が止まる
  [v _setWindowOcclusionDetectionEnabled:NO];
  v.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  if (scale > 0) [v _setOverrideDeviceScaleFactor:scale];
  [w.contentView addSubview:v];
  NSURLComponents *c = [NSURLComponents componentsWithURL:[NSURL fileURLWithPath:[dir stringByAppendingPathComponent:file]] resolvingAgainstBaseURL:NO];
  c.query = query;
  [v loadFileURL:c.URL allowingReadAccessToURL:[NSURL fileURLWithPath:dir]];
  return v;
}
static NSDictionary *result(WKWebView *v, NSString *label) {
  __block NSDictionary *r = nil;
  for (int i = 0; i < 60 && !r; i++) {
    spin(0.25);
    [v evaluateJavaScript:@"window.RESULT" completionHandler:^(id x, NSError *e) {
      if ([x isKindOfClass:NSString.class]) r = [NSJSONSerialization JSONObjectWithData:[x dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    }];
  }
  NSMutableDictionary *m = [r mutableCopy]; [m removeObjectForKey:@"png"];
  NSData *j = m ? [NSJSONSerialization dataWithJSONObject:m options:NSJSONWritingSortedKeys error:nil] : nil;
  printf("WEB  %s %s\n", label.UTF8String, j ? [[NSString alloc] initWithData:j encoding:NSUTF8StringEncoding].UTF8String : "NO RESULT");
  return r;
}

static void snap(WKWebView *v, NSString *name) {
  __block BOOL done = NO;
  [v takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *i, NSError *e) { savePNG([i CGImageForProposedRect:NULL context:nil hints:nil], name); done = YES; }];
  for (int i = 0; i < 100 && !done; i++) spin(0.1);
}

int main(int argc, char **argv) {
  @autoreleasepool {
    setvbuf(stdout, NULL, _IOLBF, 0);
    out = @(argv[1]); dir = @(argv[2]);
    [NSApplication sharedApplication];
    NSApp.activationPolicy = NSApplicationActivationPolicyRegular;
    [NSApp finishLaunching];
    [NSApp activateIgnoringOtherApps:YES];
    spin(0.5);

    BOOL second = argc > 3; // 2 回目の調査(横幅と、記号のつながり)だけを動かす
#ifndef WITH_GHOSTTY
    if (second) {
      for (NSString *q in @[@"v=off", @"v=on", @"v=full", @"v=on&font=Menlo"]) {
        NSWindow *w = window(760, 330); WKWebView *v = web(w, @"lig.html", q, 2); result(v, q);
        snap(v, [NSString stringWithFormat:@"lig-%@.png", [q stringByReplacingOccurrencesOfString:@"&font=" withString:@"-"]]);
        [v evaluateJavaScript:@"GO()" completionHandler:nil];
        __block id ms = nil;
        for (int i = 0; i < 160 && !ms; i++) { spin(0.25); [v evaluateJavaScript:@"window.SPEED" completionHandler:^(id x, NSError *e) { if ([x isKindOfClass:NSNumber.class]) ms = x; }]; }
        printf("SPEED %s 5MB=%sms\n", q.UTF8String, [[ms description] UTF8String]); [w close];
      }
      for (NSString *k in @[@"0", @"-2"]) {
        NSWindow *w = window(720, 620); WKWebView *v = web(w, @"replay.html", [@"f=r1&skew=" stringByAppendingString:k], 2); result(v, k);
        snap(v, [NSString stringWithFormat:@"claude-xterm-skew%@.png", k]); [w close];
      }
      printf("DONE\n"); exit(0);
    }
    // 1. xterm.js を、Retina と同じ 2 倍の細かさで描く
    for (NSString *n in @[@"now.1", @"webglThin.1", @"now.2", @"webglThin.2", @"now.3", @"webglThin.3", @"dom", @"nowJB", @"fixed.1", @"fixed.2", @"fixedMenlo"]) {
      NSWindow *w = window(760, 500);
      WKWebView *v = web(w, @"web.html", [@"v=" stringByAppendingString:[n componentsSeparatedByString:@"."][0]], 2);
      NSDictionary *r = result(v, n);
      NSString *p = r[@"png"];
      if ([p isKindOfClass:NSString.class])
        [[[NSData alloc] initWithBase64EncodedString:[p substringFromIndex:22] options:0] writeToFile:[out stringByAppendingFormat:@"/web-%@-canvas.png", n] atomically:YES];
      __block BOOL done = NO;
      [v takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *i, NSError *e) {
        savePNG([i CGImageForProposedRect:NULL context:nil hints:nil], [NSString stringWithFormat:@"web-%@-snap.png", n]); done = YES; }];
      for (int i = 0; i < 100 && !done; i++) spin(0.1);
      [w close];
    }
    // 2. 左端が小数の位置に来たときに、にじむか(実際の画面を撮る。画面は 1 倍)
    for (NSString *dx in @[@"0", @"0.5"]) for (NSString *n in @[@"now", @"dom"]) {
      NSWindow *w = window(760, 500);
      WKWebView *v = web(w, @"web.html", [NSString stringWithFormat:@"v=%@&dx=%@", n, dx], 0);
      result(v, [n stringByAppendingFormat:@" dx=%@", dx]);
      screenshot(w, [NSString stringWithFormat:@"screen-%@-dx%@.png", n, dx]);
      [w close];
    }

#else
    // 3. libghostty で同じ見本を描く
    if (ghostty_init(argc, argv) != 0) { printf("NG   ghostty_init\n"); return 1; }
    NSString *cat = [NSString stringWithFormat:@"/bin/sh -c 'cat %@/sample.ans; sleep 600'", dir];
    if (!startGhostty([dir stringByAppendingPathComponent:@"ghostty.conf"].UTF8String)) { printf("NG   ghostty_app_new\n"); return 1; }
    if (second) {
      // 本物の Claude Code を libghostty の中で開き、幅を 1 フレームずつ変える。大きさは libghostty が自分で PTY に伝える
      NSWindow *w = window(760, 560);
      NSView *h = [[NSView alloc] initWithFrame:NSMakeRect(8, 8, 744, 544)]; [w.contentView addSubview:h];
      double m0 = footprintMB();
      ghostty_surface_t s = newSurface(h, 2, [NSString stringWithFormat:@"/bin/sh %@/run-claude.sh", dir]);
      spin(9); ghostty_surface_draw(s); spin(0.5); dumpSurface(h, @"claude-ghostty-1-before.png");
      printf("MEM  libghostty の画面を開く前=%.0fMB 後=%.0fMB\n", m0, footprintMB());
      int bad = 0;
      for (int r = 0; r < 41; r++) {
        double a = r % 2 ? 530 : 744, b = r % 2 ? 744 : 530;
        for (int f = 1; f <= 30; f++) { double x = a + (b - a) * f / 30; [h setFrameSize:NSMakeSize(x, 544)]; ghostty_surface_set_size(s, x * 2, 1088); spin(0.016); }
        spin(0.4);
        ghostty_surface_size_s z = ghostty_surface_size(s);
        NSTask *t = [NSTask new]; t.launchPath = @"/bin/sh"; t.arguments = @[@"-c", [NSString stringWithFormat:@"stty size < $(cat %@/tty)", dir]];
        NSPipe *p = [NSPipe pipe]; t.standardOutput = p; [t launch]; [t waitUntilExit];
        NSString *o = [[NSString alloc] initWithData:[p.fileHandleForReading readDataToEndOfFile] encoding:NSUTF8StringEncoding];
        int pty = [[o componentsSeparatedByString:@" "].lastObject intValue];
        if (pty != z.columns) { bad++; printf("NG round %d surface=%d pty=%d\n", r, z.columns, pty); }
        if (r < 2 || r == 40) { ghostty_surface_draw(s); spin(0.3); dumpSurface(h, [NSString stringWithFormat:@"claude-ghostty-round%d.png", r]); printf("round %d surface=%d pty=%d\n", r, z.columns, pty); }
      }
      printf("GHOSTTY-RESIZE 41回のうち食い違い=%d\nDONE\n", bad); exit(0);
    }
    {
      NSWindow *w = window(760, 500);
      NSView *h = [[NSView alloc] initWithFrame:NSMakeRect(8, 8, 744, 484)];
      [w.contentView addSubview:h];
      ghostty_surface_t s = newSurface(h, 2, cat);
      if (s) {
        spin(4); ghostty_surface_draw(s); spin(0.5);
        ghostty_surface_size_s z = ghostty_surface_size(s);
        printf("GHOSTTY cols=%d rows=%d cell=%ux%u\n", z.columns, z.rows, z.cell_width_px, z.cell_height_px);
        dumpSurface(h, @"ghostty-default.png");
        // 4. 変換中の文字(下線つき)を渡す
        const char *pre = "にほんごの変換";
        ghostty_surface_preedit(s, pre, strlen(pre)); spin(0.5); ghostty_surface_draw(s); spin(0.3);
        double x, y, ww, hh; ghostty_surface_ime_point(s, &x, &y, &ww, &hh);
        printf("IME  point=%.1f,%.1f size=%.1fx%.1f\n", x, y, ww, hh);
        dumpSurface(h, @"ghostty-preedit.png");
        ghostty_surface_free(s);
      }
      [w close];
    }
    // 5. WebView の右半分に重ねる。HTML のモーダルとの重なり順を見る
    {
      NSWindow *w = window(900, 560);
      WKWebView *v = web(w, @"overlay.html", nil, 0);
      NSView *h = [[NSView alloc] initWithFrame:NSMakeRect(450, 0, 450, 560 - 36)];
      [w.contentView addSubview:h positioned:NSWindowAbove relativeTo:v];
      ghostty_surface_t s = newSurface(h, w.backingScaleFactor, cat);
      spin(3);
      screenshot(w, @"overlay-1-normal.png");
      [v evaluateJavaScript:@"document.body.classList.add('open')" completionHandler:nil];
      spin(0.5);
      screenshot(w, @"overlay-2-modal-hidden-behind.png");
      h.hidden = YES; if (s) ghostty_surface_set_occlusion(s, false);
      screenshot(w, @"overlay-3-native-hidden.png");
      h.hidden = NO; [v evaluateJavaScript:@"document.body.classList.remove('open')" completionHandler:nil];
      // 6. 外から文字を送る(Approve の結果を送るのと同じ)
      ghostty_surface_t e = newSurface(h, w.backingScaleFactor, [NSString stringWithFormat:@"/bin/sh -c 'python3 %@/fake-claude.py %@/received.txt'", dir, out]);
      spin(3);
      const char *msg = "承認しました。コミットしてください。";
      if (e) { ghostty_surface_text(e, msg, strlen(msg)); spin(0.3);
        ghostty_input_key_s k = { .action = GHOSTTY_ACTION_PRESS, .keycode = 36, .text = "\r", .unshifted_codepoint = '\r' };
        printf("KEY  enter handled=%d\n", ghostty_surface_key(e, k)); spin(1);
        screenshot(w, @"overlay-4-sent.png"); }
    }
#endif
    printf("DONE\n");
    exit(0);
  }
}
