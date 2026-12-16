function tikCDN(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  return (
    (/^v\d+[\w-]*\.tiktok\.com$/.test(url.hostname) && url.pathname.startsWith('/video/')) ||
    /\.(?:tiktokcdn(?:-us|-eu)?\.com|tiktokv\.com|tiktokcdn\.us)$/.test(url.hostname)
  )
}

async function tikType(blob) {
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer())
  const header = String.fromCharCode(...bytes)
  if (header.startsWith('\xff\xd8\xff')) return 'jpg'
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'webp'
  if (header.slice(4, 8) === 'ftyp') {
    if (/^avi[fs]$/.test(header.slice(8, 12))) return 'avif'
    if (/^(?:isom|iso[2-9]|mp4[12]|avc1|dash|M4V )$/.test(header.slice(8, 12))) return 'mp4'
  }
  return null
}
