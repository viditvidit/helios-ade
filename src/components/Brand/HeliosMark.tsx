import { useEffect, useId, useRef, useState, type CSSProperties } from "react"

const shell = "M64 11C84 11 98 11 106 19C114 27 116 41 116 63C116 85 114 99 106 107C98 115 84 115 64 115C44 115 30 115 22 107C14 99 12 85 12 63C12 41 14 27 22 19C30 11 44 11 64 11Z"
const blocks = [
  { x: 33, y: 34, height: 23, order: 0 },
  { x: 77, y: 34, height: 23, order: 1 },
  { x: 55, y: 54, height: 20, order: 4 },
  { x: 33, y: 71, height: 23, order: 3 },
  { x: 77, y: 71, height: 23, order: 2 },
]

export function HeliosMark({ size = 28, cubesOnly = false, loading = false, trigger = 0, decorative = false, monochrome = false, className }: { size?: number; cubesOnly?: boolean; loading?: boolean; trigger?: number; decorative?: boolean; monochrome?: boolean; className?: string }) {
  const id = useId()
  const [press, setPress] = useState(0)
  const previousTrigger = useRef(trigger)
  useEffect(() => {
    if (previousTrigger.current !== trigger) {
      previousTrigger.current = trigger
      setPress(value => value + 1)
    }
  }, [trigger])
  // The loading animation runs only while the window is visible.
  const [hidden, setHidden] = useState(document.hidden)
  useEffect(() => {
    if (!loading) return
    const update = () => setHidden(document.hidden)
    update()
    document.addEventListener("visibilitychange", update)
    return () => document.removeEventListener("visibilitychange", update)
  }, [loading])
  const mode = press ? "click" : loading && !hidden ? "loading" : "idle"
  const fill = (name: string) => `url(#${id}-${name})`
  const monochromeStyle = monochrome ? { filter: "grayscale(1)", opacity: 0.65 } : undefined

  // Render the loading cubesOnly mark as HTML boxes so WebKit animates transform and opacity on the compositor.
  const artwork = mode === "loading" && cubesOnly
    ? <span data-helios-mark={mode} aria-hidden="true" className="hm-html" style={{ width: size, height: size, ...monochromeStyle }}>
        <span className="hm-stage" style={{ transform: `scale(${size / 128})` }}>
          {blocks.map(({ x, y, height, order }) => (
            <span key={order} className="hm-block"
              style={{ left: x, top: y, height, backgroundPosition: `${33 - x}px ${34 - y}px`, "--hm-delay": `${order * 0.26}s` } as CSSProperties}>
              <span className="hm-sheen" />
            </span>
          ))}
        </span>
      </span>
    : <svg key={`${mode}-${press}`} data-helios-mark={mode} width={size} height={size}
        style={{ contain: "strict", ...(decorative ? { width: size, height: size } : {}), ...monochromeStyle }} viewBox="0 0 128 128" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-mark`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2=".16" y2="1" gradientTransform="translate(33 34) scale(62 60)">
          <stop offset="0" stopColor="var(--helios-mark-start)" /><stop offset=".52" stopColor="var(--helios-mark-middle)" /><stop offset="1" stopColor="var(--helios-mark-end)" />
        </linearGradient>
        <linearGradient id={`${id}-rim`} gradientUnits="userSpaceOnUse" x1="33" y1="34" x2="33" y2="94">
          <stop offset="0" stopColor="#A6C8FF" stopOpacity=".34" /><stop offset=".5" stopColor="#83AAED" stopOpacity=".14" /><stop offset="1" stopColor="#3C65AD" stopOpacity=".5" />
        </linearGradient>
        <linearGradient id={`${id}-sheen`} x1="0%" y1="50%" x2="100%" y2="50%" gradientTransform="matrix(.917431 .275229 -.275229 .917431 .178899 -.09633)">
          <stop offset="0" stopColor="#A6C8FF" stopOpacity="0" /><stop offset=".5" stopColor="#B9D8FF" /><stop offset="1" stopColor="#A6C8FF" stopOpacity="0" />
        </linearGradient>
        {!cubesOnly && <>
          <radialGradient id={`${id}-shadow`}><stop offset="0" stopColor="#0B0B0B" stopOpacity=".24" /><stop offset=".59" stopColor="#0B0B0B" stopOpacity=".12" /><stop offset="1" stopColor="#0B0B0B" stopOpacity="0" /></radialGradient>
          <linearGradient id={`${id}-shell`} x1="0%" y1="0%" x2="36%" y2="100%"><stop offset="0" stopColor="#363636" /><stop offset=".51" stopColor="#292929" /><stop offset="1" stopColor="#1C1C1C" /></linearGradient>
          <linearGradient id={`${id}-shell-rim`} x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0" stopColor="#797979" stopOpacity=".66" /><stop offset=".48" stopColor="#5B5B5B" stopOpacity=".24" /><stop offset="1" stopColor="#646464" stopOpacity=".4" /></linearGradient>
        </>}
        {blocks.map(({ x, y, height, order }) => <clipPath key={order} id={`${id}-clip-${order}`}>
          <rect x={x + .38} y={y + .38} width={17.24} height={height - .76} />
        </clipPath>)}
      </defs>
      <g className="hm-shell" style={{ transformBox: "view-box", transformOrigin: "64px 64px" }}
        onAnimationEnd={event => { if (event.target === event.currentTarget) setPress(current => current === press ? 0 : current) }}>
        {!cubesOnly && <>
          <ellipse cx="64" cy="111" rx="56" ry="13" fill={fill("shadow")} />
          <path d={shell} fill="#131313" transform="translate(0 1.6)" />
          <path d={shell} fill={fill("shell")} stroke={fill("shell-rim")} />
        </>}
        {blocks.map(({ x, y, height, order }) => {
          const delay = mode === "loading" ? `${order * 0.26}s` : mode === "click" ? (order === 4 ? "0s" : "0.055s") : undefined
          const delayStyle = delay ? ({ "--hm-delay": delay } as CSSProperties) : undefined
          return <g key={order} style={delayStyle}>
            {!cubesOnly && <>
              <rect className="hm-shadow" x={x} y={y + 3.2} width="18" height={height} fill="#0C0C0C" opacity={0.34} />
              <rect x={x} y={y + 1.85} width="18" height={height} fill="#243F75" />
            </>}
            <g className="hm-face" style={{ transformBox: "view-box", transformOrigin: `${x + 9}px ${y + height / 2}px` }}>
              <rect className="hm-opacity" x={x} y={y} width="18" height={height} fill={fill("mark")} stroke={cubesOnly ? undefined : fill("rim")} strokeWidth=".75" strokeLinejoin="round" />
              <g clipPath={fill(`clip-${order}`)}>
                <g transform={`translate(${x + .38 - 48} ${y + .38 - 14})`}>
                  <rect className="hm-sheen" width="44" height="54" fill={fill("sheen")} opacity={0} />
                </g>
              </g>
            </g>
          </g>
        })}
      </g>
    </svg>

  if (decorative) return artwork
  return <button type="button" className={`block shrink-0 rounded-sm border-0 bg-transparent p-0 [&>svg]:pointer-events-none [&>svg]:block ${className ?? ""}`} style={{ width: size, height: size }} aria-label="Animate Helios logo" aria-busy={loading || undefined}
    onMouseDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
    onClick={() => { setPress(value => value + 1) }}>
    {artwork}
  </button>
}
