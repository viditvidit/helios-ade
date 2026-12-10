#import <WebKit/WebKit.h>

static WKWebView *webViewAtEvent(NSEvent *event) {
    NSView *content = event.window.contentView;
    NSPoint point = [content.superview convertPoint:event.locationInWindow fromView:nil];
    for (NSView *hit = [content hitTest:point]; hit; hit = hit.superview) {
        if ([hit isKindOfClass:WKWebView.class]) return (WKWebView *)hit;
    }
    return nil;
}

static void reportSwipe(WKWebView *view, NSString *phase, NSPoint origin, CGFloat deltaX) {
    NSString *script = [NSString stringWithFormat:
        @"window.dispatchEvent(new CustomEvent('helios-trackpad-swipe',"
         "{detail:{phase:'%@',x:%g,y:%g,deltaX:%g}}))",
        phase, origin.x, origin.y, deltaX];
    [view evaluateJavaScript:script completionHandler:nil];
}

void helios_observe_navigation_swipes(void *nativeView) {
    static NSHashTable<WKWebView *> *workspaceViews;
    static id monitor;
    if (!workspaceViews) workspaceViews = [NSHashTable weakObjectsHashTable];
    [workspaceViews addObject:(__bridge WKWebView *)nativeView];
    if (monitor) return;

    __block __weak WKWebView *owner;
    __block NSPoint origin;
    __block BOOL horizontal = NO;
    monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskScrollWheel handler:^NSEvent *(NSEvent *event) {
        if (event.momentumPhase != NSEventPhaseNone) return event;
        const NSEventModifierFlags modifiers = NSEventModifierFlagControl | NSEventModifierFlagCommand | NSEventModifierFlagOption;
        switch (event.phase) {
            case NSEventPhaseBegan: {
                if (horizontal) reportSwipe(owner, @"cancelled", origin, 0);
                owner = nil;
                horizontal = NO;
                if (event.modifierFlags & modifiers) return event;
                WKWebView *view = webViewAtEvent(event);
                if (!view || ![workspaceViews containsObject:view]) return event;
                owner = view;
                NSPoint point = [view convertPoint:event.locationInWindow fromView:nil];
                NSRect bounds = view.bounds;
                origin = NSMakePoint(point.x - NSMinX(bounds),
                    view.isFlipped ? point.y - NSMinY(bounds) : NSMaxY(bounds) - point.y);
                break;
            }
            case NSEventPhaseChanged:
                break;
            case NSEventPhaseEnded:
            case NSEventPhaseCancelled:
                if (horizontal) {
                    BOOL released = event.phase == NSEventPhaseEnded && !(event.modifierFlags & modifiers);
                    reportSwipe(owner, released ? @"ended" : @"cancelled", origin, 0);
                }
                owner = nil;
                horizontal = NO;
                return event;
            default:
                return event;
        }

        if (!owner) return event;
        if (event.modifierFlags & modifiers) {
            if (horizontal) reportSwipe(owner, @"cancelled", origin, 0);
            owner = nil;
            horizontal = NO;
            return event;
        }

        // Normalize to the physical swipe direction regardless of the scrolling preference.
        CGFloat deltaX = event.isDirectionInvertedFromDevice ? -event.scrollingDeltaX : event.scrollingDeltaX;
        if (!horizontal) {
            CGFloat x = fabs(deltaX);
            CGFloat y = fabs(event.scrollingDeltaY);
            if (y >= 1 && y >= x) owner = nil;
            if (x < 1 || x <= y * 1.5) return event;
            horizontal = YES;
            reportSwipe(owner, @"began", origin, deltaX);
        } else if (deltaX != 0) {
            reportSwipe(owner, @"changed", origin, deltaX);
        }
        return event;
    }];
}
