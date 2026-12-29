// フォント、設定、ライブラリの差を 1 つずつ分けて撮る。使い方: fonts <出力先> <フォルダ> [ghostty の設定名]
#define main harness_main
#include "../libghostty/harness.m"
#undef main
int main(int argc, char **argv) {
  @autoreleasepool {
    setvbuf(stdout, NULL, _IOLBF, 0);
#ifdef WITH_GHOSTTY
    if (argc > 1 && argv[1][0] == '+') { ghostty_init(argc, argv); ghostty_cli_try_action(); return 1; }
#endif
    out = @(argv[1]); dir = @(argv[2]);
    [NSApplication sharedApplication]; NSApp.activationPolicy = NSApplicationActivationPolicyRegular;
    [NSApp finishLaunching]; [NSApp activateIgnoringOtherApps:YES]; spin(0.5);
#ifndef WITH_GHOSTTY
    printf("LANG %s\n", [NSLocale.preferredLanguages componentsJoinedByString:@","].UTF8String);
    NSString *T = @"SF%20Mono,Fira%20Code,Fira%20Mono,Roboto%20Mono,Menlo,Consolas,monospace";
    NSDictionary *V = @{
      @"1-now": [NSString stringWithFormat:@"font=%@&lh=1.4", T], @"2-font": @"font=JB&lh=1.4", @"3-thin": @"font=JB&lh=1.4&thin=1",
      @"4-space": @"font=JB&lh=1&thin=1&ls=1", @"5-lig": @"font=JB&lh=1&thin=1&ls=1&lig=1",
      @"6-jp": @"font=JB,JP107&lh=1&thin=1&ls=1&lig=1",
      @"m2-thin": @"font=Menlo&lh=1.4&thin=1", @"m3-space": @"font=Menlo&lh=1&thin=1&ls=1", @"m4-lig": @"font=Menlo&lh=1&thin=1&ls=1&lig=1" };
    for (NSString *n in [V.allKeys sortedArrayUsingSelector:@selector(compare:)]) {
      NSWindow *w = window(760, 580); WKWebView *v = [WKWebView new];
      WKWebViewConfiguration *conf = [WKWebViewConfiguration new]; conf.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
      v = [[WKWebView alloc] initWithFrame:w.contentView.bounds configuration:conf];
      [v _setWindowOcclusionDetectionEnabled:NO]; [v _setOverrideDeviceScaleFactor:2]; [w.contentView addSubview:v];
      NSURLComponents *c = [NSURLComponents componentsWithURL:[NSURL fileURLWithPath:[dir stringByAppendingPathComponent:@"fonts.html"]] resolvingAgainstBaseURL:NO];
      c.percentEncodedQuery = V[n];
      [v loadFileURL:c.URL allowingReadAccessToURL:[NSURL fileURLWithPath:dir]];
      result(v, n);
      __block BOOL done = NO;
      [v takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *i, NSError *e) { savePNG([i CGImageForProposedRect:NULL context:nil hints:nil], [NSString stringWithFormat:@"font-%@.png", n]); done = YES; }];
      for (int i = 0; i < 100 && !done; i++) spin(0.1);
      [w close];
    }
#else
    if (ghostty_init(1, argv) != 0) return 1;
    NSString *name = @(argv[3]);
    startGhostty([dir stringByAppendingFormat:@"/%@.conf", name].UTF8String);
    NSWindow *w = window(760, 580);
    NSView *h = [[NSView alloc] initWithFrame:NSMakeRect(8, 8, 744, 564)]; [w.contentView addSubview:h];
    ghostty_surface_t s = newSurface(h, 2, [NSString stringWithFormat:@"/bin/sh -c 'cat %@/sample.ans; sleep 600'", dir]);
    spin(4); ghostty_surface_draw(s); spin(0.5);
    ghostty_surface_size_s z = ghostty_surface_size(s);
    printf("GHOSTTY %s cell=%ux%u\n", argv[3], z.cell_width_px, z.cell_height_px);
    dumpSurface(h, [NSString stringWithFormat:@"font-ghostty-%@.png", name]);
#endif
    exit(0);
  }
}
