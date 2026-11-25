#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#import <objc/message.h>

typedef struct { double left, top, width, height; } Bounds;
typedef void (*NotifyPreview)(void *, const char *);
typedef void (*ReleasePreview)(void *);

@interface HeliosHtmlOutput : NSObject <WKNavigationDelegate, WKUIDelegate>
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, weak) NSView *parent;
@property(nonatomic, strong) NSView *clip;
@property(nonatomic, strong) WKWebView *view;
@property(nonatomic) void *context;
@property(nonatomic) NotifyPreview notify;
@property(nonatomic) ReleasePreview releaseContext;
@property(nonatomic) BOOL loadedMain;
@property(nonatomic) BOOL loadedFrame;
@property(nonatomic) BOOL ready;
@end

static HeliosHtmlOutput *active;

@implementation HeliosHtmlOutput
- (void)dealloc {
    if (self.context) self.releaseContext(self.context);
}

- (void)fail:(const char *)message {
    if (active != self) return;
    [self.clip removeFromSuperview];
    self.notify(self.context, message);
    active = nil;
}

- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSString *url = action.request.URL.absoluteString;
    WKFrameInfo *target = action.targetFrame;
    if (target.isMainFrame && !self.loadedMain && [url isEqualToString:@"about:blank"]) {
        self.loadedMain = YES;
        decide(WKNavigationActionPolicyAllow);
    } else if (target && !target.isMainFrame && !self.loadedFrame && [url isEqualToString:@"about:srcdoc"]) {
        self.loadedFrame = YES;
        decide(WKNavigationActionPolicyAllow);
    } else {
        decide(WKNavigationActionPolicyCancel);
    }
}

- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    if (active != self || self.ready) return;
    self.ready = YES;
    self.notify(self.context, NULL);
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    [self fail:"The interactive HTML viewer stopped."];
}

- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (!self.ready) [self fail:"The interactive HTML page could not load."];
}

- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (!self.ready && error.code != NSURLErrorCancelled) [self fail:"The interactive HTML page could not load."];
}

- (void)webView:(WKWebView *)view runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
 initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))finish {
    finish(nil);
}

- (void)webView:(WKWebView *)view requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin
 initiatedByFrame:(WKFrameInfo *)frame type:(WKMediaCaptureType)type
 decisionHandler:(void (^)(WKPermissionDecision))decide API_AVAILABLE(macos(12.0)) {
    decide(WKPermissionDecisionDeny);
}
@end

@interface HeliosHtmlWebView : WKWebView
@end
@implementation HeliosHtmlWebView
- (NSDragOperation)draggingEntered:(id<NSDraggingInfo>)sender { return NSDragOperationNone; }
- (NSDragOperation)draggingUpdated:(id<NSDraggingInfo>)sender { return NSDragOperationNone; }
- (BOOL)performDragOperation:(id<NSDraggingInfo>)sender { return NO; }
@end

static BOOL disableWebKitFlag(id object, NSString *setterName, NSString *getterName) {
    SEL setter = NSSelectorFromString(setterName), getter = NSSelectorFromString(getterName);
    if (![object respondsToSelector:setter] || ![object respondsToSelector:getter]) return NO;
    ((void (*)(id, SEL, BOOL))objc_msgSend)(object, setter, NO);
    return !((BOOL (*)(id, SEL))objc_msgSend)(object, getter);
}

static BOOL isolate(WKWebViewConfiguration *config) {
    // This WebKit setting also covers preconnect, which can precede a resource load.
    SEL restrictHosts = NSSelectorFromString(@"_setAllowedNetworkHosts:");
    SEL networkHosts = NSSelectorFromString(@"_allowedNetworkHosts");
    if (![config respondsToSelector:restrictHosts] || ![config respondsToSelector:networkHosts]) return NO;
    ((void (*)(id, SEL, NSSet *))objc_msgSend)(config, restrictHosts, [NSSet set]);
    NSSet *hosts = ((NSSet * (*)(id, SEL))objc_msgSend)(config, networkHosts);
    if (!hosts || hosts.count != 0) return NO;
    if (!disableWebKitFlag(config.preferences, @"_setPeerConnectionEnabled:", @"_peerConnectionEnabled")) return NO;
    if ([config.preferences respondsToSelector:NSSelectorFromString(@"_dnsPrefetchingEnabled")]) {
        if (!disableWebKitFlag(config.preferences, @"_setDNSPrefetchingEnabled:", @"_dnsPrefetchingEnabled")) return NO;
    } else {
        // WebKit removed DNS prefetching in macOS 26.
        if (@available(macOS 26.0, *)) {} else { return NO; }
    }
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    config.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    return YES;
}

static NSString *documentFor(NSString *html) {
    NSString *policy = @"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
                       "img-src data:; connect-src 'none'; object-src 'none'; worker-src 'none'; "
                       "form-action 'none'; base-uri 'none';";
    NSString *document = [NSString stringWithFormat:
        @"<!doctype html><meta charset=utf-8><meta name='color-scheme' content='light dark'>"
         "<meta http-equiv='Content-Security-Policy' content=\"%@ frame-src 'none'\">%@", policy, html];
    document = [document stringByReplacingOccurrencesOfString:@"&" withString:@"&amp;"];
    document = [document stringByReplacingOccurrencesOfString:@"\"" withString:@"&quot;"];
    document = [document stringByReplacingOccurrencesOfString:@"<" withString:@"&lt;"];
    return [NSString stringWithFormat:
        @"<!doctype html><meta charset=utf-8><meta http-equiv='Content-Security-Policy' content=\"%@ frame-src about:\">"
         "<style>html,body,iframe{margin:0;width:100%%;height:100%%;border:0;display:block}body{overflow:hidden;color-scheme:light dark}</style>"
         "<iframe title='Interactive HTML' sandbox='allow-scripts' srcdoc=\"%@\"></iframe>", policy, document];
}

void helios_html_open(void *parent, const char *identifier, const uint8_t *html, size_t length, Bounds frame,
                      void *context, NotifyPreview notify, ReleasePreview release) {
    [active.clip removeFromSuperview];
    HeliosHtmlOutput *output = [HeliosHtmlOutput new];
    active = output;
    output.identifier = @(identifier);
    output.parent = (__bridge NSView *)parent;
    output.context = context;
    output.notify = notify;
    output.releaseContext = release;
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    if (!output.parent || !isolate(config)) {
        [output fail:"HTML isolation is unavailable on this macOS version."];
        return;
    }
    NSString *source = [[NSString alloc] initWithBytes:html length:length encoding:NSUTF8StringEncoding];
    if (!source) {
        [output fail:"The HTML output is not valid UTF-8."];
        return;
    }
    WKContentRuleListStore *store = WKContentRuleListStore.defaultStore;
    if (!store) {
        [output fail:"WebKit content blocking is unavailable."];
        return;
    }
    [store compileContentRuleListForIdentifier:@"helios-offline-html-v1"
                         encodedContentRuleList:@"[{\"trigger\":{\"url-filter\":\".*\"},\"action\":{\"type\":\"block\"}},"
                            "{\"trigger\":{\"url-filter\":\"^about:\"},\"action\":{\"type\":\"ignore-previous-rules\"}},"
                            "{\"trigger\":{\"url-filter\":\"^data:\",\"resource-type\":[\"image\"]},\"action\":{\"type\":\"ignore-previous-rules\"}}]"
                              completionHandler:^(WKContentRuleList *rules, NSError *error) {
        if (active != output) return;
        NSView *host = output.parent;
        if (error || !rules || !host) {
            [output fail:"WebKit could not prepare the offline HTML viewer."];
            return;
        }
        [config.userContentController addContentRuleList:rules];
        WKWebView *view = [[HeliosHtmlWebView alloc] initWithFrame:NSMakeRect(0, 0, frame.width, frame.height) configuration:config];
        view.navigationDelegate = output;
        view.UIDelegate = output;
        view.allowsLinkPreview = NO;
        output.view = view;
        output.clip = [[NSView alloc] initWithFrame:NSZeroRect];
        output.clip.wantsLayer = YES;
        output.clip.layer.masksToBounds = YES;
        output.clip.hidden = YES;
        [output.clip addSubview:view];
        [host addSubview:output.clip];
        [view loadHTMLString:documentFor(source) baseURL:nil];
    }];
    __weak HeliosHtmlOutput *pending = output;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 12 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        HeliosHtmlOutput *item = pending;
        if (item && !item.ready) [item fail:"The interactive HTML page took too long to open."];
    });
}

void helios_html_layout(const char *identifier, Bounds frame, Bounds visible) {
    if (![active.identifier isEqualToString:@(identifier)] || !active.ready) return;
    NSView *parent = active.parent;
    NSRect bounds = parent.bounds;
    CGFloat top = parent.isFlipped ? visible.top : NSHeight(bounds) - visible.top - visible.height;
    active.clip.frame = NSMakeRect(NSMinX(bounds) + visible.left, NSMinY(bounds) + top, visible.width, visible.height);
    active.view.frame = NSMakeRect(frame.left - visible.left,
        visible.top + visible.height - frame.top - frame.height, frame.width, frame.height);
    active.clip.hidden = NO;
}

void helios_html_hide(const char *identifier) {
    if ([active.identifier isEqualToString:@(identifier)]) active.clip.hidden = YES;
}

void helios_html_close(const char *identifier) {
    if (identifier && ![active.identifier isEqualToString:@(identifier)]) return;
    [active.clip removeFromSuperview];
    active = nil;
}

void helios_html_focus(const char *identifier) {
    if ([active.identifier isEqualToString:@(identifier)] && active.ready && !active.clip.hidden) {
        [active.view.window makeFirstResponder:active.view];
    }
}

bool helios_html_has_focus(void) {
    NSResponder *responder = active.view.window.firstResponder;
    return [responder isKindOfClass:NSView.class] && [(NSView *)responder isDescendantOf:active.view];
}
