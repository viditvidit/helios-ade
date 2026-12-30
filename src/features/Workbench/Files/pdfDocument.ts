import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs"
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"

GlobalWorkerOptions.workerSrc = workerUrl

const assetRoot = new URL(`${import.meta.env.BASE_URL}pdfjs/`, document.baseURI)

export function openPdf(data: Uint8Array) {
  return getDocument({
    data,
    cMapUrl: new URL("cmaps/", assetRoot).href,
    standardFontDataUrl: new URL("standard_fonts/", assetRoot).href,
    iccUrl: new URL("iccs/", assetRoot).href,
    wasmUrl: new URL("wasm/", assetRoot).href,
    useWasm: false,
  })
}
