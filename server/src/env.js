// Muat server/.env bila ada (tanpa pustaka tambahan). Hanya mengisi variabel yang BELUM ada di environment,
// jadi nilai dari cPanel / sistem tetap diutamakan. Berguna di hosting yang tidak meneruskan sebagian variabel
// (cPanel melewati variabel dengan nilai tertentu: "set_env_vars.py: skipped ...").
// Modul ini harus di-import paling awal di index.js, sebelum modul lain membaca process.env.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

try {
  const file = fileURLToPath(new URL('../.env', import.meta.url))
  if (existsSync(file)) {
    for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const eq = line.indexOf('=')
      if (eq < 1) continue
      const key = line.slice(0, eq).trim()
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
      let value = line.slice(eq + 1).trim()
      if (/^(".*"|'.*')$/.test(value)) value = value.slice(1, -1)
      if (value !== '' && (process.env[key] === undefined || process.env[key] === '')) process.env[key] = value
    }
  }
} catch (e) {
  console.error('Gagal membaca server/.env:', e.message)
}
