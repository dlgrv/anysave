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
  const exact = []
  const paths = []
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
        if (url === src) exact.push({ album, index })
        else if (mediaType(url) && new URL(url).pathname === path) paths.push({ album, index })
      }
    })
  }
  if (!exact.length && !paths.length) return null
  const length = Math.max(...[...exact, ...paths].map(({ album }) => album.length))
  const matches = exact.some(({ album }) => album.length === length) ? exact : paths
  const longest = matches.filter(({ album }) => album.length === length)
  const index = longest[0].index
  if (longest.some((match) => match.index !== index)) return null
  return { index, items: [...new Set(longest.map(({ album }) => album[index]))] }
}

function postMedia(records, target) {
  const lists = records
    .map((item) => item.carousel_media || item.edge_sidecar_to_children?.edges)
    .filter(Array.isArray)
    .map((entries) => entries.map((entry) => entry?.node || entry))
  if (!lists.length)
    return {
      index: target.index ?? 0,
      items: target.index ? [] : records.filter((item) => item.media_type !== 8),
    }
  const match = assetIndex(lists, target.src) ?? assetIndex(lists, target.poster)
  if (match) return match
  const length = Math.max(...lists.map((album) => album.length))
  const albums = lists.filter((album) => album.length === length)
  const index = !target.count || length === target.count ? target.index : null
  if (!Number.isInteger(index) || index < 0) return { index: 0, items: [] }
  return { index, items: albums.map((album) => album[index]).filter(Boolean) }
}

function sameStory(previous, next) {
  if (
    previous.owner !== next.owner ||
    (previous.id && previous.id !== next.id) ||
    (previous.poster && previous.poster !== next.poster)
  )
    return false
  if (previous.source === next.source) return true
  if (!previous.id || previous.owner === 'highlights') return false
  return (
    !previous.source ||
    Boolean(
      previous.poster && previous.source.startsWith('blob:') && mediaType(next.source) === 'mp4',
    )
  )
}

function storyGuard(media) {
  let previous = storyIdentity(media)
  return () => {
    if (!media.isConnected || extraKind(media) !== 'story') throw downloadError('E01')
    const next = storyIdentity(media)
    if (!sameStory(previous, next)) throw downloadError('E01')
    const changed =
      next.id !== previous.id || next.source !== previous.source || next.poster !== previous.poster
    previous = next
    return changed
  }
}

async function refreshStory(path) {
  try {
    const response = await fetch(location.origin + path, {
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(3000),
    })
    if ([401, 403].includes(response.status)) return { error: 'E04' }
    if ([404, 410].includes(response.status)) return { error: 'E03' }
    if (response.ok)
      return { doc: new DOMParser().parseFromString(await response.text(), 'text/html') }
  } catch {
    return {}
  }
  return {}
}

async function downloadStory(media) {
  const check = storyGuard(media)
  const deadline = performance.now() + 5000
  const cache = new WeakMap()
  let fresh
  let unsupported = false
  for (;;) {
    check()
    const story = extraTarget(media, cache, fresh?.doc)
    if (!story || story.ambiguous) throw downloadError('E02')
    const items = [...story.items, displayedItem(media)]
    let selected
    let expired = false
    try {
      selected = await bestAvailable(items, story.kind, measure)
    } catch (error) {
      if (error.code !== 'E03') throw error
      expired = true
    }
    if (check()) continue
    if (selected) {
      await requestDownload({ ...selected, code: story.code, index: 0 })
      return
    }
    unsupported ||= Boolean(story.items.length || /^https:/.test(media.currentSrc || media.src))
    const remaining = deadline - performance.now()
    const { owner, id } = storyIdentity(media)
    if (!fresh && remaining > 0 && (!expired || !id)) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(250, remaining)))
      continue
    }
    if (!fresh && id && owner !== 'highlights') {
      fresh = await refreshStory(location.pathname)
      if (expired) fresh.error ||= 'E03'
      continue
    }
    throw downloadError(fresh?.error || (expired ? 'E03' : unsupported ? 'E08' : 'E01'))
  }
}

async function downloadMedia(media) {
  if (extraKind(media) === 'story') return downloadStory(media)
  const extra = extraTarget(media)
  const path = postPath(media)
  const code = extra?.code || permalink(path)
  const tile = !extra && media.closest('a[href]')
  const reel = /\/reels?\//.test(path)
  const target =
    extra || tile || reel
      ? { index: 0 }
      : { src: media.currentSrc || media.src, poster: media.poster, ...slidePosition(media, code) }
  const kind =
    extra?.kind || (media.tagName === 'VIDEO' || reel ? 'video' : tile ? 'auto' : 'photo')
  const records = !extra && code ? metadata(document, code) : []
  let { items, index } = extra ? { items: extra.items, index: 0 } : postMedia(records, target)
  const displayed = !tile && displayedItem(media)
  const current = resolveMedia(items, kind)
  let failure
  if (code && !extra && (tile || path !== location.pathname || !current || expiredMedia(current))) {
    try {
      const response = await fetch(location.origin + path.replace('/reels/', '/reel/'), {
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(12000),
      })
      if (response.ok) {
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html')
        const fresh = metadata(doc, code)
        if (expiredMedia(current)) {
          const albums = fresh.some((item) => item.carousel_media || item.edge_sidecar_to_children)
          const album = records.some((item) => item.carousel_media || item.edge_sidecar_to_children)
          const renewed = postMedia(
            fresh,
            album && !tile ? { src: target.src, poster: target.poster } : target,
          )
          if (album === albums && index === renewed.index) items = [...renewed.items, ...items]
        } else {
          records.unshift(...fresh)
          ;({ items, index } = postMedia(records, target))
        }
      } else if ([401, 403].includes(response.status)) failure = 'E04'
    } catch (error) {
      if (!displayed && !items.length) throw error
    }
  }
  if (displayed && !expiredMedia(current)) items.push(displayed)
  if (failure && (!resolveMedia(items, kind) || expiredMedia(current)))
    throw downloadError(failure, 'No matching media')
  const selected = await bestAvailable(items, kind, measure)
  if (!selected) {
    const ambiguous = records.some(
      (item) => item.carousel_media || item.edge_sidecar_to_children || item.media_type === 8,
    )
    throw downloadError(ambiguous ? 'E02' : 'E01', 'No matching media')
  }
  return requestDownload({ ...selected, code: code || String(Date.now()), index })
}

function frameFor(media) {
  const { width, height, x, y } = media.getBoundingClientRect()
  const link = media.closest('a[href]')
  const kind = extraKind(media)
  const tolerance = kind === 'story' ? 12 : 5
  if (!kind) {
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
      Math.abs(rect.width - width) > tolerance ||
      Math.abs(rect.height - height) > tolerance ||
      Math.abs(rect.x - x) > tolerance ||
      Math.abs(rect.y - y) > tolerance
    )
      break
    if (getComputedStyle(parent).position !== 'static') frame = parent
    if (parent === link || parent.tagName === 'LI') break
  }
  return frame
}

function instagramControl(scope, bounds, size, targets) {
  let mute
  for (const svg of scope.querySelectorAll('button:not(.zen-save) svg, [role="button"] svg')) {
    if (svg.closest('.zen-save')) continue
    const icon = svg.getBoundingClientRect()
    const x = icon.left + icon.width / 2
    const y = bounds.bottom - icon.top - icon.height / 2
    const left = x - bounds.left
    const edge = Math.min(left, bounds.right - x)
    if (
      icon.width < 12 ||
      icon.width > 22 ||
      edge < size / 2 ||
      edge > 36 ||
      y < size / 2 ||
      y > 36
    )
      continue
    if (!svg.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const control = svg.closest('button, [role="button"]')
    for (let el = svg.parentElement; el && el !== control.parentElement; el = el.parentElement) {
      const box = el.getBoundingClientRect()
      if (box.width < 24 || box.width > 36 || Math.abs(box.width - box.height) > 1) continue
      const style = getComputedStyle(el)
      const radius = parseFloat(style.borderTopLeftRadius)
      if (radius < (style.borderTopLeftRadius.endsWith('%') ? 50 : box.width / 2)) continue
      const color = style.backgroundColor
      const rgb = color.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/)
      if (!rgb || Math.max(...rgb.slice(1, 4)) > 100 || Number(rgb[4] ?? 1) < 0.45) continue
      targets.add(el)
      targets.add(svg)
      const match = {
        disc: box.width,
        icon: icon.width,
        color,
        horizontal: edge - size / 2,
        vertical: y - size / 2,
      }
      if (left <= bounds.width / 2) return match
      mute = match
      break
    }
  }
  return mute
}

function overlayLayout(frame, media) {
  const kind = extraKind(media)
  if (kind === 'avatar') {
    const inset = Math.ceil((frame.clientWidth * (1 - Math.SQRT1_2)) / 2) + 2
    return { scope: frame, inset }
  }
  if (kind === 'story') return { scope: document.body, story: storyIdentity(media), sameStory }
  const carousel = frame.closest('li')?.closest('[role="presentation"]')?.parentElement
  const scope = frame.closest('a[href]') || carousel || frame.closest('article') || frame
  return { scope, sampleControl: instagramControl }
}
