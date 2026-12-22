const pending = new Map()

function expire(url, delay) {
  clearTimeout(pending.get(url))
  pending.set(
    url,
    setTimeout(() => {
      URL.revokeObjectURL(url)
      pending.delete(url)
      if (!pending.size) window.close()
    }, delay),
  )
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab || message?.target !== 'offscreen') return
  if (message.blob instanceof Blob) {
    const url = URL.createObjectURL(message.blob)
    expire(url, 300000)
    respond(url)
  } else if (pending.has(message.release)) {
    expire(message.release, 30000)
    respond(true)
  }
})
