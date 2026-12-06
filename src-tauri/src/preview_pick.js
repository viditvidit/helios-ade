(() => {
  const key = Symbol.for("helios.pick")
  const token = "__TOKEN__"
  globalThis[key]?.cancel?.()
  const state = { token, done: false, result: null, cancel: () => finish({ cancelled: true }) }
  globalThis[key] = state

  const overlay = document.createElement("div")
  overlay.setAttribute("aria-hidden", "true")
  Object.assign(overlay.style, {
    position: "fixed", pointerEvents: "none", zIndex: "2147483647",
    outline: "2px solid #56a0ff", background: "#56a0ff22", display: "none",
  })
  document.documentElement.append(overlay)
  let target
  const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max)
  const quote = value => String(value).replace(/["\\]/g, "\\$&")

  function selectorFor(element) {
    const root = element.getRootNode()
    const shadow = root instanceof ShadowRoot
    const scope = shadow ? root : document
    const unique = selector => { try { return scope.querySelectorAll(selector).length === 1 } catch { return false } }
    const prefix = shadow && root.host ? selectorFor(root.host) + " >>> " : ""
    for (const name of ["data-testid", "data-test", "data-test-id", "data-cy", "data-qa", "aria-label"]) {
      const value = element.getAttribute(name)
      const selector = value && `${element.localName}[${name}="${quote(value.slice(0, 120))}"]`
      if (selector && unique(selector)) return prefix + selector
    }
    const parts = []
    for (let node = element; node?.nodeType === 1; node = node.parentElement) {
      if (node.id && unique("#" + CSS.escape(node.id))) { parts.unshift("#" + CSS.escape(node.id)); break }
      let part = node.localName
      const same = node.parentElement ? [...node.parentElement.children].filter(child => child.localName === node.localName) : []
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`
      parts.unshift(part)
      if (unique(parts.join(" > "))) break
    }
    return prefix + parts.join(" > ")
  }

  const roles = { button: "button", select: "combobox", textarea: "textbox", img: "img", nav: "navigation", main: "main", header: "banner",
    footer: "contentinfo", form: "form", ul: "list", ol: "list", li: "listitem", table: "table", dialog: "dialog", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading" }
  function roleOf(element) {
    const explicit = element.getAttribute("role")
    if (explicit) return text(explicit, 40)
    if (element.localName === "a") return element.hasAttribute("href") ? "link" : ""
    if (element.localName === "input") return { checkbox: "checkbox", radio: "radio", range: "slider", button: "button", submit: "button", search: "searchbox" }[element.type] ?? "textbox"
    return roles[element.localName] ?? ""
  }

  function nameOf(element) {
    const labelled = element.getAttribute("aria-labelledby")?.split(/\s+/).map(id => document.getElementById(id)?.textContent).join(" ")
    const label = element.labels?.[0]?.textContent
    const own = ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName) ? "" : element.innerText ?? element.textContent
    return text(element.getAttribute("aria-label") || labelled || element.getAttribute("alt") || element.getAttribute("title") || element.getAttribute("placeholder") || label || own, 100)
  }

  // Values, event handlers, credentials in attributes, and query strings are dropped before the markup leaves the page.
  function markup(element) {
    const clone = element.cloneNode(true)
    for (const node of [clone, ...clone.querySelectorAll("*")]) {
      if (/^(script|style|noscript|textarea|svg)$/i.test(node.localName)) node.textContent = ""
      for (const attribute of [...node.attributes]) {
        const name = attribute.name
        if (/^on/i.test(name) || /^(value|nonce|integrity|srcdoc)$/i.test(name) || /token|secret|password|auth|session|csrf/i.test(name)) node.removeAttribute(name)
        else if (/^(href|src|action|poster|data)$/i.test(name)) {
          try { const url = new URL(attribute.value, location.href); node.setAttribute(name, (url.origin === location.origin ? "" : url.origin) + url.pathname) } catch { /* Keep the original. */ }
        } else if (attribute.value.length > 120) node.setAttribute(name, attribute.value.slice(0, 120) + "…")
      }
    }
    return text(clone.outerHTML, 1200)
  }

  function components(element) {
    const names = []
    const react = Object.keys(element).find(name => name.startsWith("__reactFiber$"))
    for (let fiber = react && element[react]; fiber && names.length < 8; fiber = fiber.return) {
      const type = fiber.type
      const name = typeof type === "function" || (type && typeof type === "object") ? type.displayName || type.name || type.render?.displayName || type.render?.name : ""
      if (name && names.at(-1) !== name) names.push(text(name, 60))
    }
    for (let vue = element.__vueParentComponent; vue && names.length < 8; vue = vue.parent) {
      const name = vue.type?.name || vue.type?.__name
      if (name && names.at(-1) !== name) names.push(text(name, 60))
    }
    return names
  }

  function label(element) {
    const id = element.id ? "#" + CSS.escape(element.id) : ""
    const classes = [...element.classList].slice(0, 2).map(name => "." + CSS.escape(name)).join("")
    return text(element.localName + id + classes, 120)
  }

  function describe(element) {
    const bounds = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    const styles = {}
    for (const name of ["display", "position", "color", "backgroundColor", "fontFamily", "fontSize", "fontWeight", "lineHeight", "margin", "padding", "border", "borderRadius", "opacity", "zIndex", "overflow"]) {
      styles[name] = text(style[name], 80)
    }
    const ancestors = []
    for (let node = element.parentElement; node && ancestors.length < 4; node = node.parentElement) ancestors.push(label(node))
    return {
      url: location.origin + location.pathname,
      tag: element.localName, selector: text(selectorFor(element), 400), role: roleOf(element), name: nameOf(element),
      text: ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName) ? "" : text(element.innerText ?? element.textContent, 300),
      html: markup(element), components: components(element), ancestors, styles,
      rect: { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height) },
      viewport: { width: innerWidth, height: innerHeight, scrollX: Math.round(scrollX), scrollY: Math.round(scrollY), pixelRatio: devicePixelRatio },
    }
  }

  function finish(result) {
    if (state.done) return
    clearTimeout(timer)
    window.removeEventListener("pointermove", move, true)
    window.removeEventListener("click", select, true)
    window.removeEventListener("keydown", cancel, true)
    window.removeEventListener("pagehide", leave, true)
    overlay.remove()
    state.result = result
    state.done = true
  }
  function move(event) {
    target = event.composedPath().find(node => node instanceof Element && node !== overlay)
    if (!target) return
    const { left, top, width, height } = target.getBoundingClientRect()
    Object.assign(overlay.style, { display: "block", left: left + "px", top: top + "px", width: width + "px", height: height + "px" })
  }
  function select(event) {
    if (!event.isTrusted) return
    event.preventDefault()
    event.stopImmediatePropagation()
    move(event)
    finish(target ? describe(target) : { error: "No element was selected." })
  }
  function cancel(event) {
    if (event.isTrusted && event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); finish({ cancelled: true }) }
  }
  function leave() { finish({ error: "The preview navigated while picking." }) }
  const timer = setTimeout(() => finish({ error: "Element picking timed out." }), 60_000)
  window.addEventListener("pointermove", move, true)
  window.addEventListener("click", select, true)
  window.addEventListener("keydown", cancel, true)
  window.addEventListener("pagehide", leave, true)
  return { started: true }
})()
