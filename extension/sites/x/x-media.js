function xAsset(value) {
  if (typeof value !== 'string') return null
  const url = URL.parse(value)
  if (!url || url.username || url.password) return null
  if (url.origin === 'https://pbs.twimg.com') {
    const photo = url.pathname.match(/^\/media\/([\w-]+)(?:\.(jpe?g|png|webp)(?::\w+)?)?$/i)
    const type = url.searchParams.get('format') || photo?.[2]
    if (photo && /^(jpe?g|png|webp)$/i.test(type))
      return { key: photo[1], type: type.toLowerCase() }
  }
  if (url.origin === 'https://video.twimg.com') {
    const video = url.pathname.match(
      /^\/(?:ext_tw_video|amplify_video)\/(\d+)\/(?:pu\/)?vid\/(?:[\w.-]+\/)*[\w-]+\.mp4$/,
    )
    const gif = url.pathname.match(/^\/tweet_video\/([\w-]+)\.mp4$/)
    if (video || gif) return { key: (video || gif)[1], type: 'mp4' }
  }
  return null
}
