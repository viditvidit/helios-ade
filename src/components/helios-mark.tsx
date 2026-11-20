import heliosMark from "../assets/helios-mark.svg?no-inline"
import heliosCubes from "../../src-tauri/icons/Helios.icon/Assets/Five-Blocks.svg?no-inline"

export function HeliosMark({ size = 28, cubesOnly = false }: { size?: number; cubesOnly?: boolean }) {
  return <img className="helios-mark" src={cubesOnly ? heliosCubes : heliosMark} width={size} height={size} alt="" draggable={false} />
}

export function TitlebarBrand({ nativeOverlay }: { nativeOverlay: boolean }) {
  return <div className="titlebar-brand" data-tauri-drag-region={nativeOverlay || undefined}>
    <HeliosMark cubesOnly size={34} />Helios
  </div>
}
