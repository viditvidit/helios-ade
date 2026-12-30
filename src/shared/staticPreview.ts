/** Code fence languages that render as static sandboxed mockups once closed. */
export const staticPreviewFences = ["html-preview", "svg-preview"]

/** Script-free, network-free CSP shared by static HTML/SVG previews. */
export const staticPreviewCsp = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'"
