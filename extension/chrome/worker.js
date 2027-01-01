importScripts(
  '../shared/media.js',
  '../sites/pinterest/pinterest-media.js',
  '../sites/tiktok/tiktok-media.js',
  '../sites/x/x-media.js',
  '../vendor/mux.js',
  '../background/background.js',
)

async function fetchTrack(url, options) {
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), 25000)
  try {
    const signal = AbortSignal.any([controller.signal, options.signal])
    return await fetch(url, { ...options, signal })
  } finally {
    clearTimeout(deadline)
  }
}

function save(url, filename) {
  return chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false })
}

let opening
async function openDocument() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (contexts.length) return
  await chrome.offscreen.createDocument({
    url: 'chrome/offscreen.html',
    reasons: ['BLOBS'],
    justification: 'Create temporary download URLs for photos and videos assembled in the browser.',
  })
}

async function blobURL(blob, retry = true) {
  opening ??= openDocument().finally(() => {
    opening = undefined
  })
  await opening
  let url
  try {
    url = await chrome.runtime.sendMessage({ target: 'offscreen', blob })
  } catch (error) {
    if (retry && /receiving end does not exist/i.test(error?.message)) return blobURL(blob, false)
    throw error
  }
  if (typeof url !== 'string' || !url.startsWith(`blob:${chrome.runtime.getURL('')}`))
    throw new Error('Invalid download URL')
  return url
}

function releaseBlob(url) {
  chrome.runtime.sendMessage({ target: 'offscreen', release: url }).catch(() => {})
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  download(message, sender).then(respond, () => respond(null))
  return true
})
