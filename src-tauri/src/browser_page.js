(() => {
  const key = Symbol.for("helios.preview.favicon");
  const link = Array.from(document.querySelectorAll('link[rel~="icon" i][href]'))
    .reverse().find(icon => !icon.media || matchMedia(icon.media).matches);
  const fallback = new URL("/favicon.ico", location.origin).href;
  const href = link?.href || fallback;
  if (window[key]?.href !== href) {
    const cached = { href, data: null };
    window[key] = cached;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 24;
        const maxSide = Math.max(image.naturalWidth, image.naturalHeight);
        if (maxSide > 0) {
          const scale = 24 / maxSide;
          const width = image.naturalWidth * scale;
          const height = image.naturalHeight * scale;
          canvas.getContext("2d").drawImage(image, (24 - width) / 2, (24 - height) / 2, width, height);
        } else {
          canvas.getContext("2d").drawImage(image, 0, 0, 24, 24);
        }
        cached.data = canvas.toDataURL("image/png");
      } catch {
        // The preview can only pass a favicon to the workspace when canvas can read it.
      }
    };
    image.onerror = () => {
      image.onerror = null;
      if (image.src !== fallback) image.src = fallback;
    };
    image.src = /^(https?:|data:image\/)/i.test(href) ? href : fallback;
  }
  return { url: location.href, title: document.title.slice(0, 300), favicon: window[key].data };
})()
