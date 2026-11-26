#import <WebKit/WebKit.h>
#import <string.h>

char *helios_preview_copy_url(void *nativeView) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    const char *url = view.URL.absoluteString.UTF8String;
    return url ? strdup(url) : NULL;
}
