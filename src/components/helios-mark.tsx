import heliosMark from "../assets/helios-mark.svg?no-inline"

export function HeliosMark({ size = 28 }: { size?: number }) {
  return <img className="helios-mark" src={heliosMark} width={size} height={size} alt="" draggable={false} />
}
