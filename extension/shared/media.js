function permalink(path) {
  return path.match(/^\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]+)\/?$/)?.[1] ?? null
}

function mediaType(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  if (!/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) return null
  return url.pathname.match(/\.(mp4|jpe?g|webp|png|avif)$/i)?.[1].toLowerCase() ?? null
}

function matchingItems(data, code, index, items = []) {
  if (!data || typeof data !== 'object') return items
  if (data.code === code || data.shortcode === code) {
    if (index === null) items.push(data)
    else {
      const children = data.carousel_media || data.edge_sidecar_to_children?.edges
      const entry = children ? children[index] : index === 0 ? data : null
      const item = entry?.node || entry
      if (item && item.media_type !== 8) items.push(item)
    }
  }
  for (const value of Object.values(data)) matchingItems(value, code, index, items)
  return items
}

function quality(a, b) {
  return (
    Number(a.cropped || false) - Number(b.cropped || false) ||
    b.width * (b.height || b.width) - a.width * (a.height || a.width) ||
    b.bitrate - a.bitrate ||
    (b.hd || 0) - (a.hd || 0)
  )
}

function variant(entry, item, video) {
  const url = entry?.url || entry?.src
  const type = mediaType(url)
  if (!type || (type === 'mp4') !== video) return null
  const params = new URL(url).searchParams
  const stp = params.get('stp') || ''
  const scaled = stp.match(/(?:^|_)[ps](\d+)x(\d+)/)
  const cropped = /(?:^|_)c\d+\.\d+\./.test(stp)
  const width = Number(entry.width || entry.config_width || scaled?.[1] || 0)
  const height = Number(entry.height || entry.config_height || scaled?.[2] || 0)
  const full = !width && !scaled && !cropped && !video && !entry.preview
  return {
    url,
    cropped,
    hd: entry.hd,
    width: width || (full && item.original_width) || 0,
    height: height || (full && item.original_height) || 0,
    bitrate: Number(entry.bitrate || entry.bandwidth || entry.bit_rate || 0),
  }
}

function dashTracks(xml) {
  if (!xml || typeof DOMParser === 'undefined') return []
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (
    doc.querySelector('ContentProtection, parsererror') ||
    doc.querySelectorAll('Period').length > 1
  )
    return []
  const video = [],
    audio = []
  for (const rep of doc.querySelectorAll('Representation')) {
    const attr = (name) => rep.getAttribute(name) || rep.parentElement.getAttribute(name)
    const url = rep.querySelector('BaseURL')?.textContent.trim()
    if (mediaType(url) !== 'mp4' || rep.querySelector('SegmentTemplate, SegmentList')) continue
    const track = {
      url,
      width: Number(attr('width')),
      height: Number(attr('height')),
      bitrate: Number(attr('bandwidth')),
    }
    if (attr('mimeType') === 'video/mp4' && track.width && track.height) video.push(track)
    if (attr('mimeType') === 'audio/mp4') audio.push(track)
  }
  audio.sort(quality)
  const sound = audio.find((track) => !expiredMedia(track))?.url ?? audio[0]?.url
  return video.map((track) => ({ ...track, audio: sound }))
}

function candidates(items, kind) {
  const video =
    kind === 'video' ||
    items.some(
      (item) =>
        item.is_video ||
        item.media_type === 2 ||
        item.video_url ||
        item.video_versions?.length ||
        item.video_resources?.length ||
        item.video_dash_manifest ||
        item.dash_info?.video_dash_manifest,
    )
  const tracks = [],
    direct = []
  const seen = new Set()
  for (const item of items) {
    const xml = item.video_dash_manifest || item.dash_info?.video_dash_manifest
    if (xml && !seen.has(xml)) {
      seen.add(xml)
      tracks.push(...dashTracks(xml))
    }
    const entries = video
      ? [item.video_versions, item.video_resources, { url: item.video_url }]
      : [
          item.image_versions2?.candidates,
          item.display_resources,
          { url: item.display_url },
          item.hd_profile_pic_versions,
          item.hd_profile_pic_url_info,
          { url: item.profile_pic_url_hd, hd: 1 },
          { url: item.profile_pic_url, preview: true },
        ]
    for (const entry of entries.flat()) {
      const candidate = variant(entry, item, video)
      if (candidate) direct.push(candidate)
    }
  }
  for (const file of direct) {
    if (!video) break
    const path = new URL(file.url).pathname
    const same = tracks.find((track) => new URL(track.url).pathname === path)
    if (same) {
      file.width ||= same.width
      file.height ||= same.height
      file.bitrate ||= same.bitrate
    }
  }
  const split = tracks
    .filter((t) => t.audio || items.some((i) => i.has_audio === false))
    .sort(quality)
  const unique = new Map()
  for (const file of direct.sort(quality)) {
    if (!unique.has(file.url)) unique.set(file.url, file)
  }
  return { direct: [...unique.values()], split }
}

function choose({ direct, split: [split] }) {
  const full = direct.sort(quality)[0]
  if (split && (!full || quality(split, full) < 0))
    return { url: split.url, audio: split.audio, fallback: full?.url }
  return full ? { url: full.url } : null
}

function resolveMedia(items, kind) {
  return choose(candidates(items, kind))
}

function expiredMedia(file) {
  return [file?.url, file?.audio].some((url) => {
    if (!url) return false
    const expiry = new URL(url).searchParams.get('oe')
    return /^[\da-f]{8}$/i.test(expiry) && parseInt(expiry, 16) * 1000 <= Date.now()
  })
}

async function bestAvailable(items, kind, getDimensions) {
  const options = candidates(items, kind)
  const hadCandidates = options.direct.length || options.split.length
  options.direct = options.direct.filter((file) => !expiredMedia(file))
  options.split = options.split.filter((file) => !expiredMedia(file))
  if (hadCandidates && !options.direct.length && !options.split.length)
    throw Object.assign(new Error('Expired media'), { code: 'E03' })
  if (options.direct.length > 1 || options.split.length) {
    const unknown = options.direct.filter((file) => !file.width || !file.height)
    await Promise.all(
      unknown.map(async (file) => {
        const dimensions = await getDimensions(file.url)
        if (dimensions?.[0] && dimensions[1]) [file.width, file.height] = dimensions
      }),
    )
  }
  return choose(options)
}

function displayedItem(media) {
  const url = media.currentSrc || media.src
  if (media.tagName === 'VIDEO') {
    return {
      media_type: 2,
      video_versions: [{ url, width: media.videoWidth, height: media.videoHeight }],
    }
  }
  const resources = (media.srcset || '').split(/,\s+|(?<=\s\d+(?:\.\d+)?[wx]),/).map((source) => {
    const [src, size] = source.trim().split(/\s+/)
    return { src, width: size?.endsWith('w') ? parseInt(size, 10) : 0 }
  })
  resources.push({ url, width: media.naturalWidth, height: media.naturalHeight })
  return { display_resources: resources }
}

function measure(url) {
  return new Promise((resolve) => {
    const video = mediaType(url) === 'mp4'
    const element = document.createElement(video ? 'video' : 'img')
    const finish = () => {
      clearTimeout(timeout)
      element.onerror = element.onload = element.onloadedmetadata = null
      resolve(
        video
          ? [element.videoWidth, element.videoHeight]
          : [element.naturalWidth, element.naturalHeight],
      )
      element.removeAttribute('src')
      if (video) element.load()
    }
    const timeout = setTimeout(finish, 5000)
    element.onerror = finish
    if (video) {
      element.preload = 'metadata'
      element.onloadedmetadata = finish
    } else {
      element.onload = finish
    }
    element.src = url
  })
}
