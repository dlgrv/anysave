const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
require('../../extension/vendor/mux.js')

function generate(filter, codec) {
  return execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    filter,
    ...codec,
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    '-f',
    'mp4',
    'pipe:1',
  ])
}

function inspect(input, stream) {
  const json = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      stream,
      '-show_entries',
      'packet=data_hash,pts_time:stream=codec_name,width,height',
      '-show_data_hash',
      'sha256',
      '-of',
      'json',
      'pipe:0',
    ],
    { input },
  )
  return JSON.parse(json)
}

const video = generate('testsrc2=size=320x180:rate=25:duration=2', ['-c:v', 'libx264', '-g', '10'])
const audio = generate('sine=frequency=880:duration=2', ['-c:a', 'aac'])

test('remuxes fragmented MP4 with identical video and audio packets in presentation time', async () => {
  const result = await globalThis.muxTracks(new Blob([video]), new Blob([audio]))
  assert.equal(result?.type, 'video/mp4')
  const merged = Buffer.from(await result.arrayBuffer())
  for (const [stream, source] of [
    ['v', video],
    ['a', audio],
  ]) {
    const before = inspect(source, stream)
    const after = inspect(merged, stream)
    assert.deepEqual(after.streams, before.streams)
    assert.equal(after.packets.length, before.packets.length)
    for (const [i, packet] of after.packets.entries()) {
      assert.equal(packet.data_hash, before.packets[i].data_hash)
      assert.ok(Math.abs(Number(packet.pts_time) - Number(before.packets[i].pts_time)) < 0.001)
    }
  }
})

test('rejects a missing audio track and a non-MP4 response rather than returning a silent clip', async () => {
  for (const bytes of [video, 'not a media file']) {
    await assert.rejects(async () => globalThis.muxTracks(new Blob([video]), new Blob([bytes])))
  }
})
