function pinId(path) {
  const match = path.match(/^\/pin\/(?:([^/]+)--)?(\d{1,24})\/?$/)
  if (!match) return null
  try {
    if (match[1] && !/^[\p{L}\p{M}\p{N}_-]+$/u.test(decodeURIComponent(match[1]))) return null
  } catch {
    return null
  }
  return match[2]
}

function pinType(value) {
  if (typeof value !== 'string') return null
  const url = URL.parse(value)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null
  if (url.hostname === 'i.pinimg.com')
    return url.pathname.match(/\.(jpe?g|webp|png|avif|gif)$/i)?.[1].toLowerCase() ?? null
  return /^v\d+\.pinimg\.com$/.test(url.hostname) && /\.mp4$/i.test(url.pathname) ? 'mp4' : null
}
