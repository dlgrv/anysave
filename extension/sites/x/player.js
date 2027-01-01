;(() => {
  function metadata(element) {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'))
      if (!key) continue
      let fiber = node[key]
      for (let i = 0; fiber && i < 40 && fiber.type !== 'article'; i++, fiber = fiber.return) {
        const props = fiber.memoizedProps
        if (!props) continue
        if (element.tagName === 'IMG') {
          if (props.media?.media_url_https) return { photo: props.media.media_url_https }
          continue
        }
        const video = props.media?.video_info || props.video || props
        const variants = Array.isArray(video.variants)
          ? video.variants.slice(0, 32).map(({ url, bitrate }) => ({ url, bitrate }))
          : undefined
        if (props.mediaPermalink) {
          return {
            permalink: props.mediaPermalink,
            progressiveSrc: props.progressiveSrc || props.downloadUrl || props.src,
            variants,
          }
        }
        if (variants) return { variants }
      }
      break
    }
    return {}
  }

  document.addEventListener('anysave:x:read', ({ target }) => {
    if (!(target instanceof HTMLVideoElement || target instanceof HTMLImageElement)) return
    const detail = JSON.stringify(metadata(target))
    target.dispatchEvent(new CustomEvent('anysave:x:media', { detail }))
  })
})()
