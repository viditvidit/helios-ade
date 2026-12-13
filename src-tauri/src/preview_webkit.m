#import <WebKit/WebKit.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/runtime.h>
#import <string.h>

typedef struct { double left, top, width, height, radius; } HeliosCutout;
typedef struct { double left, top, width, height, logicalWidth, logicalHeight; } HeliosBounds;

// The child browser paints above the app renderer. Cut the same holes in its
// compositing layer and hit testing so the renderer can draw and receive clicks.
@interface HeliosPreviewMask : CALayer
@property (nonatomic, copy) NSArray *cutouts;
@end

@implementation HeliosPreviewMask
- (void)drawInContext:(CGContextRef)context {
    CGContextSetGrayFillColor(context, 1, 1);
    CGContextFillRect(context, self.bounds);
    CGContextSetBlendMode(context, kCGBlendModeClear);
    for (id cutout in self.cutouts) {
        CGContextAddPath(context, (__bridge CGPathRef)cutout);
        CGContextFillPath(context);
    }
}
@end

// Keep the mask in window coordinates. AppKit maps events into the logical
// viewport via the inner view's frame-to-bounds transform.
@interface HeliosViewport : NSView
@end
@implementation HeliosViewport
- (void)willRemoveSubview:(NSView *)subview {
    [super willRemoveSubview:subview];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!self.subviews.count) [self removeFromSuperview];
    });
}
@end

@interface HeliosPreviewClip : NSView
@property (nonatomic, copy) NSArray *cutouts;
@end

@implementation HeliosPreviewClip
- (NSView *)hitTest:(NSPoint)point {
    if (self.hidden) return nil;
    NSPoint local = [self convertPoint:point fromView:self.superview];
    for (id cutout in self.cutouts) {
        if (CGPathContainsPoint((__bridge CGPathRef)cutout, NULL, local, false)) return nil;
    }
    NSView *hit = [super hitTest:point];
    return hit == self ? nil : hit;
}

- (void)willRemoveSubview:(NSView *)subview {
    [super willRemoveSubview:subview];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!self.subviews.count) [self removeFromSuperview];
    });
}
@end

void helios_preview_layout(void *nativeView, const HeliosBounds *bounds, const HeliosCutout *cutouts, size_t count) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    HeliosPreviewClip *clip;
    NSView *parent = view.superview;
    HeliosViewport *viewport;
    if ([parent isKindOfClass:HeliosViewport.class]) {
        viewport = (HeliosViewport *)parent;
        clip = (HeliosPreviewClip *)viewport.superview;
    } else if (!bounds) {
        view.hidden = YES;
        return;
    } else if (parent) {
        NSRect frame = [parent convertRect:view.frame toView:nil];
        NSResponder *focused = view.window.firstResponder;
        BOOL restoreFocus = [focused isKindOfClass:NSView.class] && [(NSView *)focused isDescendantOf:view];
        clip = [[HeliosPreviewClip alloc] initWithFrame:parent.bounds];
        clip.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        clip.wantsLayer = YES;
        [parent addSubview:clip positioned:NSWindowAbove relativeTo:view];
        [view removeFromSuperview];
        viewport = [[HeliosViewport alloc] initWithFrame:[clip convertRect:frame fromView:nil]];
        viewport.autoresizesSubviews = NO;
        [clip addSubview:viewport];
        view.autoresizingMask = NSViewNotSizable;
        [viewport addSubview:view];
        if (restoreFocus) [view.window makeFirstResponder:focused];
    } else {
        return;
    }

    if (!bounds && view.hidden && clip.hidden && !clip.layer.mask && !clip.cutouts.count) return;

    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    if (bounds) {
        NSRect frame = NSMakeRect(bounds->left, NSHeight(clip.bounds) - bounds->top - bounds->height,
                                  bounds->width, bounds->height);
        NSRect logical = NSMakeRect(0, 0, bounds->logicalWidth ?: frame.size.width,
                                    bounds->logicalHeight ?: frame.size.height);
        if (!NSEqualRects(viewport.frame, frame)) viewport.frame = frame;
        if (!NSEqualRects(viewport.bounds, logical)) viewport.bounds = logical;
        if (!NSEqualRects(view.frame, logical)) view.frame = logical;
    }
    if (!bounds || !count) {
        clip.cutouts = nil;
        clip.layer.mask = nil;
    } else {
        NSMutableArray *paths = [NSMutableArray arrayWithCapacity:count];
        CGRect rects[128];
        BOOL overlaps = NO;
        for (size_t i = 0; i < count; i++) {
            HeliosCutout cutout = cutouts[i];
            CGRect rect = CGRectMake(cutout.left, NSHeight(clip.bounds) - cutout.top - cutout.height,
                                     cutout.width, cutout.height);
            rects[i] = rect;
            for (size_t j = 0; j < i && !overlaps; j++) {
                if (CGRectIntersectsRect(rects[j], rect)) overlaps = YES;
            }
            CGFloat radius = MIN(cutout.radius, MIN(cutout.width, cutout.height) / 2);
            CGPathRef path = CGPathCreateWithRoundedRect(rect, radius, radius, NULL);
            [paths addObject:CFBridgingRelease(path)];
        }
        clip.cutouts = paths;
        if (!overlaps) {
            // Non-overlapping cutouts mask on the GPU without rasterizing a full-window Retina bitmap.
            CAShapeLayer *shape = [clip.layer.mask isKindOfClass:CAShapeLayer.class]
                ? (CAShapeLayer *)clip.layer.mask : [CAShapeLayer layer];
            CGMutablePathRef combined = CGPathCreateMutable();
            CGPathAddRect(combined, NULL, clip.layer.bounds);
            for (id path in paths) CGPathAddPath(combined, NULL, (__bridge CGPathRef)path);
            shape.frame = clip.layer.bounds;
            shape.fillRule = kCAFillRuleEvenOdd;
            shape.fillColor = [NSColor blackColor].CGColor;
            shape.path = combined;
            CGPathRelease(combined);
            clip.layer.mask = shape;
        } else {
            HeliosPreviewMask *mask = [clip.layer.mask isKindOfClass:HeliosPreviewMask.class]
                ? (HeliosPreviewMask *)clip.layer.mask : [HeliosPreviewMask layer];
            mask.contentsScale = clip.window.backingScaleFactor ?: 2.0;
            mask.frame = clip.layer.bounds;
            mask.cutouts = paths;
            [mask setNeedsDisplay];
            [mask displayIfNeeded];
            clip.layer.mask = mask;
        }
    }
    BOOL hidden = bounds == NULL;
    view.hidden = hidden;
    clip.hidden = hidden;
    [CATransaction commit];
}

// Wry owns navigation policy. Forward its delegate methods and record the failures
// that are missing from Tauri's page-load events.
@interface HeliosPreviewNavigation : NSObject <WKNavigationDelegate>
@property (nonatomic, weak) id<WKNavigationDelegate> upstream;
@property (nonatomic, strong) WKNavigation *current;
@property (nonatomic, copy) NSString *failedURL;
@end

@implementation HeliosPreviewNavigation
- (BOOL)respondsToSelector:(SEL)selector {
    return [super respondsToSelector:selector] || [self.upstream respondsToSelector:selector];
}

- (id)forwardingTargetForSelector:(SEL)selector {
    return [self.upstream respondsToSelector:selector] ? self.upstream : [super forwardingTargetForSelector:selector];
}

- (void)webView:(WKWebView *)view didStartProvisionalNavigation:(WKNavigation *)navigation {
    self.current = navigation;
    self.failedURL = nil;
    if ([self.upstream respondsToSelector:_cmd]) [self.upstream webView:view didStartProvisionalNavigation:navigation];
}

- (void)recordFailure:(NSError *)error navigation:(WKNavigation *)navigation {
    if (self.current != navigation) return;
    if ([error.domain isEqualToString:NSURLErrorDomain] && error.code == NSURLErrorCancelled) return;
    // Policy interruptions (102), such as Wry turning a response into a denied download, and plug-in
    // handled loads (204) leave the current page in place, so they are not load failures.
    if ([error.domain isEqualToString:@"WebKitErrorDomain"] && (error.code == 102 || error.code == 204)) return;
    self.failedURL = [error.userInfo[NSURLErrorFailingURLErrorKey] absoluteString] ?: @"";
}

- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self recordFailure:error navigation:navigation];
    if ([self.upstream respondsToSelector:_cmd]) [self.upstream webView:view didFailProvisionalNavigation:navigation withError:error];
}

- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self recordFailure:error navigation:navigation];
    if ([self.upstream respondsToSelector:_cmd]) [self.upstream webView:view didFailNavigation:navigation withError:error];
}
@end

// Only preview children opt into WebKit's private in-process inspector.
@protocol HeliosInspector <NSObject>
- (void)show;
@end

@interface WKWebView (HeliosInspector)
- (id<HeliosInspector>)_inspector;
@end

static bool enableInspector(WKWebView *view) {
    @try {
        [view.configuration.preferences setValue:@YES forKey:@"developerExtrasEnabled"];
        return true;
    } @catch (NSException *exception) {
        return false;
    }
}

bool helios_preview_inspect(void *nativeView) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    @try {
        if (!view.window || view.hidden || ![view respondsToSelector:@selector(_inspector)] || !enableInspector(view)) return false;
        id<HeliosInspector> inspector = [view _inspector];
        if (![inspector respondsToSelector:@selector(show)]) return false;
        [inspector show];
        return true;
    } @catch (NSException *exception) {
        return false;
    }
}

// WebKit supplies the opener's configuration. Keep its data store and opener
// relationship but avoid sharing the preview's developer preferences.
void helios_popup_preferences(void *configuration) {
    WKWebViewConfiguration *config = (__bridge WKWebViewConfiguration *)configuration;
    WKPreferences *preferences = [WKPreferences new];
    preferences.javaScriptCanOpenWindowsAutomatically = config.preferences.javaScriptCanOpenWindowsAutomatically;
    config.preferences = preferences;
}

static char navigationKey;

void helios_preview_observe_navigation(void *nativeView) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    enableInspector(view);
    HeliosPreviewNavigation *delegate = [HeliosPreviewNavigation new];
    delegate.upstream = view.navigationDelegate;
    objc_setAssociatedObject(view, &navigationKey, delegate, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    view.navigationDelegate = delegate;
}

char *helios_preview_copy_location(void *nativeView, uint8_t *state, char **failedURL) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    *state = (view.loading ? 1 : 0) | (view.canGoBack ? 2 : 0) | (view.canGoForward ? 4 : 0);
    HeliosPreviewNavigation *delegate = objc_getAssociatedObject(view, &navigationKey);
    const char *failed = delegate.failedURL.UTF8String;
    *failedURL = failed ? strdup(failed) : NULL;
    const char *url = view.URL.absoluteString.UTF8String;
    return url ? strdup(url) : NULL;
}

API_AVAILABLE(macos(10.15))
static void snapshotWithoutWaiting(WKSnapshotConfiguration *config) {
    config.afterScreenUpdates = NO;
}

void helios_preview_snapshot(void *nativeView, void *context, void (*complete)(void *, const char *)) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    WKSnapshotConfiguration *config = [WKSnapshotConfiguration new];
    config.snapshotWidth = @(MIN(view.bounds.size.width, 1200));
    if ([config respondsToSelector:@selector(setAfterScreenUpdates:)]) snapshotWithoutWaiting(config);

    // A stalled page must not keep the native view above an open menu.
    __block BOOL finished = NO;
    void (^finish)(const char *) = ^(const char *image) {
        if (finished) return;
        finished = YES;
        complete(context, image);
    };
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 120 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        finish(NULL);
    });
    [view takeSnapshotWithConfiguration:config completionHandler:^(NSImage *image, NSError *error) {
        if (finished) return;
        CGImageRef raster = [image CGImageForProposedRect:NULL context:nil hints:nil];
        if (error || !raster) {
            finish(NULL);
            return;
        }
        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithCGImage:raster];
        NSData *jpeg = [bitmap representationUsingType:NSBitmapImageFileTypeJPEG
                                             properties:@{NSImageCompressionFactor: @0.8}];
        // Retina snapshots render at the backing scale, so a full-view pane can exceed 1 MiB.
        NSString *encoded = jpeg.length && jpeg.length <= 4 * 1024 * 1024
            ? [jpeg base64EncodedStringWithOptions:0] : nil;
        finish(encoded.UTF8String);
    }];
}

// @available needs clang's runtime helper, which the Rust link step omits, so check the version directly.
bool helios_browser_profiles_supported(void) {
    return [NSProcessInfo.processInfo isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){14, 0, 0}];
}

// Erases every kind of website data in a profile's persistent store. The completion runs once.
void helios_browser_clear_store(const uint8_t *identifier, void *context, void (*complete)(void *, const char *)) {
    NSUUID *uuid = [[NSUUID alloc] initWithUUIDBytes:identifier];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (helios_browser_profiles_supported()) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wunguarded-availability-new"
            WKWebsiteDataStore *store = [WKWebsiteDataStore dataStoreForIdentifier:uuid];
#pragma clang diagnostic pop
            [store removeDataOfTypes:[WKWebsiteDataStore allWebsiteDataTypes]
                       modifiedSince:[NSDate distantPast]
                   completionHandler:^{ complete(context, NULL); }];
        } else {
            complete(context, "Browser profiles need macOS 14 or later.");
        }
    });
}

// Fetches a search engine's suggestion list without cookies or cache. The completion runs once,
// with the body or NULL on failure.
void helios_browser_fetch_suggestions(const char *url, void *context, void (*complete)(void *, const char *, size_t)) {
    NSURL *address = [NSURL URLWithString:[NSString stringWithUTF8String:url]];
    if (!address) { complete(context, NULL, 0); return; }
    static NSURLSession *session;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        NSURLSessionConfiguration *configuration = [NSURLSessionConfiguration ephemeralSessionConfiguration];
        configuration.HTTPCookieStorage = nil;
        configuration.HTTPShouldSetCookies = NO;
        configuration.URLCache = nil;
        configuration.timeoutIntervalForRequest = 3;
        // The request timeout restarts with each chunk; this bounds the whole exchange.
        configuration.timeoutIntervalForResource = 3;
        session = [NSURLSession sessionWithConfiguration:configuration];
    });
    NSURLSessionDataTask *task = [session dataTaskWithURL:address completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        NSInteger status = [response isKindOfClass:[NSHTTPURLResponse class]] ? ((NSHTTPURLResponse *)response).statusCode : 0;
        if (error || status != 200 || data.length == 0 || data.length > 65536) complete(context, NULL, 0);
        else complete(context, data.bytes, data.length);
    }];
    [task resume];
}

// The installed Safari's version, so browser tabs identify as the Safari that shares their WebKit.
// Returns a malloc'd string the caller frees, or NULL.
char *helios_browser_safari_version(void) {
    NSBundle *safari = [NSBundle bundleWithPath:@"/Applications/Safari.app"];
    NSString *version = [safari objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
    return version.length ? strdup(version.UTF8String) : NULL;
}

// Keep the override on the live page, including when it moves between windows.
static char appearanceKey;

API_AVAILABLE(macos(10.14))
static NSAppearance *darkAppearance(void) {
    return [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
}

void helios_preview_appearance(void *nativeView, bool follow, bool dark) {
    NSView *view = (__bridge NSView *)nativeView;
    objc_setAssociatedObject(view, &appearanceKey, follow ? nil : @YES, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    bool supportsDark = [NSProcessInfo.processInfo isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){10, 14, 0}];
    view.appearance = dark && supportsDark ? darkAppearance() : [NSAppearance appearanceNamed:NSAppearanceNameAqua];
}

void helios_preview_set_dark(void *view, bool dark) {
    if (!objc_getAssociatedObject((__bridge NSView *)view, &appearanceKey)) {
        helios_preview_appearance(view, true, dark);
    }
}
