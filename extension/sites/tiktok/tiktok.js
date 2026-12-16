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

async function tikFile(urls, kind) {
  for (const url of urls.filter(tikCDN).slice(0, 16)) {
    try {
      const response = await fetch(url, {
        credentials: 'include',
        redirect: 'error',
        signal: AbortSignal.timeout(90000),
      })
      if (response.status !== 200) continue
      const blob = await response.blob()
      const type = await tikType(blob)
      if (type && (type === 'mp4') === (kind === 'video')) return { url, blob }
    } catch {
      continue
    }
  }
  throw new Error('No playable TikTok media')
}

function tikTarget(media) {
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
  return {
    scope: frame,
    anchor: slide ? tikPhoto(frame) || media : media,
    extraControls:
      '[data-e2e="video-desc"], [data-e2e="multiline-text-content"], [data-e2e="video-views"]',
  }
}

function tikPhoto(frame) {
  const box = frame.getBoundingClientRect()
  const slides = [...frame.querySelectorAll('img')].filter(
    (img) => img.width >= 110 && img.height >= 110,
  )
  return slides.find((img) => {
    const rect = img.getBoundingClientRect()
    return (
      rect.left <= box.left + box.width / 2 &&
      rect.right > box.left + box.width / 2 &&
      getComputedStyle(img).opacity !== '0'
    )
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
  throw new Error('Ambiguous TikTok slide')
}

async function downloadMedia(media) {
  const target = tikTarget(media)
  if (!target) throw new Error('Missing TikTok post')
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
    if (matches.length !== 1) throw new Error('Ambiguous TikTok post')
    post = matches[0]
  }
  const { id, path } = post
  const slide = active.closest('[data-swiper-slide-index]')?.dataset.swiperSlideIndex
  let item = tikMetadata(document, id)
  if (!item && path) {
    try {
      const response = await fetch(location.origin + path, {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(12000),
      })
      if (response.ok)
        item = tikMetadata(new DOMParser().parseFromString(await response.text(), 'text/html'), id)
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
  const file = await tikFile([...new Set(urls)], kind)
  await browser.runtime.sendMessage({ ...file, code: id, index: Math.max(index, 0) })
}
