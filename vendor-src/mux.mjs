import {
  BlobSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
} from 'mediabunny'

async function copyTrack(track, source) {
  const decoderConfig = await track.getDecoderConfig()
  if (!decoderConfig) throw new Error('Missing MP4 decoder configuration')
  let first = true
  for await (const packet of new EncodedPacketSink(track).packets()) {
    await source.add(packet, first ? { decoderConfig } : undefined)
    first = false
  }
  if (first) throw new Error('Empty MP4 track')
  source.close()
}

globalThis.muxTracks = async function muxTracks(videoBlob, audioBlob) {
  const video = new Input({ source: new BlobSource(videoBlob), formats: [MP4] })
  const audio = new Input({ source: new BlobSource(audioBlob), formats: [MP4] })
  try {
    const [v, a] = await Promise.all([video.getPrimaryVideoTrack(), audio.getPrimaryAudioTrack()])
    if (!v || !a) throw new Error('Missing video or audio track')
    const videoSource = new EncodedVideoPacketSource(await v.getCodec())
    const audioSource = new EncodedAudioPacketSource(await a.getCodec())
    const output = new Output({ target: new BufferTarget(), format: new Mp4OutputFormat() })
    output.addVideoTrack(videoSource)
    output.addAudioTrack(audioSource)
    await output.start()
    await Promise.all([copyTrack(v, videoSource), copyTrack(a, audioSource)])
    await output.finalize()
    return new Blob([output.target.buffer], { type: 'video/mp4' })
  } finally {
    video.dispose()
    audio.dispose()
  }
}
