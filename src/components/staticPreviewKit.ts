/**
 * Theme tokens for every static frame, and the Helios component styles for `html-preview` mockups.
 * Kit rules match only `.h-*` classes and `data-icon`, so mockups that bring their own CSS look the same.
 */

export const staticPreviewTokenNames = [
  "--background", "--foreground", "--card", "--card-foreground",
  "--settings-surface", "--popover", "--popover-foreground",
  "--sidebar", "--sidebar-foreground", "--sidebar-border",
  "--secondary", "--secondary-foreground",
  "--muted", "--muted-foreground",
  "--accent", "--accent-foreground",
  "--primary", "--primary-foreground",
  "--border", "--input", "--ring",
  "--radius", "--radius-pill",
  "--terminal-surface", "--font-mono",
  "--success", "--success-background",
  "--destructive", "--destructive-background",
  "--running", "--running-background",
  "--attention", "--attention-background",
  "--waiting", "--waiting-background",
  "--stopped",
  "--diff-additions", "--diff-deletions",
  "--file-mention", "--folder-mention", "--device-mention",
  "--skill-mention", "--scratchpad-mention",
  "--chart-indigo", "--chart-pink", "--chart-cyan",
  "--chart-violet", "--chart-teal",
] as const

export const mockupKitCss = `
.h-muted{color:var(--muted-foreground)}
.h-link{color:var(--file-mention);text-decoration:none;text-underline-offset:2px}
.h-link:hover{text-decoration:underline}
.h-kbd{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 4px;border-radius:4px;background:var(--muted);color:var(--muted-foreground);font-size:11px;font-weight:500;line-height:1}
.h-diff-add{color:var(--diff-additions);font-variant-numeric:tabular-nums}
.h-diff-del{color:var(--diff-deletions);font-variant-numeric:tabular-nums}
[data-icon]{display:inline-block;width:16px;height:16px;flex-shrink:0;vertical-align:-0.15em}
.h-icon-xs{width:12px;height:12px}
.h-icon-sm{width:14px;height:14px}
.h-icon-lg{width:20px;height:20px}
.h-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border-radius:var(--radius-pill,999px);border:1px solid transparent;background:var(--primary);color:var(--primary-foreground);font:inherit;font-size:13px;line-height:18px;font-weight:500;white-space:nowrap;cursor:pointer;user-select:none;transition:background-color .15s,color .15s,border-color .15s}
.h-btn:hover{background:color-mix(in oklab,var(--primary) 85%,transparent)}
.h-btn:focus-visible,.h-icon-btn:focus-visible,.h-tab:focus-visible,.h-menu-item:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.h-btn-outline{border-color:var(--border);background:var(--card);color:var(--foreground)}
.h-btn-outline:hover,.h-btn-outline:is(.is-active,[aria-expanded="true"]){background:var(--muted)}
.h-btn-secondary{background:var(--secondary);color:var(--secondary-foreground)}
.h-btn-secondary:hover,.h-btn-secondary:is(.is-active,[aria-expanded="true"]){background:var(--accent)}
.h-btn-ghost{background:transparent;color:var(--foreground)}
.h-btn-ghost:hover,.h-btn-ghost:is(.is-active,[aria-expanded="true"]){background:var(--muted)}
.h-btn-destructive{border-color:var(--border);background:var(--secondary);color:var(--foreground)}
.h-btn-destructive:hover{background:var(--accent)}
.h-btn-sm{height:28px;padding:0 10px;gap:4px}
.h-btn-sm [data-icon]{width:14px;height:14px}
.h-btn-xs{height:24px;padding:0 8px;gap:4px;font-size:12px}
.h-btn-xs [data-icon]{width:12px;height:12px}
.h-btn:is(:disabled,.is-disabled){pointer-events:none;border-color:transparent;background:var(--muted);color:var(--muted-foreground)}
.h-btn:is([aria-invalid="true"],.is-invalid){border-color:var(--destructive)}
.h-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border-radius:var(--radius-pill,999px);border:1px solid transparent;background:transparent;color:var(--muted-foreground);flex-shrink:0;cursor:pointer;transition:background-color .15s,color .15s}
.h-icon-btn:hover{background:var(--muted);color:var(--foreground)}
.h-icon-btn:is(.is-active,[aria-pressed="true"],[aria-expanded="true"]){background:var(--accent);color:var(--foreground)}
.h-icon-btn-xs{width:24px;height:24px}
.h-icon-btn-xs [data-icon]{width:12px;height:12px}
.h-icon-btn-md{width:32px;height:32px}
.h-icon-btn-outline{border-color:var(--border);background:var(--card);color:var(--foreground)}
.h-icon-btn:is(:disabled,.is-disabled){pointer-events:none;opacity:.5}
.h-badge{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:24px;width:fit-content;padding:4px 8px;border-radius:var(--radius-pill,999px);background:var(--secondary);color:var(--muted-foreground);font-size:11px;line-height:16px;font-weight:500;white-space:nowrap}
.h-badge [data-icon]{width:12px;height:12px}
.h-badge-running{background:var(--running-background);color:var(--running)}
.h-badge-waiting{background:var(--waiting-background);color:var(--waiting)}
.h-badge-success{background:var(--success-background);color:var(--success)}
.h-badge-warning{background:var(--attention-background);color:var(--attention)}
.h-badge-error{background:var(--destructive-background);color:var(--destructive)}
.h-badge-outline{border:1px solid var(--border);background:transparent;color:var(--foreground)}
.h-badge-primary{background:var(--primary);color:var(--primary-foreground)}
.h-card{border-radius:var(--radius,10px);border:1px solid var(--border);background:var(--settings-surface);color:var(--card-foreground);padding:12px 16px;overflow:hidden}
.h-card:has(>.h-row),.h-card:has(>.h-card-header){padding:0}
.h-card-subtle{border-radius:calc(var(--radius,10px)*1.4);border-color:color-mix(in oklab,var(--border) 30%,transparent);background:var(--card)}
.h-card-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px;border-bottom:1px solid color-mix(in oklab,var(--border) 60%,transparent);font-weight:500}
.h-card-body{padding:12px 16px}
.h-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:56px;padding:12px 16px;color:var(--foreground)}
.h-row+.h-row{border-top:1px solid var(--border)}
.h-row-compact{min-height:34px;padding:6px 10px;gap:8px;border-radius:calc(var(--radius,10px)*0.8)}
.h-row-compact+.h-row-compact{border-top:0}
button.h-row,a.h-row,.h-row-interactive{width:100%;border:0;background:transparent;font:inherit;text-align:start;text-decoration:none;cursor:pointer;transition:background-color .15s}
:is(button.h-row,a.h-row,.h-row-interactive):hover{background:var(--muted)}
.h-row:is(.is-active,[aria-selected="true"]){background:var(--accent)}
.h-row-main{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.h-row-title{font-size:13px;line-height:18px;font-weight:500;color:var(--foreground)}
.h-row-desc{font-size:12px;line-height:17px;color:var(--muted-foreground)}
.h-tabs{display:inline-flex;align-items:center;gap:4px;color:var(--muted-foreground)}
.h-tab{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 10px;border:0;border-radius:var(--radius-pill,999px);background:transparent;color:var(--muted-foreground);font:inherit;font-size:13px;line-height:18px;font-weight:500;white-space:nowrap;cursor:pointer;transition:background-color .15s,color .15s}
.h-tab:hover{background:var(--muted);color:var(--foreground)}
.h-tab:is(.is-active,[aria-selected="true"],[aria-pressed="true"]){background:var(--accent);color:var(--accent-foreground)}
.h-tab:is(:disabled,.is-disabled){pointer-events:none;opacity:.5}
.h-tabs-line{border-bottom:1px solid var(--border)}
.h-tabs-line .h-tab{border-radius:0}
.h-tabs-line .h-tab:is(.is-active,[aria-selected="true"],[aria-pressed="true"]){background:transparent;color:var(--foreground);box-shadow:inset 0 -2px var(--ring)}
.h-input{display:block;width:100%;min-width:0;height:36px;padding:4px 12px;border-radius:calc(var(--radius,10px)*0.8);border:1px solid var(--input);background:var(--card);color:var(--foreground);font:inherit;font-size:13px;outline:none;transition:border-color .15s,box-shadow .15s}
textarea.h-input{height:auto;min-height:64px;padding:8px 10px;resize:vertical}
.h-input::placeholder{color:var(--muted-foreground)}
.h-input:focus,.h-input.is-focus{border-color:var(--ring)}
.h-input:is([aria-invalid="true"],.is-invalid){border-color:var(--destructive);box-shadow:0 0 0 1px var(--destructive)}
.h-input:is(:disabled,.is-disabled){cursor:not-allowed;background:var(--muted);color:var(--muted-foreground)}
.h-input-sm{height:30px;padding:2px 10px}
.h-switch{position:relative;display:inline-flex;align-items:center;width:32px;height:18px;padding:1px;border:0;border-radius:999px;background:var(--input);flex-shrink:0;cursor:pointer}
.h-switch::after{content:"";width:16px;height:16px;border-radius:999px;background:var(--background);transition:transform .15s}
html.dark .h-switch::after{background:var(--foreground)}
.h-switch:is(.is-checked,[aria-checked="true"]){background:var(--primary)}
.h-switch:is(.is-checked,[aria-checked="true"])::after{transform:translateX(14px)}
html.dark .h-switch:is(.is-checked,[aria-checked="true"])::after{background:var(--primary-foreground)}
.h-menu,.h-popover{display:flex;flex-direction:column;min-width:180px;border-radius:calc(var(--radius,10px)*1.4);border:1px solid var(--border);background:var(--popover);color:var(--popover-foreground);box-shadow:0 12px 28px rgb(0 0 0/.14),0 2px 6px rgb(0 0 0/.06)}
html.dark .h-menu,html.dark .h-popover{box-shadow:0 14px 34px rgb(0 0 0/.45),0 2px 8px rgb(0 0 0/.3)}
.h-menu{padding:5px}
.h-popover{padding:12px}
.h-popover:has(>.h-menu-item){padding:5px}
.h-menu-item{display:flex;align-items:center;gap:8px;min-height:28px;width:100%;padding:5px 10px;border:0;border-radius:var(--radius,10px);background:transparent;color:var(--popover-foreground);font:inherit;font-size:13px;text-align:start;cursor:pointer}
.h-menu-item:hover,.h-menu-item:is(.is-active,[aria-selected="true"]){background:var(--accent);color:var(--accent-foreground)}
.h-menu-item.is-destructive{color:var(--destructive)}
.h-menu-item:is(:disabled,.is-disabled){pointer-events:none;opacity:.55}
.h-menu-sep{height:1px;margin:4px;border:0;background:var(--border)}
.h-menu-label{padding:4px 10px 2px;font-size:11px;font-weight:500;color:var(--muted-foreground)}
.h-bubble{width:fit-content;max-width:90%;padding:8px 12px;border-radius:calc(var(--radius,10px)*1.4);border:1px solid transparent;background:var(--secondary);color:var(--secondary-foreground);font-size:13.5px;line-height:1.55;overflow-wrap:anywhere}
.h-bubble-user{margin-inline-start:auto}
.h-bubble-assistant{max-width:100%;padding:0;background:transparent;color:var(--foreground)}
.h-bubble-outline{border-color:var(--border);background:var(--background);color:var(--foreground)}
.h-bubble-primary{background:var(--primary);color:var(--primary-foreground)}
.h-bubble-error{background:var(--destructive-background);color:var(--destructive)}
`
