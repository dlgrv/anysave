import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

await build({
  entryPoints: ['mux.mjs'],
  outfile: '../extension/vendor/mux.js',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'firefox140',
  minify: true,
  legalComments: 'none',
})

const root = 'node_modules/mediabunny'
const { version, author } = JSON.parse(await readFile(`${root}/package.json`, 'utf8'))
const license = await readFile(`${root}/LICENSE`, 'utf8')
const source = `https://registry.npmjs.org/mediabunny/-/mediabunny-${version}.tgz`
await writeFile(
  '../extension/vendor/MUX-LICENSE.txt',
  `Mediabunny ${version} by ${author}\nOriginal source: ${source}\n\n${license}`,
)
