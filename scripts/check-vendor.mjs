import { execSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const root = join(import.meta.dirname, '..')
const temp = mkdtempSync(join(tmpdir(), 'anysave-vendor-'))

try {
  const cwd = join(temp, 'vendor-src')
  cpSync(join(root, 'vendor-src'), cwd, {
    recursive: true,
    filter: (path) => basename(path) !== 'node_modules',
  })
  const options = { cwd, stdio: 'inherit', env: { ...process.env, TMPDIR: temp } }
  execSync('npm ci --ignore-scripts --no-audit --no-fund', options)
  execSync('npm run build', options)

  for (const file of ['mux.js', 'MUX-LICENSE.txt']) {
    const path = `extension/vendor/${file}`
    if (!readFileSync(join(root, path)).equals(readFileSync(join(temp, path)))) {
      process.stderr.write(`${path} differs from the vendor-src build\n`)
      process.exitCode = 1
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
