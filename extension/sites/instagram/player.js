;(() => {
  function id(value) {
    if (Number.isSafeInteger(value)) value = String(value)
    return typeof value === 'string' && value.match(/^(?:POLARIS_)?(\d{1,24})(?:_\d+)?$/)?.[1]
  }

  function asset(value, video) {
    if (typeof value !== 'string' || value.length > 16384 || !URL.canParse(value)) return null
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    if (!/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) return null
    const pattern = video ? /\.mp4$/i : /\.(jpe?g|webp|png|avif)$/i
    return pattern.test(url.pathname) ? value : null
  }

  function variants(list, video) {
    if (!Array.isArray(list)) return []
    const result = []
    for (const entry of list.slice(0, 32)) {
      const url = asset(
        entry?.url || entry?.src || entry?.progressive_url || entry?.progressiveUrl,
        video,
      )
      if (!url) continue
      const file = entry.src ? { src: url } : { url }
      for (const key of [
        'width',
        'height',
        'config_width',
        'config_height',
        'bitrate',
        'bandwidth',
        'bit_rate',
      ]) {
        const value = entry[key]
        if (Number.isFinite(value) && value > 0) file[key] = value
      }
      result.push(file)
    }
    return result
  }

  function record(item, video, close, player) {
    const data = {}
    const candidates = variants(item.image_versions2?.candidates, false)
    if (candidates.length) data.image_versions2 = { candidates }
    const display = variants(item.display_resources, false)
    if (display.length) data.display_resources = display
    const poster = asset(item.display_url || item.poster, false)
    if (poster) data.display_url = poster
    const cover = Object.keys(data).length > 0
    if (video) {
      const delivery = item.videoDeliveryResponseResult || item.video_delivery_response_result
      const versions = variants(item.video_versions, true)
      versions.push(...variants(delivery?.progressive_urls || delivery?.progressiveUrls, true))
      if (versions.length) data.video_versions = versions
      const resources = variants(item.video_resources, true)
      if (resources.length) data.video_resources = resources
      const url = asset(item.video_url || item.progressiveSrc || (player && item.src), true)
      if (url) data.video_url = url
      const xml =
        item.video_dash_manifest ||
        item.dash_info?.video_dash_manifest ||
        item.dashManifest ||
        item.videoDashManifest ||
        delivery?.dash_manifests?.[0]?.manifest_xml ||
        delivery?.dashManifests?.[0]?.manifestXml ||
        delivery?.dash_manifest ||
        delivery?.dashManifest
      if (typeof xml === 'string' && xml.length <= 524288 && /<MPD\b/.test(xml))
        data.video_dash_manifest = xml
      if (!versions.length && !resources.length && !url && !data.video_dash_manifest) return null
      const audio = item.has_audio ?? item.hasAudio ?? item.dash_info?.has_audio
      if (typeof audio === 'boolean') data.has_audio = audio
    } else if (!cover) return null
    for (const key of ['original_width', 'original_height']) {
      if (Number.isFinite(item[key]) && item[key] > 0) data[key] = item[key]
    }
    const pk = id(item.pk)
    const mediaId = id(item.id) || id(item.mediaId)
    if (pk) data.pk = pk
    if (mediaId) data.id = mediaId
    const username = item.user?.username || item.owner?.username
    if (typeof username === 'string' && /^[\w.]{1,30}$/.test(username)) data.user = { username }
    const anonymous = [item.pk, item.id, item.mediaId].every(
      (value) => value === undefined || value === null,
    )
    if (video && close && !cover && (pk || mediaId || (player && anonymous))) data.fromPlayer = true
    return data
  }

  function current(fiber) {
    if (!fiber.alternate) return fiber
    let root = fiber
    for (let i = 0; root.return && i < 256; i++) root = root.return
    return root.alternate && root.stateNode?.current === root.alternate ? fiber.alternate : fiber
  }

  function metadata(target) {
    const video = target instanceof HTMLVideoElement
    const seen = new Set()
    function read(item, close, player = close, depth = 0) {
      if (
        !item ||
        typeof item !== 'object' ||
        Array.isArray(item) ||
        seen.has(item) ||
        seen.size >= 96
      )
        return null
      seen.add(item)
      const own = record(item, video, close, player)
      if (own?.pk || own?.id) return own
      if (depth < 4) {
        for (const key of [
          'activeItem',
          'currentItem',
          'reelItem',
          'storyItem',
          'story',
          'media',
          'item',
          'video',
          'videoData',
          'playerProps',
        ]) {
          const data = read(
            item[key],
            close,
            player && ['video', 'videoData', 'playerProps'].includes(key),
            depth + 1,
          )
          if (data) return data
        }
      }
      return own
    }
    let preview
    function readPlayer(props, close) {
      const data = read(props, close)
      if (!data) return null
      if (
        data.fromPlayer &&
        data.video_url &&
        data.video_url === props.src &&
        data.video_url === (target.currentSrc || target.src) &&
        !data.pk &&
        !data.id &&
        !data.user &&
        !data.video_versions &&
        !data.video_resources &&
        !data.video_dash_manifest
      ) {
        preview = data
        return null
      }
      if (!preview) return data
      const matches = (file) => (file.url || file.src) === preview.video_url
      return data.video_versions?.some(matches) || data.video_resources?.some(matches)
        ? data
        : preview
    }
    let node = target
    for (let n = 0; node && node !== document.body && n < 6; n++, node = node.parentElement) {
      const keys = Object.keys(node)
      const props = keys.find((key) => key.startsWith('__reactProps$'))
      const key = keys.find((name) => name.startsWith('__reactFiber$'))
      if (props) {
        const data = readPlayer(node[props], n === 0)
        if (data) return [data]
      }
      if (!key) continue
      let fiber = current(node[key])
      for (let i = 0; fiber && i < 32; i++, fiber = fiber.return) {
        const data = readPlayer(fiber.memoizedProps, n <= 1 && i < 8)
        if (data) return [data]
      }
      break
    }
    return preview ? [preview] : []
  }

  document.addEventListener('anysave:ig:read', ({ target }) => {
    if (!location.pathname.startsWith('/stories/')) return
    if (!(target instanceof HTMLVideoElement || target instanceof HTMLImageElement)) return
    let detail
    try {
      detail = JSON.stringify(metadata(target))
    } catch {
      detail = '[]'
    }
    target.dispatchEvent(new CustomEvent('anysave:ig:media', { detail }))
  })
})()
