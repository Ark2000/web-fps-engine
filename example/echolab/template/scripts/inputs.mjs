import { HZ, SIGNAL, NOTES, PIN } from '../src/profile.js'
export { HZ, NOTES, PIN }
export async function tuneKeys(press) {
  const tenths = Math.round((HZ - SIGNAL.start) * 10)
  const k = tenths >= 0 ? 'ArrowRight' : 'ArrowLeft'
  for (let i = 0; i < Math.floor(Math.abs(tenths) / 10); i++) await press('Shift+' + k)
  for (let i = 0; i < Math.abs(tenths) % 10; i++) await press(k)
}
export const playbackTime = NOTES.length * 0.63 + 0.62
export const wrongCode = String((Number(PIN) + 3) % 1000).padStart(3, '0')
