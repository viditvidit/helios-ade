#import <WebKit/WebKit.h>

// Private WebKit API. Only compiled for local builds with macos-promotion.
@interface WKPreferences (HeliosDisplayRefresh)
+ (NSArray *)_features;
- (void)_setEnabled:(BOOL)enabled forFeature:(id)feature;
@end

void helios_prefer_display_refresh_rate(void *nativeView) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    WKPreferences *preferences = view.configuration.preferences;
    if (![WKPreferences respondsToSelector:@selector(_features)] ||
        ![preferences respondsToSelector:@selector(_setEnabled:forFeature:)]) return;

    @try {
        for (id feature in [WKPreferences _features]) {
            if ([feature respondsToSelector:@selector(key)] &&
                [[feature key] isEqual:@"PreferPageRenderingUpdatesNear60FPSEnabled"]) {
                [preferences _setEnabled:NO forFeature:feature];
                return;
            }
        }
    } @catch (NSException *exception) {
        // A different WebKit version may reject the preference. Keep its default.
    }
}
