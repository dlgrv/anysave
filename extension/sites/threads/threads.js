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
    const byName = new Set()
    for (const album of albums) {
      for (const [index, item] of (album.carousel_media || []).entries()) {
        for (const entry of [item?.image_versions2?.candidates, item?.video_versions].flat()) {
          if (entry?.url === url) exact.add(index)
          if (asset(entry?.url) === name) byName.add(index)
        }
      }
    }
    const matches = exact.size ? exact : byName
    if (matches.size > 1) return null
    if (!matches.size) continue
    const [index] = matches
    return { index, items: albums.map((a) => a.carousel_media?.[index]).filter(Boolean) }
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
  if (!path) throw new Error('Missing Threads post')
  const code = path.split('/').pop()
  const frame = frameFor(media)
  const urls = [media.currentSrc || media.src, media.poster, frame?.querySelector('img')?.src]
  const displayed = displayedItem(media)
  const kind = media.tagName === 'VIDEO' ? 'video' : 'auto'
  const records = threadRecords(document, code)
  let match = threadMatch(records, urls)
  if (path !== threadPath(location.pathname) || !match || !resolveMedia(match.items, kind)) {
    try {
      const response = await fetch(location.origin + path, {
        credentials: 'same-origin',
        redirect: 'error',
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(12000),
      })
      if (response.ok) {
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html')
        records.unshift(...threadRecords(doc, code))
        match = threadMatch(records, urls)
      }
    } catch (error) {
      if (!match && !mediaType(urls[0])) throw error
    }
  }
  if (!match && (records.length || (kind !== 'video' && !media.closest('picture'))))
    throw new Error('Unknown Threads slide')
  const selected = await bestAvailable([...(match?.items || []), displayed], kind, measure)
  if (!selected) throw new Error('No matching Threads media')
  await browser.runtime.sendMessage({ ...selected, code, index: match?.index ?? 0 })
}
