import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const [major, minor] = process.versions.node.split('.').map(Number)
if (!(major === 22 && minor >= 13) && major < 24) {
  console.error('Se requiere Node.js 22.13 o superior de la rama 22, o Node.js 24 o posterior.')
  process.exit(1)
}

const hash = createHash('sha256')
for (const path of ['package.json', 'package-lock.json']) {
  hash.update(readFileSync(join(root, path)))
  hash.update('\0')
}
hash.update([process.version, process.platform, process.arch].join('|'))
const signature = hash.digest('hex')
const stamp = join(root, 'node_modules', '.documentos-deps')
const bin = process.platform === 'win32' ? 'vite.cmd' : 'vite'
let ready = false
try {
  ready = readFileSync(stamp, 'utf8') === signature &&
    existsSync(join(root, 'node_modules', '.bin', bin))
} catch { /* Primera instalación o instalación incompleta. */ }

if (ready && !process.argv.includes('--force')) {
  console.log('Dependencias al día.')
  process.exit(0)
}

console.log('Instalando dependencias del proyecto...')
const result = spawnSync('npm ci --include=dev', {
  cwd: root,
  shell: true,
  stdio: 'inherit',
})
if (result.error) console.error(result.error.message)
if (result.status !== 0) {
  console.error('No se pudieron instalar las dependencias. Revisa el error de npm.')
  process.exit(result.status || 1)
}
writeFileSync(stamp, signature)
console.log('Dependencias instaladas correctamente.')
