// Runs each test file in its own Bun process.
// Bun shares mock.module() registrations across files in one run, so a module that one file
// mocks (for example src/lib/session.ts) would replace the real module in another file.
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const directory = fileURLToPath(new URL('.', import.meta.url))
const files = readdirSync(directory).filter(name => name.endsWith('.test.mjs')).sort()

let failed = 0
for (const name of files) {
  const { exitCode } = Bun.spawnSync([process.execPath, 'test', `./tests/${name}`], { stdio: ['inherit', 'inherit', 'inherit'] })
  if (exitCode !== 0) failed++
}

console.log(`\n${files.length - failed} of ${files.length} test files passed`)
process.exit(failed === 0 ? 0 : 1)
