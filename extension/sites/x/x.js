const xStatus = /^\/(?:\w+|i\/web)\/status\/(\d{1,20})(?:\/(photo|video)\/([1-4]))?\/?$/

function xTarget(value, kind) {
  const url = URL.parse(value)
  if (!url || !/^https:\/\/(?:www\.)?(?:x|twitter)\.com$/.test(url.origin)) return null
  const match = url.pathname.match(xStatus)
  if (!match || match[2] !== kind) return null
  return { code: match[1], index: Number(match[3] || 1) - 1 }
}

function xPhoto(src, original) {
  const asset = xAsset(src)
  if (!asset || asset.type === 'mp4') return null
  const full = xAsset(original)
  const type = full?.key === asset.key && full.type !== 'mp4' ? full.type : asset.type
  if (type === 'webp') return src
  return `https://pbs.twimg.com/media/${asset.key}?format=${type}&name=orig`
}

function xPosterKey(poster) {
  return poster?.match(
    /^https:\/\/pbs\.twimg\.com\/(?:ext_tw_video|amplify_video|tweet_video)_thumb\/([\w-]+)/,
  )?.[1]
}

function xVideo(media, data) {
  const key = xPosterKey(media.poster)
  const variants = Array.isArray(data.variants) ? data.variants : []
  variants.sort((a, b) => b.bitrate - a.bitrate)
  const urls = [data.progressiveSrc, ...variants.map((v) => v.url), media.currentSrc, media.src]
  return (
    urls.find((url) => {
      const asset = xAsset(url)
      return asset?.type === 'mp4' && (!key || key === asset.key)
    }) ?? null
  )
}

function xMetadata(media) {
  let data
  function receive(event) {
    data = JSON.parse(event.detail)
  }
  media.addEventListener('anysave:x:media', receive, { once: true })
  media.dispatchEvent(new Event('anysave:x:read', { bubbles: true }))
  media.removeEventListener('anysave:x:media', receive)
  return data ?? {}
}

function xLink(media, frame) {
  const kind = media.tagName === 'VIDEO' ? 'video' : 'photo'
  const link = media.closest('a[href]') || frame.querySelector(`a[href*="/${kind}/"]`)
  const target = xTarget(link?.href, kind)
  if (target) return target
  const article = media.closest('article')
  if (!article && media.closest('[role="dialog"]')) return xTarget(location.href, kind)
  if (!article || kind !== 'video') return null
  const codes = new Set()
  for (const anchor of article.querySelectorAll('a[href*="/status/"]')) {
    const post = xTarget(anchor.href)
    if (post) codes.add(post.code)
  }
  if (codes.size !== 1) return null
  const [code] = codes
  return { code, index: 0 }
}

function frameFor(media) {
  const video = media.tagName === 'VIDEO'
  if (!video && !xPhoto(media.currentSrc || media.src)) return null
  if (!media.closest('article, [role="dialog"], a[href*="/status/"]')) return null
  const rect = media.getBoundingClientRect()
  if (rect.width < 96 || rect.height < 96) return null
  let frame
  for (let p = media.parentElement; p && p !== document.body; p = p.parentElement) {
    const box = p.getBoundingClientRect()
    if (!box.width && !box.height) continue
    if (['width', 'height', 'x', 'y'].some((key) => Math.abs(box[key] - rect[key]) > 5)) break
    if (getComputedStyle(p).position !== 'static') frame = p
    if (p.matches('a, article')) break
  }
  if (!frame) return null
  const target = xLink(media, frame)
  const open = location.pathname.match(xStatus)?.[1]
  if (!target || (open && open !== target.code)) return null
  return !video || xPosterKey(media.poster) || xVideo(media, {}) ? frame : null
}

function overlayLayout(frame) {
  return { scope: frame, playbackSurface: 'button[aria-hidden="true"], a[href*="/photo/"]' }
}

async function downloadMedia(media) {
  const frame = frameFor(media)
  if (!frame) throw downloadError('E01')
  const target = xLink(media, frame)
  const data = xMetadata(media)
  const video = media.tagName === 'VIDEO'
  if (video && data.permalink) {
    const player = xTarget(data.permalink, 'video')
    if (player?.code !== target.code) throw downloadError('E02')
    target.index = player.index
  }
  const url = video ? xVideo(media, data) : xPhoto(media.currentSrc || media.src, data.photo)
  if (!url) throw downloadError('E01')
  await requestDownload({ ...target, url })
}
