function threadPath(path) {
  return path?.match(/^(\/@[\w.]+\/post\/[\w-]{1,64})(?:\/media)?\/?$/)?.[1] || null
}

function threadRecords(doc, code) {
  const records = []
  function collect(value) {
    if (!value || typeof value !== 'object') return
    if (value.code === code && [1, 2, 8].includes(value.media_type)) records.push(value)
    for (const child of Object.values(value)) collect(child)
  }
  for (const script of doc.querySelectorAll('script[type="application/json"]')) {
    const text = script.textContent
    if (!text.includes(code)) continue
    try {
      collect(JSON.parse(text))
    } catch {
      continue
    }
  }
  return records
}

function threadMatch(records, urls) {
  const asset = (url) => (mediaType(url) ? new URL(url).pathname.split('/').pop() : null)
  const albums = records.filter((record) => record.media_type === 8)
  if (!albums.length) return records.length ? { index: 0, items: records } : null
  for (const url of urls) {
    const name = asset(url)
    if (!name) continue
    const exact = new Set()
    const byName = new Map()
    for (const album of albums) {
      for (const [index, item] of (album.carousel_media || []).entries()) {
        for (const entry of [item?.image_versions2?.candidates, item?.video_versions].flat()) {
          if (asset(entry?.url) !== name) continue
          if (entry.url === url) exact.add(index)
          if (!byName.has(index)) byName.set(index, new Set())
          byName.get(index).add(item)
        }
      }
    }
    const matches = exact.size ? exact : byName
    if (matches.size > 1) return null
    if (!matches.size) continue
    const [index] = matches.keys()
    return { index, items: [...byName.get(index)] }
  }
  return null
}

function threadLink(link) {
  return link && /^https:\/\/(?:www\.)?threads\.(?:com|net)$/.test(link.origin)
    ? threadPath(link.pathname)
    : null
}

function threadPost(media) {
  const anchor = media.closest('a[href]')
  if (anchor) return threadLink(anchor)
  if (media.closest('[role="dialog"]')) return threadPath(location.pathname)
  for (let p = media.parentElement; p && p !== document.body; p = p.parentElement) {
    const links = p.querySelectorAll('a[href*="/post/"]')
    for (const link of links) {
      const path = threadLink(link)
      if (path && !link.pathname.includes('/media')) return path
    }
    if (p.matches('article, [data-pressable-container], main')) break
  }
  return null
}

function frameFor(media) {
  const r = media.getBoundingClientRect()
  if (r.width < 96 || r.height < 96) return null
  const src = media.currentSrc || media.src
  if (media.tagName === 'IMG' && (!mediaType(src) || /-19\//.test(src))) return null
  const link = media.closest('a[href]')
  if (link && !threadLink(link)) return null
  let frame
  for (let p = media.parentElement; p && p !== document.body; p = p.parentElement) {
    const box = p.getBoundingClientRect()
    if (!box.width && !box.height) continue
    if (
      Math.abs(box.width - r.width) > 5 ||
      Math.abs(box.height - r.height) > 5 ||
      Math.abs(box.x - r.x) > 5 ||
      Math.abs(box.y - r.y) > 5
    )
      break
    if (getComputedStyle(p).position !== 'static') frame = p
    if (p === link) break
  }
  return frame && threadPost(media) ? frame : null
}

function overlayLayout(frame) {
  return { scope: frame }
}

async function downloadMedia(media) {
  const path = threadPost(media)
  if (!path) throw downloadError('E01', 'Missing Threads post')
  const code = path.split('/').pop()
  const frame = frameFor(media)
  const urls = [media.currentSrc || media.src, media.poster, frame?.querySelector('img')?.src]
  const displayed = displayedItem(media)
  const kind = media.tagName === 'VIDEO' ? 'video' : 'auto'
  const records = threadRecords(document, code)
  let match = threadMatch(records, urls)
  const current = match && resolveMedia(match.items, kind)
  const expired = expiredMedia(current)
  let failure
  if (path !== threadPath(location.pathname) || !current || expired) {
    try {
      const response = await fetch(location.origin + path, {
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(12000),
      })
      if (response.ok) {
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html')
        const fresh = threadRecords(doc, code)
        if (expired) {
          const renewed = threadMatch(fresh, urls)
          if (
            renewed?.index === match.index &&
            fresh.some((item) => item.media_type === 8) ===
              records.some((item) => item.media_type === 8)
          ) {
            match.items = [...renewed.items, ...match.items]
          }
        } else {
          records.unshift(...fresh)
          match = threadMatch(records, urls)
        }
      } else if ([401, 403].includes(response.status)) failure = 'E04'
    } catch (error) {
      if (!match && !mediaType(urls[0])) throw error
    }
  }
  if (!match && (records.length || (kind !== 'video' && !media.closest('picture'))))
    throw downloadError(records.length ? 'E02' : failure || 'E02', 'Unknown Threads slide')
  if (expired && failure) throw downloadError(failure)
  const items = [...(match?.items || [])]
  if (!expired) items.push(displayed)
  const selected = await bestAvailable(items, kind, measure)
  if (!selected) throw downloadError(failure || 'E01', 'No matching Threads media')
  await requestDownload({ ...selected, code, index: match?.index ?? 0 })
}
