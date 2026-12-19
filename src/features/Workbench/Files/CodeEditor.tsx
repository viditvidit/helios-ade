import { basicSetup } from "codemirror"
import { acceptCompletion, completeAnyWord } from "@codemirror/autocomplete"
import { indentWithTab } from "@codemirror/commands"
import { forceParsing, HighlightStyle, LanguageDescription, syntaxHighlighting, syntaxTreeAvailable, type LanguageSupport } from "@codemirror/language"
import { languages } from "@codemirror/language-data"
import { openSearchPanel, search } from "@codemirror/search"
import { Compartment, EditorState, Prec } from "@codemirror/state"
import { EditorView, keymap } from "@codemirror/view"
import { tags } from "@lezer/highlight"
import { memo, useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react"

const syntax = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: "var(--syntax-keyword)" },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "var(--syntax-string)" },
  { tag: [tags.literal, tags.atom, tags.bool, tags.number, tags.null], color: "var(--syntax-literal)" },
  { tag: [tags.typeName, tags.tagName, tags.attributeName, tags.function(tags.variableName), tags.definition(tags.variableName)], color: "var(--syntax-name)" },
  { tag: tags.comment, color: "var(--muted-foreground)" },
  { tag: tags.invalid, color: "var(--destructive)" },
])

const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--foreground)", backgroundColor: "var(--background)" },
  "&.cm-focused": { outline: "none" },
  ".cm-content": { caretColor: "var(--foreground)", padding: "8px 0" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", fontSize: "12px", lineHeight: "1.65" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    borderRight: "none",
    paddingLeft: "4px",
  },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 8px 0 6px", minWidth: "2.5ch" },
  ".cm-foldGutter .cm-gutterElement": {
    padding: "0 4px 0 0",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--muted-foreground)",
  },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--muted) 65%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--foreground)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)", borderLeftWidth: "1.5px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--selection)",
  },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--accent) 85%, transparent)", borderRadius: "2px" },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "color-mix(in srgb, var(--accent) 95%, transparent)",
    outline: "1px solid color-mix(in srgb, var(--border) 80%, transparent)",
    borderRadius: "2px",
  },
  "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "var(--destructive-background)", color: "var(--destructive)" },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in srgb, var(--attention-background) 90%, transparent)",
    outline: "1px solid color-mix(in srgb, var(--attention) 35%, transparent)",
    borderRadius: "2px",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "var(--selection)",
    outline: "1px solid var(--ring)",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--muted)",
    border: "1px solid color-mix(in srgb, var(--border) 60%, transparent)",
    color: "var(--muted-foreground)",
    borderRadius: "4px",
    margin: "0 3px",
    padding: "0 5px",
    fontSize: "11px",
    lineHeight: "1.4",
  },
  ".cm-foldPlaceholder:hover": {
    backgroundColor: "var(--accent)",
    color: "var(--foreground)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "12px",
    boxShadow: "0 6px 24px rgb(0 0 0 / .14)",
    overflow: "hidden",
  },
  ".cm-tooltip.cm-tooltip-autocomplete": {
    "& > ul": {
      fontFamily: "var(--font-mono)",
      fontSize: "12px",
      padding: "4px",
      minWidth: "220px",
      maxHeight: "220px",
      overscrollBehavior: "contain",
      "& > li": {
        display: "flex",
        alignItems: "center",
        gap: "8px",
        padding: "4px 8px",
        borderRadius: "8px",
        lineHeight: "1.4",
        color: "var(--popover-foreground)",
      },
      "& > li:hover": { backgroundColor: "var(--muted)" },
      "& > li[aria-selected]": { backgroundColor: "var(--accent)", color: "var(--accent-foreground)" },
      "& > completion-section": {
        borderBottom: "1px solid var(--border)",
        color: "var(--muted-foreground)",
        fontFamily: "var(--font-sans)",
        fontSize: "11px",
        padding: "4px 8px",
        opacity: "1",
      },
    },
  },
  ".cm-tooltip-autocomplete-disabled ul li[aria-selected]": {
    backgroundColor: "var(--muted)",
    color: "var(--muted-foreground)",
  },
  ".cm-completionLabel": { flex: "1 1 auto", minWidth: "0", overflow: "hidden", textOverflow: "ellipsis" },
  ".cm-completionMatchedText": { textDecoration: "none", fontWeight: "600", color: "var(--foreground)" },
  ".cm-completionDetail": {
    flexShrink: "0",
    marginLeft: "auto",
    paddingLeft: "8px",
    fontStyle: "normal",
    fontFamily: "var(--font-sans)",
    fontSize: "11px",
    color: "var(--muted-foreground)",
  },
  ".cm-tooltip.cm-completionInfo": {
    padding: "8px 10px",
    fontFamily: "var(--font-sans)",
    fontSize: "12px",
    lineHeight: "1.5",
    color: "var(--popover-foreground)",
  },
  ".cm-completionInfo.cm-completionInfo-left": { marginRight: "4px" },
  ".cm-completionInfo.cm-completionInfo-right": { marginLeft: "4px" },
  ".cm-completionIcon": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "18px",
    height: "18px",
    borderRadius: "5px",
    backgroundColor: "var(--muted)",
    color: "var(--muted-foreground)",
    fontFamily: "var(--font-mono)",
    fontSize: "10px",
    fontWeight: "600",
    paddingRight: "0",
    opacity: "1",
    flexShrink: "0",
    boxSizing: "border-box",
    "&:after": { content: "'·'" },
  },
  ".cm-completionIcon-keyword": { color: "var(--syntax-keyword)", "&:after": { content: "'k'" } },
  ".cm-completionIcon-function, .cm-completionIcon-method": { color: "var(--syntax-name)", "&:after": { content: "'ƒ'" } },
  ".cm-completionIcon-class, .cm-completionIcon-interface, .cm-completionIcon-type, .cm-completionIcon-enum": {
    color: "var(--syntax-name)",
    "&:after": { content: "'T'" },
  },
  ".cm-completionIcon-constant": { color: "var(--syntax-literal)", "&:after": { content: "'c'" } },
  ".cm-completionIcon-variable": { color: "var(--foreground)", "&:after": { content: "'v'" } },
  ".cm-completionIcon-property": { color: "var(--foreground)", "&:after": { content: "'p'" } },
  ".cm-completionIcon-namespace": { color: "var(--syntax-name)", "&:after": { content: "'n'" } },
  ".cm-completionIcon-text": { "&:after": { content: "'a'", fontSize: "10px", verticalAlign: "baseline" } },
  ".cm-panels": {
    backgroundColor: "var(--card)",
    color: "var(--foreground)",
    borderColor: "color-mix(in srgb, var(--border) 60%, transparent)",
    fontFamily: "var(--font-sans)",
    fontSize: "12px",
  },
  ".cm-panel.cm-search": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "4px",
    padding: "6px 28px 6px 8px",
    "& input, & button, & label": { margin: "0" },
    "& label": {
      display: "inline-flex",
      alignItems: "center",
      gap: "4px",
      padding: "0 4px",
      fontSize: "11px",
      color: "var(--muted-foreground)",
      cursor: "pointer",
    },
    "& input[type=checkbox]": { accentColor: "var(--primary)", marginRight: "0" },
    "& [name=close]": {
      top: "6px",
      right: "6px",
      width: "22px",
      height: "22px",
      borderRadius: "var(--radius-pill)",
      color: "var(--muted-foreground)",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      cursor: "pointer",
      "&:hover": { backgroundColor: "var(--muted)", color: "var(--foreground)" },
    },
  },
  ".cm-textfield": {
    height: "26px",
    padding: "0 8px",
    fontSize: "12px",
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
    outline: "none",
    "&:focus": { borderColor: "var(--ring)" },
  },
  ".cm-button": {
    height: "26px",
    padding: "0 10px",
    fontSize: "12px",
    fontWeight: "500",
    background: "var(--secondary)",
    color: "var(--secondary-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-pill)",
    cursor: "pointer",
    "&:hover, &:active": { background: "var(--accent)" },
  },
})

const loadedLanguages = new Map<LanguageDescription, LanguageSupport>()
const loadingLanguages = new Map<LanguageDescription, Promise<LanguageSupport>>()

function matchLanguage(path: string) {
  const filename = path.split("/").at(-1) ?? path
  return LanguageDescription.matchFilename(languages, filename)
    ?? LanguageDescription.matchFilename(languages, filename.toLowerCase())
}

function loadLanguage(grammar: LanguageDescription) {
  let pending = loadingLanguages.get(grammar)
  if (!pending) {
    pending = grammar.load().then(support => {
      loadedLanguages.set(grammar, support)
      return support
    }, error => {
      loadingLanguages.delete(grammar)
      throw error
    })
    loadingLanguages.set(grammar, pending)
  }
  return pending
}

export function findInCodeEditor(view: EditorView | null) {
  if (view) openSearchPanel(view)
}

export const CodeEditor = memo(function CodeEditor({ path, text, wrap = false, autoFocus = false, viewRef, onChange, onSave }: {
  path: string; text: string; wrap?: boolean; autoFocus?: boolean; viewRef: RefObject<EditorView | null>; onChange: (text: string) => void; onSave: () => void
}) {
  const parent = useRef<HTMLDivElement>(null)
  const initialText = useRef(text)
  initialText.current = text
  // The editor's current document text, so syncing the prop never has to serialize the document.
  const documentText = useRef(text)
  const initialWrap = useRef(wrap)
  initialWrap.current = wrap
  const initialAutoFocus = useRef(autoFocus)
  initialAutoFocus.current = autoFocus
  const wrapping = useRef(new Compartment())
  const changed = useEffectEvent(onChange)
  const save = useEffectEvent(onSave)

  useLayoutEffect(() => {
    if (!parent.current) return
    const language = new Compartment()
    const grammar = matchLanguage(path)
    const cached = grammar && loadedLanguages.get(grammar)
    let hasLanguage = Boolean(cached)
    let disposed = false
    let parseFrame = 0
    let remainingSlices = 0

    // CodeMirror parses only 3,000 chars synchronously and waits 100-500ms in ParseWorker (500ms in WebKit).
    // Warm the viewport immediately and finish the rest of the file across animation frames so scrolling is pre-highlighted.
    const scheduleParse = (view: EditorView) => {
      if (!hasLanguage || disposed || parseFrame || remainingSlices <= 0 || syntaxTreeAvailable(view.state)) return
      parseFrame = requestAnimationFrame(() => {
        parseFrame = 0
        if (disposed) return
        remainingSlices--
        const target = syntaxTreeAvailable(view.state, view.viewport.to)
          ? view.state.doc.length
          : Math.min(view.state.doc.length, view.viewport.to + 8000)
        forceParsing(view, target, 16)
        if (!syntaxTreeAvailable(view.state)) scheduleParse(view)
      })
    }

    const warmParse = (view: EditorView) => {
      if (!hasLanguage || disposed) return
      forceParsing(view, Math.min(view.state.doc.length, Math.max(view.viewport.to, 3000) + 12000), 25)
      if (!syntaxTreeAvailable(view.state)) {
        remainingSlices = 60
        scheduleParse(view)
      }
    }

    const view = new EditorView({
      parent: parent.current,
      doc: initialText.current,
      extensions: [
        basicSetup, theme, syntaxHighlighting(syntax), search({ top: true }),
        language.of(cached ?? []),
        wrapping.current.of(initialWrap.current ? EditorView.lineWrapping : []),
        EditorView.contentAttributes.of({ "aria-label": `Edit ${path}`, spellcheck: "false" }),
        EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
        Prec.high(keymap.of([
          { key: "Mod-s", run: () => { save(); return true } },
          { key: "Tab", run: acceptCompletion },
          indentWithTab,
        ])),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            documentText.current = update.state.doc.toString()
            changed(documentText.current)
          }
          if (hasLanguage && (update.viewportChanged || update.docChanged) && !syntaxTreeAvailable(update.state, update.view.viewport.to)) {
            remainingSlices = Math.max(remainingSlices, 20)
            scheduleParse(update.view)
          }
        }),
      ],
    })
    viewRef.current = view
    documentText.current = initialText.current
    if (initialAutoFocus.current) view.focus()
    if (cached) {
      warmParse(view)
    } else if (grammar) {
      void loadLanguage(grammar).then(support => {
        if (disposed) return
        hasLanguage = true
        view.dispatch({ effects: language.reconfigure(support) })
        warmParse(view)
      }).catch(() => {})
    }
    return () => {
      disposed = true
      if (parseFrame) cancelAnimationFrame(parseFrame)
      viewRef.current = null
      view.destroy()
    }
  }, [path, viewRef])

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: wrapping.current.reconfigure(wrap ? EditorView.lineWrapping : []) })
  }, [wrap, viewRef])

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (documentText.current !== text) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
  }, [text, viewRef])

  return <div ref={parent} className="min-h-0 min-w-0 flex-1 overflow-hidden rounded-md bg-background [contain:layout_style_paint]" />
})
