function metadata(doc, code) {
  const items = []
  for (const script of doc.querySelectorAll('script[type="application/json"]')) {
    const text = script.textContent
    if (!text.includes(code)) continue
    let data
    try {
      data = JSON.parse(text)
    } catch {
      continue
    }
    matchingItems(data, code, null, items)
  }
  return items
}

function postPath(media) {
  const anchor = media.closest('a[href]')
  if (anchor && permalink(anchor.pathname)) return anchor.pathname
  const article = media.closest('article')
  if (article) {
    const timestamp = article.querySelector('time')?.closest('a[href]')
    if (timestamp && permalink(timestamp.pathname)) return timestamp.pathname
    for (const link of article.querySelectorAll('a[href]')) {
      if (permalink(link.pathname)) return link.pathname
    }
  }
  return location.pathname
}

function slidePosition(media, code) {
  const slide = media.closest('li')
  if (slide?.style.transform && slide.offsetWidth) {
    const offset = new DOMMatrix(slide.style.transform).m41
    return { index: Math.round(Math.abs(offset) / slide.offsetWidth) }
  }
  if (slide) {
    const slides = [...slide.parentElement.children].filter((el) => el.tagName === 'LI')
    return { index: slides.indexOf(slide), count: slides.length }
  }
  if (code && permalink(location.pathname) === code) {
    const number = Number(new URLSearchParams(location.search).get('img_index'))
    if (Number.isSafeInteger(number) && number > 0) return { index: number - 1 }
  }
  return {}
}

function assetIndex(albums, src) {
  if (!mediaType(src)) return null
  const path = new URL(src).pathname
  const exact = new Set()
  const paths = new Set()
  for (const album of albums) {
    album.forEach((item, index) => {
      const entries = [
        item?.image_versions2?.candidates,
        item?.display_resources,
        item?.video_versions,
        item?.video_resources,
      ].flat()
      for (const url of [
        item?.display_url,
        item?.video_url,
        ...entries.map((entry) => entry?.url || entry?.src),
      ]) {
        if (url === src) exact.add(index)
        else if (mediaType(url) && new URL(url).pathname === path) paths.add(index)
      }
    })
  }
  const matches = exact.size ? exact : paths
  return matches.size === 1 ? [...matches][0] : null
}

function postMedia(records, target) {
  const albums = records
    .map((item) => item.carousel_media || item.edge_sidecar_to_children?.edges)
    .filter(Array.isArray)
    .map((entries) => entries.map((entry) => entry?.node || entry))
  if (!albums.length)
    return {
      index: target.index ?? 0,
      items: target.index ? [] : records.filter((item) => item.media_type !== 8),
    }
  const complete = !target.count || albums.every((album) => album.length === target.count)
  const index =
    assetIndex(albums, target.src) ??
    assetIndex(albums, target.poster) ??
    (complete ? target.index : null)
  if (!Number.isInteger(index) || index < 0) return { index: 0, items: [] }
  return { index, items: albums.map((album) => album[index]).filter(Boolean) }
}

async function downloadMedia(media) {
  const extra = extraTarget(media)
  const path = postPath(media)
  const code = extra?.code || permalink(path)
  const tile = !extra && media.closest('a[href]')
  const target =
    extra || tile
      ? { index: 0 }
      : { src: media.currentSrc || media.src, poster: media.poster, ...slidePosition(media, code) }
  const kind =
    extra?.kind ||
    (media.tagName === 'VIDEO' || /\/reels?\//.test(path) ? 'video' : tile ? 'auto' : 'photo')
  const records = !extra && code ? metadata(document, code) : []
  let { items, index } = extra ? { items: extra.items, index: 0 } : postMedia(records, target)
  const displayed = !tile && displayedItem(media)
  if (code && !extra && (tile || path !== location.pathname || !resolveMedia(items, kind))) {
    try {
      const response = await fetch(location.origin + path.replace('/reels/', '/reel/'), {
        credentials: 'same-origin',
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(12000),
      })
      if (response.ok) {
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html')
        records.unshift(...metadata(doc, code))
        ;({ items, index } = postMedia(records, target))
      }
    } catch (error) {
      if (!displayed && !items.length) throw error
    }
  }
  if (displayed) items.push(displayed)
  const selected = await bestAvailable(items, kind, measure)
  if (!selected) throw new Error('No matching media')
  await browser.runtime.sendMessage({ ...selected, code: code || String(Date.now()), index })
}

function frameFor(media) {
  const { width, height, x, y } = media.getBoundingClientRect()
  const link = media.closest('a[href]')
  if (!extraKind(media)) {
    if (width < 96 || height < 96 || /-19\//.test(media.currentSrc || media.src)) return null
    if (width < 160 && !link) return null
    if (link && !permalink(link.pathname)) return null
    if (!link && !media.closest('article') && !permalink(location.pathname)) return null
  }
  let frame
  for (
    let parent = media.parentElement;
    parent && parent !== document.body;
    parent = parent.parentElement
  ) {
    const rect = parent.getBoundingClientRect()
    if (
      Math.abs(rect.width - width) > 5 ||
      Math.abs(rect.height - height) > 5 ||
      Math.abs(rect.x - x) > 5 ||
      Math.abs(rect.y - y) > 5
    )
      break
    if (getComputedStyle(parent).position !== 'static') frame = parent
    if (parent === link || parent.tagName === 'LI') break
  }
  return frame
}

function overlayLayout(frame, media) {
  const kind = extraKind(media)
  if (kind === 'avatar') {
    const inset = Math.ceil((frame.clientWidth * (1 - Math.SQRT1_2)) / 2) + 2
    return { scope: frame, inset }
  }
  if (kind === 'story') return { scope: document.body }
  const carousel = frame.closest('li')?.closest('[role="presentation"]')?.parentElement
  const scope = frame.closest('a[href]') || carousel || frame.closest('article') || frame
  return { scope }
}
