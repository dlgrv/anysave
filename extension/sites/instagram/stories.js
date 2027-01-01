function extraKind(media) {
  const path = location.pathname
  if (/^\/stories\/[\w.]+(?:\/\d+)?\/?$/.test(path)) {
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
  if (
    asset.protocol !== 'https:' ||
    asset.username ||
    asset.password ||
    asset.port ||
    !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(asset.hostname)
  )
    return null
  return asset.pathname === '/' ? null : asset.pathname
}

function storyIdentity(media) {
  const [, , owner, id = ''] = location.pathname.split('/')
  const poster = storyAsset(media.poster) || media.poster || ''
  return { owner: owner.toLowerCase(), id, poster, source: media.currentSrc || media.src || '' }
}

function storyJSON(key, value, context) {
  if ((key === 'pk' || key === 'id') && typeof value === 'number' && !Number.isSafeInteger(value))
    return context?.source
  return value
}

function playerRecords(media) {
  if (!media.dispatchEvent) return []
  let result = []
  function receive(event) {
    if (typeof event.detail !== 'string' || event.detail.length > 1000000) return
    try {
      const data = JSON.parse(event.detail, storyJSON)
      if (Array.isArray(data)) result = data.slice(0, 32)
    } catch {
      return
    }
  }
  media.addEventListener('anysave:ig:media', receive, { once: true })
  try {
    media.dispatchEvent(new Event('anysave:ig:read', { bubbles: true }))
  } finally {
    media.removeEventListener('anysave:ig:media', receive)
  }
  return result
}

function storyPaths(url, ...lists) {
  const paths = [url]
  for (const list of lists) {
    if (Array.isArray(list)) for (const entry of list) paths.push(entry?.url || entry?.src)
  }
  return paths.map(storyAsset).filter(Boolean)
}

function selectStory(records, media, owner, id) {
  const video = media.tagName === 'VIDEO'
  const source = storyAsset(media.currentSrc || media.src)
  const photo = video ? storyAsset(media.poster) : source
  const exact = [],
    matches = [],
    bound = []
  let conflict = false
  function consider(item, player) {
    if (!item || typeof item !== 'object') return
    const images = storyPaths(
      item.display_url,
      item.image_versions2?.candidates,
      item.display_resources,
    )
    const videos = storyPaths(item.video_url, item.video_versions, item.video_resources)
    const dash = item.video_dash_manifest || item.dash_info?.video_dash_manifest
    if (video ? !videos.length && !dash : !images.length) return
    const ids = [item.pk, item.id]
      .map((value) => String(value).match(/^(?:POLARIS_)?(\d+)(?:_\d+)?$/)?.[1])
      .filter(Boolean)
    const username = item.user?.username ?? item.owner?.username ?? item.username
    const wrongOwner =
      owner !== 'highlights' && typeof username === 'string' && username.toLowerCase() !== owner
    const sameID = id && ids.includes(id)
    const sameSource = video && source && videos.includes(source)
    const samePhoto = photo && images.includes(photo)
    const attached = player && item.fromPlayer === true && (!id || !ids.length)
    if (wrongOwner || (id && ids.some((value) => value !== id))) {
      if (sameID || sameSource || samePhoto || player) conflict = true
      return
    }
    if (
      !sameSource &&
      ((photo && images.length && !samePhoto) || (video && source && videos.length))
    ) {
      if (sameID || attached) conflict = true
      return
    }
    if (sameID) exact.push(item)
    else if (sameSource || samePhoto) matches.push({ item, id: ids[0] })
    else if (attached) bound.push({ item, ids })
  }
  for (const item of records) consider(item, false)
  for (const item of playerRecords(media)) consider(item, true)
  if (exact.length && !conflict) return { items: exact }
  const keys = new Set(matches.map((match) => match.id || match.item))
  const matchedID = matches[0]?.id
  if (matchedID && bound.some(({ ids }) => ids.some((value) => value !== matchedID)))
    conflict = true
  if (conflict || keys.size > 1 || (!matches.length && bound.length > 1))
    return { items: [], ambiguous: true }
  return { items: (matches.length ? matches : bound).map((match) => match.item) }
}

function extraTarget(media, cache = new WeakMap(), doc = document) {
  const type = extraKind(media)
  if (!type) return null
  const avatar = type === 'avatar'
  const username = location.pathname.split('/')[1].toLowerCase()
  const identity = avatar ? null : storyIdentity(media)
  const id = identity?.owner === 'highlights' ? '' : identity?.id
  const assets = [media.currentSrc || media.src, media.poster].map(storyAsset).filter(Boolean)
  const needles = avatar
    ? ['username']
    : [id, ...assets.map((path) => path.split('/').pop())].filter(Boolean)
  const records = []
  function collect(item) {
    if (!item || typeof item !== 'object') return
    if (
      avatar
        ? typeof item.username === 'string' && item.username.toLowerCase() === username
        : item.image_versions2 ||
          item.display_url ||
          item.display_resources ||
          item.video_versions ||
          item.video_url ||
          item.video_resources ||
          item.video_dash_manifest ||
          item.dash_info?.video_dash_manifest
    )
      records.push(item)
    for (const child of Object.values(item)) collect(child)
  }
  for (const script of doc.querySelectorAll('script[type="application/json"]')) {
    const text = script.textContent
    if (!needles.some((needle) => text.includes(needle))) continue
    const saved = cache.get(script)
    if (saved?.text === text) {
      records.push(...saved.items)
      continue
    }
    const start = records.length
    try {
      collect(JSON.parse(text, storyJSON))
    } catch {
      continue
    }
    cache.set(script, { text, items: records.slice(start) })
  }
  const code = avatar ? `avatar-${username.replaceAll('.', '_')}` : `story-${id || Date.now()}`
  const kind = media.tagName === 'VIDEO' ? 'video' : 'photo'
  const selection = avatar ? { items: records } : selectStory(records, media, identity.owner, id)
  return { type, code, kind, ...selection }
}
