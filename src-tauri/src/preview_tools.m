#import <WebKit/WebKit.h>

void helios_preview_reload_origin(void *nativeView) {
    [(__bridge WKWebView *)nativeView reloadFromOrigin];
}

void helios_preview_find(void *nativeView, const char *query, bool backwards,
                         void *context, void (*complete)(void *, int)) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    if (![view respondsToSelector:@selector(findString:withConfiguration:completionHandler:)]) {
        complete(context, -1);
        return;
    }
    WKFindConfiguration *options = [WKFindConfiguration new];
    options.backwards = backwards;
    options.caseSensitive = NO;
    options.wraps = YES;
    [view findString:[NSString stringWithUTF8String:query] withConfiguration:options
        completionHandler:^(WKFindResult *result) { complete(context, result.matchFound ? 1 : 0); }];
}
