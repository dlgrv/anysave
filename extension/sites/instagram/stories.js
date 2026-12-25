function extraKind(media) {
  const path = location.pathname
  if (/^\/stories\/[\w.]+\/(?:\d+\/?)?$/.test(path)) {
    const { left, width, height } = media.getBoundingClientRect()
    const centered = left <= innerWidth / 2 && left + width >= innerWidth / 2
    return centered && width >= 160 && height >= 220 ? 'story' : null
  }
  if (!/^\/[\w.]+(?:\/(?:reels|tagged))?\/?$/.test(path)) return null
  if (media.tagName !== 'IMG' || !media.closest('main header')) return null
  const { width, height } = media.getBoundingClientRect()
  return width >= 72 && Math.abs(width - height) <= 2 && /-19\//.test(media.currentSrc || media.src)
    ? 'avatar'
    : null
}

function storyAsset(url) {
  if (typeof url !== 'string' || !URL.canParse(url)) return null
  const asset = new URL(url)
  if (asset.protocol !== 'https:' || !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(asset.hostname))
    return null
  return asset.pathname.split('/').pop()
}

function storyMatches(item, id, assets) {
  if (!(
    item.image_versions2 ||
    item.display_url ||
    item.display_resources ||
    item.video_versions ||
    item.video_url ||
    item.video_resources ||
    item.video_dash_manifest
  ))
    return false
  if (id)
    return [item.pk, item.id].some(
      (value) =>
        String(value)
          .replace(/^POLARIS_/, '')
          .split('_')[0] === id,
    )
  if (!assets.length) return false
  const variants = [
    item.image_versions2?.candidates,
    item.display_resources,
    item.video_versions,
    item.video_resources,
  ]
  const matches = (url) => assets.includes(storyAsset(url))
  return (
    matches(item.display_url) ||
    matches(item.video_url) ||
    variants.some(
      (list) => Array.isArray(list) && list.some((entry) => matches(entry?.url || entry?.src)),
    )
  )
}

function extraTarget(media) {
  const type = extraKind(media)
  if (!type) return null
  const [, account, owner, key] = location.pathname.split('/')
  const avatar = type === 'avatar'
  const username = account.toLowerCase()
  const id = !avatar && owner !== 'highlights' && key
  const assets = [media.currentSrc || media.src, media.poster].map(storyAsset).filter(Boolean)
  const items = []
  function collect(item) {
    if (!item || typeof item !== 'object') return
    if (
      avatar
        ? typeof item.username === 'string' && item.username.toLowerCase() === username
        : storyMatches(item, id, assets)
    )
      items.push(item)
    for (const child of Object.values(item)) collect(child)
  }
  for (const script of document.querySelectorAll('script[type="application/json"]')) {
    const text = script.textContent
    if (
      avatar
        ? !text.includes('username')
        : id
          ? !text.includes(id)
          : !assets.some((name) => text.includes(name))
    )
      continue
    let data
    try {
      data = JSON.parse(text)
    } catch {
      continue
    }
    collect(data)
  }
  const code = avatar ? `avatar-${username.replaceAll('.', '_')}` : `story-${id || Date.now()}`
  const kind = media.tagName === 'VIDEO' ? 'video' : 'photo'
  return { type, code, kind, items }
}
