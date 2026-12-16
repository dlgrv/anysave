async function track(url) {
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  })
  if (response.status !== 200) throw new Error('Track unavailable')
  return response.blob()
}

async function save(url, filename, tab) {
  return browser.downloads.download({
    url,
    filename,
    incognito: Boolean(tab?.incognito),
    cookieStoreId: tab?.cookieStoreId,
    conflictAction: 'uniquify',
    saveAs: false,
  })
}

async function saveBlob(blob, filename, tab) {
  const local = URL.createObjectURL(blob)
  try {
    return await save(local, filename, tab)
  } finally {
    setTimeout(() => URL.revokeObjectURL(local), 30000)
  }
}

const sites = new Map([
  ['instagram.com', 'Instagram'],
  ['tiktok.com', 'TikTok'],
  ['threads.com', 'Threads'],
  ['threads.net', 'Threads'],
])

browser.runtime.onMessage.addListener(async (message, sender) => {
  const page = URL.parse(sender.url)
  if (
    sender.id !== browser.runtime.id ||
    page?.protocol !== 'https:' ||
    page.username ||
    page.password ||
    page.port
  )
    throw new Error('Invalid origin')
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
    return saveBlob(blob, `${site}-${code}${suffix}.${type}`, tab)
  }
  const extension = mediaType(url)
  if (!extension) throw new Error('Invalid media')
  const filename = `${site}-${code}${suffix}.${extension}`
  if (!audio) return save(url, filename, tab)
  if (extension !== 'mp4' || mediaType(audio) !== 'mp4') throw new Error('Invalid tracks')
  let merged
  try {
    const [videoTrack, audioTrack] = await Promise.all([track(url), track(audio)])
    merged = await muxTracks(videoTrack, audioTrack)
  } catch (error) {
    if (mediaType(fallback) !== 'mp4') throw error
    return save(fallback, filename, tab)
  }
  return saveBlob(merged, filename, tab)
})
