// Applies the saved light or dark mode before React mounts so the window never opens in the wrong mode.
try {
  const saved = JSON.parse(localStorage.getItem("helios.preferences.v1") || "{}")
  const now = new Date(), minute = now.getHours() * 60 + now.getMinutes()
  const light = (saved.autoLightAt ?? 7) * 60, dark = (saved.autoDarkAt ?? 19) * 60
  const night = light < dark ? minute < light || minute >= dark : minute >= dark && minute < light
  const system = matchMedia("(prefers-color-scheme: dark)").matches
  const mode = saved.theme ?? "system"
  document.documentElement.classList.toggle("dark", mode === "dark" || (mode === "system" && system) || (mode === "auto" && night))
} catch { /* React applies the mode once it mounts. */ }
