let pinStateScript
let pinState

function pinRecord(code) {
  const script = document.getElementById('__PWS_INITIAL_PROPS__')
  if (script !== pinStateScript) {
    pinStateScript = script
    try {
      pinState = JSON.parse(script?.textContent).initialReduxState?.pins
    } catch {
      pinState = null
    }
  }
  return pinState?.[code]
}

function pinImageKey(url) {
  const type = pinType(url)
  if (!type || type === 'mp4') return null
  return new URL(url).pathname.replace(/^\/(?:originals|\d+x\d*)\//, '/')
}

function pinMeta(code) {
  const meta = (property) => document.querySelector(`meta[property="${property}"]`)?.content
  const page = URL.parse(meta('og:url'))
  if (
    !page ||
    !['https://pinterest.com', 'https://www.pinterest.com'].includes(page.origin) ||
    pinId(page.pathname) !== code
  )
    return null
  const video = meta('og:video:secure_url') || meta('og:video')
  return { image: meta('og:image'), video, isVideo: video || meta('og:type')?.startsWith('video') }
}

function pinAsset(media, code) {
  const pin = pinRecord(code)
  if (
    pin &&
    (pin.id !== code ||
      pin.privacy !== 'public' ||
      pin.carousel_data ||
      pin.story_pin_data ||
      pin.embed)
  )
    return null
  const video = media.tagName === 'VIDEO'
  const src = media.currentSrc || media.src
  const key = pinImageKey(video ? media.poster : src)
  if (!video && !key) return null
  const meta = pinMeta(code)
  const images = Object.values(pin?.images || {})
  const imageMatches =
    key &&
    (images.some((image) => pinImageKey(image?.url) === key) || pinImageKey(meta?.image) === key)
  const variants = Object.values(pin?.videos?.video_list || {}).filter(
    (entry) => pinType(entry?.url) === 'mp4',
  )
  if (!video) {
    if (!imageMatches || pin?.is_video || pin?.is_playable || pin?.videos || meta?.isVideo)
      return null
    const original = pin?.images?.orig?.url
    if (pinImageKey(original) === key) return original
    return pinImageKey(meta?.image) === key &&
      new URL(meta.image).pathname.startsWith('/originals/')
      ? meta.image
      : src
  }
  const sources = [
    src,
    ...Array.from(media.querySelectorAll('source[src]'), (source) => source.src),
  ]
  const matchedSource = sources.find(
    (url) =>
      variants.some((entry) => entry.url === url) ||
      (pinType(meta?.video) === 'mp4' && meta.video === url),
  )
  if (!imageMatches && !matchedSource) return null
  variants.sort((a, b) => b.width * b.height - a.width * a.height)
  return (
    variants[0]?.url ||
    sources.find((url) => pinType(url) === 'mp4') ||
    (pinType(meta?.video) === 'mp4' ? meta.video : null)
  )
}

function frameFor(media) {
  const code = pinId(location.pathname)
  if (!code || !pinAsset(media, code)) return null
  const rect = media.getBoundingClientRect()
  if (rect.width < 96 || rect.height < 96) return null
  for (
    let frame = media.parentElement;
    frame && frame !== document.body;
    frame = frame.parentElement
  ) {
    const box = frame.getBoundingClientRect()
    if (!box.width && !box.height) continue
    if (['width', 'height', 'x', 'y'].some((key) => Math.abs(box[key] - rect[key]) > 5)) break
    if (getComputedStyle(frame).position !== 'static') return frame
  }
  return null
}

function overlayLayout(frame) {
  return { scope: frame }
}

async function downloadMedia(media) {
  const code = pinId(location.pathname)
  const url = code && pinAsset(media, code)
  if (!url) throw downloadError('E01')
  await requestDownload({ url, code, index: 0 })
}
