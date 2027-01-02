const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const { transformFileSync } = require("@babel/core")
const { withFinalizedMod } = require("expo/config-plugins")

// Expo embeds ordinary widgets, but its Live Activities only look up layouts in shared defaults.
// Capture the same serialized "widget" function the app passes to both activity factories.
function activityLayouts(root) {
  const { code } = transformFileSync(path.join(root, "src/live-activity/widget.tsx"), {
    presets: [require.resolve("babel-preset-expo", { paths: [require.resolve("expo")] })],
    caller: { name: "metro", platform: "ios", engine: "hermes", isDev: false },
  })
  const layouts = new Map()
  const createLiveActivity = (name, layout) => {
    if (typeof layout !== "string" || !layout) throw new Error(`Missing Live Activity layout for ${name}`)
    layouts.set(name, layout)
  }
  vm.runInNewContext(code, { exports: {}, require: () => ({ createLiveActivity }) })
  if (!layouts.size) throw new Error("No Live Activity layouts registered")
  return layouts
}

module.exports = config => withFinalizedMod(config, ["ios", config => {
  const { projectRoot, platformProjectRoot } = config.modRequest
  const file = path.join(platformProjectRoot, "ExpoWidgetsTarget/index.swift")
  const source = fs.readFileSync(file, "utf8")
  const anchor = ": WidgetBundle {"
  if (!source.includes(anchor)) throw new Error("Missing Expo widget bundle entry point")
  const defaults = Array.from(activityLayouts(projectRoot), ([name, layout]) =>
    `      "__expo_widgets_live_activity_${name}_layout": ##"""\n${layout}\n"""##,`
  ).join("\n")
  const init = `
  init() {
    if let group = WidgetsStorage.appGroupIdentifier,
       FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) == nil {
      WidgetsStorage.appGroupIdentifier = nil
    }
    UserDefaults.standard.register(defaults: [
${defaults}
    ])
  }
`
  fs.writeFileSync(file, source.replace(anchor, () => anchor + init))
  return config
}])
