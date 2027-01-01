/** Top-document observations only. Do not record field values, body text or external URLs. */
export async function openingLayout(page) {
  return page.evaluate(() => {
    const root = document.documentElement,
      body = document.body,
      viewport = root.clientWidth;
    const documentWidth = Math.max(root.scrollWidth, body?.scrollWidth ?? 0);
    let inspected = 0,
      bounded = false,
      measurable = false,
      visualSurface = false;
    const hints = [],
      brokenImages = [],
      externalDeclarations = Object.create(null);
    // A blocked request is not guaranteed to reach network instrumentation. Count only
    // active DOM declarations as a separate observation, without recording any URL.
    const resources = [
      ...document.querySelectorAll('script[src],link[rel~=stylesheet][href],iframe[src]'),
    ].slice(0, 256);
    for (const el of resources) {
      try {
        const tag = el.localName,
          t = (el.getAttribute('type') ?? '').trim().toLowerCase();
        if (
          tag === 'script' &&
          t &&
          t !== 'module' &&
          !/^(application|text)\/(java|ecma)script$/.test(t)
        )
          continue;
        const url = new URL(
          tag === 'link' ? el.getAttribute('href') : el.getAttribute('src'),
          document.baseURI,
        );
        if (!['http:', 'https:'].includes(url.protocol) || url.origin === location.origin) continue;
        const k = tag === 'script' ? 'script' : tag === 'iframe' ? 'document' : 'stylesheet';
        externalDeclarations[k] = (externalDeclarations[k] ?? 0) + 1;
      } catch {
        /* invalid declaration; no potentially private URL persisted */
      }
    }

    const inViewport = (r) =>
      r.width > 0 &&
      r.height > 0 &&
      r.bottom > 0 &&
      r.right > 0 &&
      r.left < viewport &&
      r.top < innerHeight;
    // Geometry alone is not content: a full-screen, empty mount element is common.
    // Read only the geometry of direct text, never its value into the saved report.
    const range = document.createRange();
    function hasVisibleText(el) {
      if (!el || el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false)
        return false;
      let visited = 0;
      for (const n of el.childNodes) {
        if (++visited > 48) break;
        if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
        range.selectNodeContents(n);
        if (inViewport(range.getBoundingClientRect())) return true;
      }
      return false;
    }
    measurable = hasVisibleText(body);
    const walker = body ? document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT) : null;
    while (walker?.nextNode()) {
      const el = walker.currentNode;
      if (++inspected > 1800) {
        bounded = true;
        break;
      }
      if (
        ['script', 'link', 'style', 'template', 'noscript', 'meta', 'title', 'head'].includes(
          el.localName,
        )
      )
        continue;
      const r = el.getBoundingClientRect();
      if (
        r.width < 1 ||
        r.height < 1 ||
        el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false ||
        getComputedStyle(el).visibility === 'hidden'
      )
        continue;
      if (inViewport(r)) {
        if (!measurable)
          measurable =
            hasVisibleText(el) ||
            ['input', 'select', 'textarea', 'button', 'meter', 'progress'].includes(el.localName) ||
            (el.localName === 'img' &&
              (el.currentSrc || el.getAttribute('src') || '').trim() !== '');
        if (['canvas', 'svg', 'video', 'iframe', 'object', 'embed'].includes(el.localName))
          visualSurface = true;
        if (
          el.localName === 'img' &&
          el.complete &&
          el.naturalWidth === 0 &&
          (el.currentSrc || el.getAttribute('src') || '').trim() &&
          brokenImages.length < 4
        ) {
          const id = /^[A-Za-z_][A-Za-z0-9_-]{0,45}$/.test(el.id) ? '#' + el.id : '';
          brokenImages.push({
            element: 'img' + id,
            width: Math.round(r.width),
            height: Math.round(r.height),
          });
        }
      }
      if (documentWidth <= viewport + 1 || r.right <= viewport + 1) continue;
      let clipped = false;
      for (let p = el.parentElement; p && p !== body && p !== root; p = p.parentElement) {
        if (
          /hidden|clip|scroll|auto/.test(getComputedStyle(p).overflowX) &&
          p.getBoundingClientRect().right <= viewport + 1
        ) {
          clipped = true;
          break;
        }
      }
      if (!clipped) {
        const label =
          el.localName + (/^[A-Za-z_][A-Za-z0-9_-]{0,45}$/.test(el.id) ? '#' + el.id : '');
        if (!hints.some((x) => x.element === label))
          hints.push({ element: label, right: Math.round(r.right), width: Math.round(r.width) });
      }
    }
    return {
      viewport,
      documentWidth,
      overflow: Math.max(0, documentWidth - viewport),
      measurable,
      visualSurface,
      externalDeclarations,
      brokenImages,
      hints: hints.sort((a, b) => b.right - a.right).slice(0, 4),
      bounded,
    };
  });
}
