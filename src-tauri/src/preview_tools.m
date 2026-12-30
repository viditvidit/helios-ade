#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

// Match the version check used by browser profiles. Rust guards the entry
// points below because the Rust linker does not supply Clang's availability helper.
bool helios_modern_page_tools(void) {
    return [NSProcessInfo.processInfo isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){11, 0, 0}];
}

// Output one pixel per logical viewport point, independent of Retina and fit scale.
static NSData *viewportPNG(NSImage *image, NSSize size) {
    NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
        pixelsWide:size.width pixelsHigh:size.height bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES
        isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
    NSGraphicsContext *graphics = bitmap ? [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap] : nil;
    if (!graphics) return nil;
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext = graphics;
    graphics.imageInterpolation = NSImageInterpolationHigh;
    [image drawInRect:NSMakeRect(0, 0, size.width, size.height) fromRect:NSZeroRect operation:NSCompositingOperationCopy fraction:1];
    [NSGraphicsContext restoreGraphicsState];
    return [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
}

API_AVAILABLE(macos(11.0))
void helios_preview_capture(void *nativeView, int destination, void *context,
                            void (*complete)(void *, const char *, const char *)) {
    WKWebView *view = (__bridge WKWebView *)nativeView;
    NSWindow *window = view.window;
    NSSize size = view.bounds.size;
    if (!window || view.hidden || size.width < 1 || size.height < 1 || size.width * size.height > 16777216) {
        complete(context, NULL, "Open a visible preview up to 16 megapixels to take a screenshot.");
        return;
    }
    WKSnapshotConfiguration *config = [WKSnapshotConfiguration new];
    config.rect = view.bounds;
    [view takeSnapshotWithConfiguration:config completionHandler:^(NSImage *image, NSError *error) {
        NSData *png = image && !error ? viewportPNG(image, size) : nil;
        if (!png.length) {
            complete(context, NULL, "Could not capture the preview.");
        } else if (destination == 0) {
            NSPasteboard *clipboard = NSPasteboard.generalPasteboard;
            [clipboard clearContents];
            BOOL copied = [clipboard setData:png forType:NSPasteboardTypePNG];
            complete(context, "copied", copied ? NULL : "Could not copy the screenshot.");
        } else if (destination == 1) {
            NSSavePanel *panel = [NSSavePanel savePanel];
            panel.allowedContentTypes = @[UTTypePNG];
            panel.nameFieldStringValue = @"Screenshot.png";
            [panel beginSheetModalForWindow:window completionHandler:^(NSModalResponse response) {
                if (response != NSModalResponseOK) {
                    complete(context, NULL, NULL);
                    return;
                }
                NSError *failure = nil;
                BOOL saved = [png writeToURL:panel.URL options:NSDataWritingAtomic error:&failure];
                complete(context, "saved", saved ? NULL : (failure.localizedDescription.UTF8String ?: "Could not save the screenshot."));
            }];
        } else if (png.length > 32 * 1024 * 1024) {
            complete(context, NULL, "Screenshot exceeds the 32 MiB attachment limit.");
        } else {
            complete(context, [png base64EncodedStringWithOptions:0].UTF8String, NULL);
        }
    }];
}

void helios_preview_reload_origin(void *nativeView) {
    [(__bridge WKWebView *)nativeView reloadFromOrigin];
}

API_AVAILABLE(macos(11.0))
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
