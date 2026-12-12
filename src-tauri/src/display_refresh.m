#import <WebKit/WebKit.h>

#include <stdbool.h>

// Private WebKit API for direct macOS distribution.
@interface WKPreferences (HeliosDisplayRefresh)
+ (NSArray *)_features;
- (void)_setEnabled:(BOOL)enabled forFeature:(id)feature;
@end

bool helios_set_high_refresh_rate(void *nativeView, bool enabled) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    WKPreferences *preferences = view.configuration.preferences;
    if (![WKPreferences respondsToSelector:@selector(_features)] ||
        ![preferences respondsToSelector:@selector(_setEnabled:forFeature:)]) return false;

    @try {
        for (id feature in [WKPreferences _features]) {
            if ([feature respondsToSelector:@selector(key)] &&
                [[feature key] isEqual:@"PreferPageRenderingUpdatesNear60FPSEnabled"]) {
                [preferences _setEnabled:!enabled forFeature:feature];
                return true;
            }
        }
    } @catch (NSException *exception) {
        // A different WebKit version may reject the preference. Keep its default.
    }
    return false;
}
