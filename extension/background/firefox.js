const fetchTrack = fetch

function save(url, filename, tab) {
  return browser.downloads.download({
    url,
    filename,
    incognito: Boolean(tab?.incognito),
    cookieStoreId: tab?.cookieStoreId,
    conflictAction: 'uniquify',
    saveAs: false,
  })
}

function blobURL(blob) {
  return URL.createObjectURL(blob)
}

function releaseBlob(url) {
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

browser.runtime.onMessage.addListener(download)
