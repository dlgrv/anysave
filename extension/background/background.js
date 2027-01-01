async function track(url, signal) {
  const response = await fetchTrack(url, {
    credentials: 'omit',
    redirect: 'error',
    signal,
  })
  if (response.status !== 200) {
    const denied = [401, 403].includes(response.status)
    const missing = [404, 410].includes(response.status)
    throw Object.assign(new Error('Track unavailable'), {
      code: denied ? 'E04' : missing ? 'E03' : 'E05',
    })
  }
  return response.blob()
}

const sites = new Map([
  ['instagram.com', 'Instagram'],
  ['tiktok.com', 'TikTok'],
  ['threads.com', 'Threads'],
  ['threads.net', 'Threads'],
  ['pinterest.com', 'Pinterest'],
  ['x.com', 'X'],
  ['twitter.com', 'X'],
])

function trustedPage(url) {
  const page = URL.parse(url)
  return page?.protocol === 'https:' && !page.username && !page.password && !page.port ? page : null
}

async function download(message, sender) {
  const page = trustedPage(sender.url)
  const { runtime } = globalThis.browser ?? globalThis.chrome
  if (sender.id !== runtime.id || !page) throw new Error('Invalid origin')
  const site = sites.get(page.hostname.replace(/^www\./, ''))
  if (!site) throw new Error('Invalid origin')
  const { url, code, index, audio, fallback, blob } = message
  if (
    typeof code !== 'string' ||
    !/^[\w-]{1,64}$/.test(code) ||
    !Number.isSafeInteger(index) ||
    index < 0
  )
    throw new Error('Invalid media')
  const { tab } = sender
  const suffix = index ? `-${index + 1}` : ''
  if (site === 'TikTok') {
    if (!tikCDN(url) || !/^\d{10,24}$/.test(code) || !(blob instanceof Blob))
      throw new Error('Invalid TikTok media')
    const type = await tikType(blob)
    if (!type) throw new Error('Unknown file type')
    return saveLocal(await blobURL(blob), `${site}-${code}${suffix}.${type}`, tab)
  }
  if (site === 'X') {
    const asset = xAsset(url)
    if (!asset || !/^\d{1,20}$/.test(code) || index > 3 || audio || fallback || blob)
      throw new Error('Invalid X media')
    return save(url, `${site}-${code}${suffix}.${asset.type}`, tab)
  }
  if (site === 'Pinterest') {
    const type = pinType(url)
    if (!type || pinId(page.pathname) !== code || index !== 0 || audio || fallback || blob)
      throw new Error('Invalid Pinterest media')
    return save(url, `${site}-${code}.${type}`, tab)
  }
  const extension = mediaType(url)
  if (!extension) throw new Error('Invalid media')
  const filename = `${site}-${code}${suffix}.${extension}`
  if (!audio) return save(url, filename, tab)
  if (extension !== 'mp4' || mediaType(audio) !== 'mp4') throw new Error('Invalid tracks')
  const controller = new AbortController()
  let local
  try {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)])
    const [videoTrack, audioTrack] = await Promise.all([track(url, signal), track(audio, signal)])
    local = await blobURL(await muxTracks(videoTrack, audioTrack))
  } catch (error) {
    controller.abort()
    if (mediaType(fallback) !== 'mp4')
      return { error: ['E03', 'E04'].includes(error?.code) ? error.code : 'E05' }
    return save(fallback, filename, tab)
  }
  return saveLocal(local, filename, tab)
}

async function saveLocal(url, filename, tab) {
  try {
    return await save(url, filename, tab)
  } finally {
    releaseBlob(url)
  }
}
