function tikPath(path) {
  const match = path?.match(/^\/@[\w.]+\/(video|photo)\/(\d{10,24})\/?$/)
  return match ? { path, type: match[1], id: match[2] } : null
}

function tikItem(data, id) {
  const scope = data.__DEFAULT_SCOPE__ || {}
  const items = [
    scope['webapp.video-detail']?.itemInfo?.itemStruct,
    scope['webapp.photo-detail']?.itemInfo?.itemStruct,
    scope['webapp.foryou.video']?.itemList,
    data.ItemModule?.[id],
  ]
  return items.flat().find((item) => item?.id === id) || null
}

function tikMetadata(doc, id) {
  for (const script of doc.querySelectorAll('#__UNIVERSAL_DATA_FOR_REHYDRATION__, #SIGI_STATE')) {
    try {
      const item = tikItem(JSON.parse(script.textContent), id)
      if (item) return item
    } catch {
      continue
    }
  }
  return null
}

function tikUrls(addr) {
  const urls = typeof addr === 'string' ? [addr] : addr?.UrlList || addr?.urlList
  return Array.isArray(urls) ? urls.filter(tikCDN) : []
}

function tikOptions(item, index) {
  const images = item?.imagePost?.images
  if (images) {
    const image = images[index]
    return [
      ...new Set([image?.originalImageURL, image?.imageURL, image?.displayImage].flatMap(tikUrls)),
    ]
  }
  const video = item?.video
  if (!video) return []
  const versions = []
  for (const variant of video.bitrateInfo || []) {
    const addr = variant.PlayAddr
    if (addr)
      versions.push({
        addr,
        area: addr.Width * addr.Height || 0,
        rate: Number(variant.Bitrate) || 0,
      })
  }
  for (const addr of [video.PlayAddrStruct, video.playAddr]) {
    versions.push({
      addr,
      area: addr?.Width * addr?.Height || video.width * video.height || 0,
      rate: Number(video.bitrate) || 0,
    })
  }
  versions.sort((a, b) => b.area - a.area || b.rate - a.rate)
  return [...new Set([...versions.flatMap((v) => tikUrls(v.addr)), ...tikUrls(video.downloadAddr)])]
}

function tikFailure(status) {
  if (status === 401 || status === 403) return 'E04'
  if (status === 404 || status === 410) return 'E03'
  return 'E01'
}

async function tikPost({ path, id }, previousError) {
  try {
    const response = await fetch(location.origin + path, {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    })
    if (!response.ok) throw downloadError(tikFailure(response.status), 'Post unavailable')
    return tikMetadata(new DOMParser().parseFromString(await response.text(), 'text/html'), id)
  } catch (error) {
    if (error?.code === 'E03' || error?.code === 'E04') throw error
    throw previousError ?? downloadError('E01', 'Post unavailable')
  }
}

const tikLimit = 16

async function tikFile(urls, kind) {
  let code = 'E01'
  for (const url of urls.filter(tikCDN).slice(0, tikLimit)) {
    try {
      const response = await fetch(url, {
        credentials: 'include',
        redirect: 'error',
        signal: AbortSignal.timeout(90000),
      })
      if (response.status !== 200) {
        const failure = tikFailure(response.status)
        if (failure !== 'E01') code = failure
        continue
      }
      const blob = await response.blob()
      const type = await tikType(blob)
      if (type && (type === 'mp4') === (kind === 'video')) return { url, blob }
    } catch {
      continue
    }
  }
  throw downloadError(code, 'No playable TikTok media')
}

function tikTarget(media) {
  if (media.closest('#stories-player')) {
    const card = media.closest('[id^="media-card-"][data-player-item-id]')
    const id = card?.dataset.playerItemId
    if (!/^\d{10,24}$/.test(id)) return null
    const type = media.tagName === 'VIDEO' ? 'video' : 'photo'
    if (type === 'photo' && !media.closest('[data-swiper-slide-index]')) return null
    const author = card
      .querySelector('[data-e2e="video-author-uniqueid"]')
      ?.closest('a[href]')?.pathname
    const path = /^\/@[\w.]+$/.test(author) ? `${author}/${type}/${id}` : null
    return { id, type, path, card }
  }
  const tile = tikPath(media.closest('a[href]')?.pathname)
  if (tile) return { ...tile, tile: true }
  const article = media.closest('article')
  const wrapper =
    media.closest('[id^="xgwrapper-"]') || article?.querySelector('[id^="xgwrapper-"]')
  const id = wrapper?.id.match(/-(\d{10,24})$/)?.[1]
  const current = tikPath(location.pathname)
  if (id) {
    if (current?.id === id) return current
    const author = [...(article?.querySelectorAll('a[href]') || [])].find((a) =>
      /^\/@[\w.]+$/.test(a.pathname),
    )
    return { id, type: 'video', path: author ? `${author.pathname}/video/${id}` : null }
  }
  if (!article) return current
  const primary = current && article === document.querySelector('article')
  const posts = new Map()
  if (primary) posts.set(current.id, current)
  for (const link of article.querySelectorAll('a[href]')) {
    const post = tikPath(link.pathname)
    if (post && !posts.has(post.id)) posts.set(post.id, post)
  }
  if (posts.size <= 1) return posts.values().next().value || null
  return primary ? { ...current, alternatives: [...posts.values()] } : null
}

function frameFor(media) {
  const { width, height } = media.getBoundingClientRect()
  if (width < 110 || height < 110) return null
  const target = tikTarget(media)
  if (!target) return null
  if (target.card) return target.card
  if (target.tile) {
    const link = media.closest('a[href]')
    return getComputedStyle(link).position === 'static' ? link.parentElement : link
  }
  if (target.type === 'video' && media.tagName !== 'VIDEO') return null
  if (target.type === 'photo' && media.tagName !== 'IMG') return null
  const card = media.closest(
    '[data-e2e="feed-video"], [data-e2e="browse-video"], [id^="media-card-"]',
  )
  if (card) return card
  for (let p = media.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.clientHeight >= 110 && p.clientWidth >= 110 && getComputedStyle(p).position !== 'static')
      return p
  }
  return null
}

function overlayLayout(frame, media) {
  const slide = media.closest('[data-swiper-slide-index]')
  const viewer = frame.closest('[data-browser-mode-open="true"], [role="dialog"], #stories-player')
  return {
    scope: viewer || frame,
    anchor: slide ? tikPhoto(frame) || media : media,
    reserveControls: viewer
      ? '.browser-mode-video-control, [data-key-interaction="video_seek"], [role="slider"], [role="progressbar"], [data-e2e="browse-video-desc"]'
      : null,
    extraControls:
      '[data-e2e="video-desc"], [data-e2e="multiline-text-content"], [data-e2e="video-views"]',
  }
}

function tikPhoto(frame) {
  const box = frame.getBoundingClientRect()
  const slides = [...frame.querySelectorAll('img')].filter(
    (img) => img.width >= 110 && img.height >= 110,
  )
  const center = box.left + box.width / 2
  return slides.find((img) => {
    const rect = img.getBoundingClientRect()
    if (rect.left > center || rect.right <= center) return false
    const style = getComputedStyle(img)
    return style.opacity !== '0' && style.visibility !== 'hidden'
  })
}

function tikSlide(item, direct, slide) {
  const index = /^\d+$/.test(slide) ? Number(slide) : -1
  const images = item?.imagePost?.images
  if (!images || !tikCDN(direct)) return index
  const path = new URL(direct).pathname
  const exact = []
  const paths = []
  for (const n of images.keys()) {
    const urls = tikOptions(item, n)
    if (urls.includes(direct)) exact.push(n)
    else if (urls.some((url) => new URL(url).pathname === path)) paths.push(n)
  }
  const matches = exact.length ? exact : paths
  if (!matches.length || matches.includes(index)) return index
  if (index < 0 && matches.length === 1) return matches[0]
  throw downloadError('E02', 'Ambiguous TikTok slide')
}

function tikRefreshed(item, kind, index, previous, original) {
  if (Boolean(item.imagePost?.images) !== (kind === 'photo'))
    throw downloadError('E02', 'Ambiguous TikTok media type')
  const urls = tikOptions(item, index)
  if (kind === 'photo') {
    const paths = new Set(urls.map((url) => new URL(url).pathname))
    if (!previous.some((url) => paths.has(new URL(url).pathname)))
      throw downloadError('E02', 'Ambiguous TikTok slide')
    for (const url of previous) tikSlide(item, url, String(index))
    for (const url of urls) tikSlide(original, url, String(index))
  }
  return urls.filter((url) => !previous.includes(url)).slice(0, tikLimit - previous.length)
}

async function downloadMedia(media) {
  const target = tikTarget(media)
  if (!target) throw downloadError('E01', 'Missing TikTok post')
  const { tile } = target
  const active = !tile && target.type === 'photo' ? tikPhoto(frameFor(media)) || media : media
  const direct = active.currentSrc || active.src
  let post = target
  if (target.alternatives) {
    const matches = target.alternatives.filter(({ id }) => {
      const record = tikMetadata(document, id)
      const images = record?.imagePost?.images
      if (images) return images.some((_, n) => tikOptions(record, n).includes(direct))
      return tikOptions(record, 0).includes(direct)
    })
    if (matches.length !== 1) throw downloadError('E02', 'Ambiguous TikTok post')
    post = matches[0]
  }
  const { id, path } = post
  const slide = active.closest('[data-swiper-slide-index]')?.dataset.swiperSlideIndex
  const embedded = tikMetadata(document, id)
  let item = embedded
  if (!item && path) {
    try {
      item = await tikPost(post)
    } catch (error) {
      if (tile || !tikCDN(direct)) throw error
    }
  }
  const images = item?.imagePost?.images
  const kind = images ? 'photo' : target.type
  const index = kind === 'photo' && !tile ? tikSlide(item, direct, slide) : 0
  const urls = kind === 'photo' && !images ? [] : tikOptions(item, index)
  if (!tile && tikCDN(direct) && (active.tagName === 'VIDEO') === (kind === 'video'))
    urls.push(direct)
  const candidates = [...new Set(urls)]
  let file
  try {
    file = await tikFile(candidates, kind)
  } catch (error) {
    if (!embedded || !path || index < 0 || !candidates.length || candidates.length >= tikLimit)
      throw error
    const fresh = await tikPost(post, error)
    if (!fresh) throw error
    const next = tikRefreshed(fresh, kind, index, candidates, embedded)
    if (!next.length) throw error
    file = await tikFile(next, kind)
  }
  await requestDownload({ ...file, code: id, index: Math.max(index, 0) })
}
