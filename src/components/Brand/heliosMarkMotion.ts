import type { Easing, MotionProps, Transition } from "motion/react"

export type MarkMotion = "idle" | "loading" | "click"
type Track = { initial: false | Record<string, number>; animate: Record<string, number | number[]>; transition?: Transition }

// Figma: Loading 79:143 (two 2s cycles), Click 83:143 (650ms).
const loadingTimes = [0, .0225, .0375, .075, .11, .16, .5, .5225, .5375, .575, .61, .66, 1]
const clickTimes = [0, .1308, .1846, .3846, .5385, .8308, 1]
const loadingEase: Easing[] = ["easeOut", "easeInOut", "easeOut", "easeInOut", "easeInOut", "easeInOut", "easeOut", "easeInOut", "easeOut", "easeInOut", "easeInOut", "easeInOut"]
const clickEase: Easing[] = ["easeOut", "easeInOut", "easeOut", "easeInOut", "easeInOut", "easeInOut"]

export const markClick: MotionProps = {
  initial: { scale: 1 },
  animate: { scale: [1, .965, .965, 1.018, 1, 1] },
  transition: { duration: .65, times: [0, .1308, .1846, .4308, .7385, 1], ease: ["easeOut", "easeInOut", "easeOut", "easeInOut", "easeInOut"] },
}

export function markMotion(mode: MarkMotion, order: number) {
  const loading = mode === "loading"
  const duration = loading ? 4 : .65
  const offset = loading ? order * .26 / duration : order === 4 ? 0 : .055 / duration
  const times = loading ? loadingTimes : clickTimes
  const ease = loading ? loadingEase : clickEase

  function track(property: string, values: number[], positions = times, easing = ease): Track {
    if (mode === "idle") return { initial: false, animate: { [property]: values[0] } }
    return {
      initial: { [property]: values[0] },
      animate: { [property]: offset ? [values[0], ...values] : values },
      transition: {
        duration, repeat: loading ? Infinity : 0,
        times: offset ? [0, ...positions.map(time => time === 1 ? 1 : Math.round((time + offset) * 10000) / 10000)] : positions,
        ease: offset ? ["easeInOut", ...easing] : easing,
      },
    }
  }

  const scaleX = track("scaleX", loading ? [1, .94, .94, 1.035, .99, 1, 1, .94, .94, 1.035, .99, 1, 1] : [1, .94, .94, 1.035, .99, 1, 1])
  const scaleY = track("scaleY", loading ? [1, .88, .88, 1.075, .98, 1, 1, .88, .88, 1.075, .98, 1, 1] : [1, .88, .88, 1.075, .98, 1, 1])
  const y = track("y", loading ? [0, 1.85, 1.85, -2.8, .5, 0, 0, 1.85, 1.85, -2.8, .5, 0, 0] : [0, 1.85, 1.85, -2.8, .5, 0, 0])
  const sheenOpacity = track("opacity",
    loading ? [0, 0, .08, .7, .35, 0, 0, .08, .7, .35, 0, 0] : [0, 0, .08, .7, .35, 0, 0],
    loading ? [0, .0225, .0375, .075, .11, .16, .5225, .5375, .575, .61, .66, 1] : clickTimes,
    loading ? ["easeOut", "easeInOut", "easeOut", "easeInOut", "easeInOut", "easeInOut", "easeInOut", "easeOut", "easeInOut", "easeInOut", "easeInOut"] : clickEase)
  const sheenX = track("x", loading ? [0, 0, 86, 86, 0, 0, 86, 0] : [0, 0, 86, 0],
    loading ? [0, .0375, .16, .4999, .5, .5375, .66, 1] : [0, .1846, .8308, 1],
    loading ? ["linear", "linear", "linear", "linear", "linear", "linear", "easeInOut"] : ["linear", "linear", "easeInOut"])

  return {
    face: {
      initial: { scaleX: 1, scaleY: 1, y: 0 },
      animate: { ...scaleX.animate, ...scaleY.animate, ...y.animate },
      transition: scaleX.transition,
    },
    opacity: track("opacity", loading ? [1, .78, .78, 1, 1, .78, .78, 1, 1] : [1, .78, .78, 1, 1],
      loading ? [0, .0225, .0375, .075, .5, .5225, .5375, .575, 1] : [0, .1308, .1846, .3846, 1],
      loading ? ["easeOut", "easeInOut", "easeOut", "easeInOut", "easeOut", "easeInOut", "easeOut", "easeInOut"] : ["easeOut", "easeInOut", "easeOut", "easeInOut"]),
    shadow: track("opacity", loading ? [.34, .12, .12, .46, .3, .34, .34, .12, .12, .46, .3, .34, .34] : [.34, .12, .12, .46, .3, .34, .34]),
    sheen: {
      initial: { opacity: 0, x: 0 },
      animate: { ...sheenOpacity.animate, ...sheenX.animate },
      transition: { opacity: sheenOpacity.transition, x: sheenX.transition },
    },
  }
}
