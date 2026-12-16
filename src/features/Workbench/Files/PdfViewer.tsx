import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { ArrowLeft01Icon, ArrowRight01Icon, Add01Icon, MinusSignIcon } from "@hugeicons/core-free-icons";
import { Icon } from "@/components/ui/icon";
import { useWorkspaceAccess } from "@/features/Hub";
import { useWorkbenchViewState } from "../useWorkbenchViewState";
import { openPdf } from "./pdfDocument";

const zoomOptions = [
  { label: "Fit page", scale: null },
  { label: "Fit width", scale: 1 },
  { label: "125%", scale: 1.25 },
  { label: "150%", scale: 1.5 },
  { label: "200%", scale: 2 },
];

export default function PdfViewer({ directory, path, tabId }: { directory: string; path: string; tabId: string }) {
  const { invoke } = useWorkspaceAccess();
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [loadError, setLoadError] = useState("");
  const [pageError, setPageError] = useState("");
  const [displayedPage, setDisplayedPage] = useState<number>();
  const [savedPage, setPage] = useWorkbenchViewState(tabId + ":pdf-page", 1);
  const page = Math.min(savedPage, pdf?.numPages ?? savedPage);
  const [pageInput, setPageInput] = useState<string>();
  const [zoom, setZoom] = useWorkbenchViewState(tabId + ":pdf-zoom", 0);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const pixelRatio = window.devicePixelRatio || 1;
  const renderedPages = useMemo(() => new Map<number, HTMLCanvasElement>(), [pdf, width, height, zoom, pixelRatio]);
  const scroller = useRef<HTMLDivElement>(null);
  const pageHost = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;

    async function open() {
      // SSH returns base64. Tauri can return an array on WebKit's IPC fallback.
      const bytes = await invoke<ArrayBuffer | number[] | string>("project_pdf", { directory, path });
      if (!active) return;
      const data = typeof bytes === "string" ? Uint8Array.from(atob(bytes), char => char.charCodeAt(0))
        : bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
      task = openPdf(data);
      const document = await task.promise;
      if (active) setPdf(document);
    }

    void open().catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      active = false;
      void task?.destroy().catch(() => {});
    };
  }, [directory, path, invoke]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect;
      if (width && height) setSize((previous) => previous.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [pdf]);

  useLayoutEffect(() => {
    const host = pageHost.current;
    if (!pdf || !host || !width || !height) return;
    const target = host;
    function show(canvas: HTMLCanvasElement) {
      if (target.firstChild !== canvas) {
        const changedPage = target.firstElementChild?.getAttribute("data-page") !== String(page);
        target.replaceChildren(canvas);
        if (changedPage) scroller.current?.scrollTo(0, 0);
      }
      setDisplayedPage(page);
    }

    setPageError("");
    const cached = renderedPages.get(page);
    if (cached) {
      renderedPages.delete(page);
      renderedPages.set(page, cached);
      show(cached);
      return;
    }

    let active = true;
    let render: RenderTask | undefined;

    async function draw(document: PDFDocumentProxy) {
      const source = await document.getPage(page);
      if (!active) return;
      const natural = source.getViewport({ scale: 1 });
      const fitWidth = width / natural.width;
      const magnification = zoomOptions[zoom].scale;
      const scale = magnification === null ? Math.min(fitWidth, height / natural.height) : fitWidth * magnification;
      const viewport = source.getViewport({ scale });
      const density = Math.min(pixelRatio, 2, 4096 / Math.max(viewport.width, viewport.height));
      const canvas = window.document.createElement("canvas");
      canvas.className = "block rounded-none";
      canvas.width = Math.max(1, Math.floor(viewport.width * density));
      canvas.height = Math.max(1, Math.floor(viewport.height * density));
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      canvas.dataset.page = String(page);
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `Page ${page} of ${document.numPages}`);
      render = source.render({ canvas, viewport, transform: [density, 0, 0, density, 0, 0] });
      await render.promise;
      if (!active) return;
      renderedPages.set(page, canvas);
      // ponytail: retain only recent pages at the current size, with a backing-store pixel cap.
      let pixels = [...renderedPages.values()].reduce((sum, item) => sum + item.width * item.height, 0);
      for (const [number, item] of renderedPages) {
        if (renderedPages.size <= 4 && pixels <= 16 * 1024 * 1024) break;
        renderedPages.delete(number);
        pixels -= item.width * item.height;
      }
      show(canvas);
    }

    void draw(pdf).catch(() => {
      if (!active) return;
      setPageError(`Page ${page} could not be displayed.`);
    });
    return () => {
      active = false;
      render?.cancel();
    };
  }, [pdf, page, zoom, width, height, pixelRatio, renderedPages]);

  function changePage(nextPage: number) {
    if (!pdf || nextPage < 1 || nextPage > pdf.numPages || nextPage === page) return;
    setPage(nextPage);
  }

  function stepZoom(direction: number) {
    setZoom((current) => Math.min(zoomOptions.length - 1, Math.max(0, current + direction)));
  }

  function handleShortcut(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.altKey) return;
    if (event.metaKey || event.ctrlKey) {
      if (!["+", "=", "-"].includes(event.key)) return;
      event.preventDefault();
      stepZoom(event.key === "-" ? -1 : 1);
      return;
    }
    if (event.shiftKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    changePage(page + (event.key === "ArrowLeft" ? -1 : 1));
  }

  if (loadError) return <p role="alert" className="wrap-anywhere px-3 py-2 text-xs text-destructive">{loadError}</p>;
  if (!pdf) return <p role="status" className="px-3 py-2 text-xs text-muted-foreground">Loading PDF…</p>;

  return <div className="flex min-h-0 flex-1 flex-col gap-2" onKeyDown={handleShortcut}>
    {pageError && <p role="alert" className="px-3 py-2 text-xs text-destructive">{pageError}</p>}
    <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg">
      <div ref={scroller} tabIndex={0} role="region" aria-label="PDF page" className="min-w-0 flex-1 overflow-auto [scrollbar-gutter:stable_both-edges] outline-none">
        <div ref={pageHost} className="grid min-h-full w-max min-w-full place-items-center" />
      </div>
    </div>
    <div role="group" aria-label="PDF controls" className="mb-2 flex max-w-full flex-wrap items-center justify-center self-center rounded-full border border-border/30 bg-sidebar-accent px-1.5 py-1 text-xs tabular-nums [&>button:focus-visible]:bg-accent [&>button[aria-disabled=true]]:opacity-40">
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Previous page" title="Previous page (Left arrow)" aria-disabled={page === 1} onClick={() => changePage(page - 1)}><Icon icon={ArrowLeft01Icon} /></Button>
      <form className="flex items-center gap-0.5" onSubmit={(event) => {
        event.preventDefault();
        if (pageInput && /^\d+$/.test(pageInput)) changePage(Number(pageInput));
        setPageInput(undefined);
        scroller.current?.focus();
      }}>
        <input
          type="text"
          inputMode="numeric"
          aria-label={`Page number, ${pdf.numPages} pages total`}
          title="Enter a page number and press Enter"
          maxLength={String(pdf.numPages).length}
          style={{ width: `${Math.max(2, String(pdf.numPages).length) + 1}ch` }}
          value={pageInput ?? page}
          onChange={(event) => setPageInput(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={() => setPageInput(undefined)}
          className="rounded-sm bg-transparent text-center focus-visible:bg-background"
        />
        <span className="whitespace-nowrap text-muted-foreground" aria-hidden="true">/ {pdf.numPages}</span>
      </form>
      <span className="sr-only" aria-live="polite">{displayedPage && `Page ${displayedPage} of ${pdf.numPages}`}</span>
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Next page" title="Next page (Right arrow)" aria-disabled={page === pdf.numPages} onClick={() => changePage(page + 1)}><Icon icon={ArrowRight01Icon} /></Button>
      <div className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Zoom out" title="Zoom out (Cmd/Ctrl −)" aria-disabled={zoom === 0} onClick={() => stepZoom(-1)}><Icon icon={MinusSignIcon} /></Button>
      <select aria-label="PDF zoom and page fit" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} className="min-w-0 rounded-md bg-sidebar-accent px-1 py-1 text-xs">
        {zoomOptions.map(({ label }, index) => <option key={label} value={index}>{label}</option>)}
      </select>
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Zoom in" title="Zoom in (Cmd/Ctrl +)" aria-disabled={zoom === zoomOptions.length - 1} onClick={() => stepZoom(1)}><Icon icon={Add01Icon} /></Button>
    </div>
  </div>;
}
