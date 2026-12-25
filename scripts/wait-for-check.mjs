import { readFileSync, watch } from 'node:fs'
import { dirname } from 'node:path'

const [file, seconds = '60'] = process.argv.slice(2)
if (!file || !/^\d+$/.test(seconds) || Number(seconds) > 86400 || process.argv.length > 4) {
  console.error('Usage: node scripts/wait-for-check.mjs <exit-file> [seconds 0..86400]')
  process.exit(2)
}

function check() {
  let text
  try {
    text = readFileSync(file, 'utf8').trim()
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  if (!/^\d{1,3}$/.test(text) || Number(text) > 255) {
    console.error('Invalid exit status:', file)
    process.exit(2)
  }
  console.log('Check exited with', text)
  process.exit(Number(text))
}

check()
if (Number(seconds)) {
  watch(dirname(file), check)
  check()
  setInterval(check, 1000)
}
setTimeout(
  () => {
    check()
    console.error('No exit status yet:', file)
    process.exit(124)
  },
  Number(seconds) * 1000,
)
