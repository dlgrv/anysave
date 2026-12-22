function downloadError(code, message = 'Download unavailable') {
  return Object.assign(new Error(message), { code })
}

async function requestDownload(message) {
  const api = globalThis.browser ?? globalThis.chrome
  let id
  try {
    if (!api?.runtime?.sendMessage) throw new Error('Extension context invalidated')
    id = await api.runtime.sendMessage(message)
  } catch (error) {
    const stale =
      /context invalidated|receiving end does not exist|extension has been unloaded/i.test(
        error?.message,
      )
    throw downloadError(stale ? 'E07' : 'E06', error?.message)
  }
  if (Number.isSafeInteger(id) && id >= 0) return
  throw downloadError(['E03', 'E04', 'E05'].includes(id?.error) ? id.error : 'E06')
}
