import { pool } from './db.js'
import { TOTAL_STOCK } from './stock.js'

// Notifikasi dalam aplikasi + (opsional) Discord. Set DISCORD_WEBHOOK_URL untuk mengaktifkan Discord.
const DISCORD_URL = process.env.DISCORD_WEBHOOK_URL ?? ''
// Log absensi dikirim ke channel sendiri (bukan ke DISCORD_WEBHOOK_URL). Kosong = log absensi tidak dikirim.
const ATTENDANCE_URL = process.env.ATTENDANCE_DISCORD_WEBHOOK_URL ?? ''
const APP_URL = process.env.APP_URL ?? ''

async function staffIds(db, exceptId) {
  const [rows] = await db.query(
    `SELECT id FROM users WHERE active = 1 AND role IN ('admin', 'staff') AND id <> ?`,
    [exceptId ?? 0],
  )
  return rows.map((r) => r.id)
}

// Tampilan pesan Discord per jenis notifikasi: ikon di judul dan warna garis embed.
const STYLE = {
  order_new: { icon: '🛒', color: 0xe8803f },
  request_new: { icon: '📦', color: 0x3b82f6 },
  request_reported: { icon: '📝', color: 0xf59e0b },
  low_stock: { icon: '⚠️', color: 0xef4444 },
  account_request: { icon: '👤', color: 0x8b5cf6 },
  attendance_present: { icon: '✅', color: 0x10b981 },
  attendance_excused: { icon: '📝', color: 0xf59e0b },
  attendance_staff: { icon: '🛠️', color: 0x3b82f6 },
  attendance_clear: { icon: '🗑️', color: 0x64748b },
}
const DEFAULT_STYLE = { icon: '🔔', color: 0x64748b }

export const formatUsd = (n) => `$${Number(n).toLocaleString('en-US')}`

/** Ringkas daftar barang untuk satu kolom embed: "SMG ×2, Box Ammo 9MM ×5 … dan 3 lainnya". */
export function summarizeItems(entries, max = 6) {
  const shown = entries.slice(0, max).map((e) => `${e.name} ×${e.qty}`)
  const rest = entries.length - shown.length
  return shown.join('\n') + (rest > 0 ? `\n… dan ${rest} lainnya` : '')
}

/**
 * Kirim embed ke Discord. payload: { kind, title, body?, description?, link?, fields?: [{ name, value, inline? }] }.
 * `db` boleh koneksi transaksi (kirim setelah commit) atau null/pool (kirim langsung).
 * Nama/teks dari pengguna ikut dikirim, jadi allowed_mentions dikosongkan agar @everyone/@role tidak aktif.
 */
export function sendDiscord(db, payload) {
  deliver(DISCORD_URL, 'DTF Inventory', db, payload)
}

/** Log absensi ke channel absensi (ATTENDANCE_DISCORD_WEBHOOK_URL). Bentuk payload sama dengan sendDiscord. */
export function sendAttendanceDiscord(db, payload, opts) {
  deliver(ATTENDANCE_URL, 'DTF Inventory · Absensi', db, payload, true, opts)
}

/** Hapus satu pesan log absensi yang pernah dikirim (id dari Discord). Dikirim setelah commit bila `db` transaksi. */
export function removeAttendanceMessage(db, messageId) {
  if (!ATTENDANCE_URL || !messageId) return
  const run = () => deleteMessage(messageId)
  if (db?.afterCommit) db.afterCommit(run)
  else void run()
}

async function deleteMessage(messageId) {
  try {
    const res = await fetch(`${ATTENDANCE_URL}/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' })
    // 404 = pesan sudah dihapus manual: tidak apa-apa.
    if (!res.ok && res.status !== 404) console.error(`Discord: gagal menghapus pesan lama, HTTP ${res.status}`)
  } catch (e) {
    console.error('Discord: gagal menghapus pesan lama:', e.message)
  }
}

/**
 * Admin: kirim satu pesan uji ke webhook absensi dan laporkan hasilnya (terbaca atau tidak, ditolak atau tidak).
 * Tidak pernah mengembalikan URL webhook-nya.
 */
export async function testAttendanceDiscord(byName) {
  if (!ATTENDANCE_URL) return { configured: false, ok: false, detail: 'ATTENDANCE_DISCORD_WEBHOOK_URL kosong / tidak terbaca oleh server.' }
  try {
    const res = await fetch(ATTENDANCE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [
          {
            title: '✅ TES: log absensi DTF Inventory berfungsi',
            description: `Pesan uji dari tombol "Tes log Discord" (oleh ${byName}). Abaikan, boleh dihapus.`,
            color: 0x10b981,
            footer: { text: 'DTF Inventory · Absensi' },
            timestamp: new Date().toISOString(),
          },
        ],
        allowed_mentions: { parse: [] },
      }),
    })
    if (res.ok) return { configured: true, ok: true, detail: 'Terkirim. Cek channel Discord absensi.' }
    return { configured: true, ok: false, status: res.status, detail: `Discord menolak (HTTP ${res.status}). ${res.status === 404 || res.status === 401 ? 'Webhook dihapus atau URL salah.' : ''}`.trim() }
  } catch (e) {
    return { configured: true, ok: false, detail: `Server tidak bisa menghubungi Discord: ${e.message}` }
  }
}

// Hari (WIB) terakhir yang sudah diberi pemisah di channel absensi. Disimpan di memori:
// setelah server restart, pemisah hari itu bisa muncul sekali lagi (tidak berbahaya).
let lastDividerDay = ''
const wibDayNow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())

/** Pesan pembatas hari: dikirim sebelum log pertama pada hari baru supaya channel mudah dibaca. */
function dayDivider(footerText) {
  const label = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(new Date())
  return {
    title: `📅 ${label}`,
    description: '━━━━━━━━━━━━━━━━━━━━\nAbsensi hari ini dimulai di bawah garis ini.',
    color: 0x64748b,
    footer: { text: footerText },
  }
}

// opts (khusus absensi): { replace: id pesan lama yang dihapus lebih dulu, save: async (id) => ... dipanggil dengan id pesan baru }.
function deliver(url, footerText, db, { kind, title, body, description, link, fields, image }, withDayDivider = false, opts = {}) {
  if (!url) return
  const style = STYLE[kind] ?? DEFAULT_STYLE
  const embed = {
    title: `${style.icon} ${title}`.slice(0, 250),
    color: style.color,
    footer: { text: footerText },
    timestamp: new Date().toISOString(),
  }
  // Deskripsi hanya bila diberikan eksplisit, atau bila tidak ada kolom (supaya isi kolom tidak diulang di deskripsi).
  const text = description ?? (fields?.length ? undefined : body)
  if (text) embed.description = text.slice(0, 1500)
  if (fields?.length)
    embed.fields = fields.slice(0, 10).map((f) => ({
      name: String(f.name).slice(0, 200),
      value: String(f.value || '—').slice(0, 1000),
      inline: !!f.inline,
    }))
  // Judul bisa diklik bila APP_URL diisi (mis. https://dtf-inventory.aftlah.my.id).
  if (APP_URL && link) embed.url = APP_URL.replace(/\/+$/, '') + link

  const post = async (e, img) => {
    const payload = { embeds: [e], allowed_mentions: { parse: [] } }
    let res
    if (img) {
      // Foto (Buffer JPEG) dilampirkan dan ditampilkan di dalam embed lewat attachment://.
      e.image = { url: 'attachment://absen.jpg' }
      const form = new FormData()
      form.append('payload_json', JSON.stringify(payload))
      form.append('files[0]', new Blob([img], { type: 'image/jpeg' }), 'absen.jpg')
      res = await fetch(`${url}?wait=true`, { method: 'POST', body: form })
    } else {
      res = await fetch(`${url}?wait=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    }
    // Discord menolak (webhook dihapus/salah = 401/404, terlalu sering = 429) tidak melempar error; catat supaya terlihat di log.
    if (!res.ok) {
      console.error(`Discord: ditolak HTTP ${res.status} (${footerText}) ${(await res.text().catch(() => '')).slice(0, 200)}`)
      return null
    }
    // ?wait=true membuat Discord mengembalikan pesan yang dibuat; id-nya dipakai untuk menghapusnya nanti.
    return (await res.json().catch(() => null))?.id ?? null
  }
  const run = async () => {
    try {
      if (withDayDivider) {
        const today = wibDayNow()
        if (today !== lastDividerDay) {
          lastDividerDay = today
          await post(dayDivider(footerText)) // tunggu, agar urutan di channel: pemisah dulu, baru log
        }
      }
      if (opts.replace) await deleteMessage(opts.replace) // pesan lama untuk catatan yang sama dihapus, agar channel tidak penuh
      const id = await post(embed, image)
      if (id && opts.save) await opts.save(id)
    } catch (e) {
      console.error('Discord:', e.message)
    }
  }
  // Dalam transaksi, kirim hanya bila transaksi berhasil di-commit.
  if (db?.afterCommit) db.afterCommit(run)
  else void run()
}

/** Kirim ke satu atau beberapa pengguna tertentu (mis. pemilik pesanan). */
export async function notifyUsers(db = pool, userIds, { kind, title, body, link, ref }) {
  const ids = [...new Set(userIds)].filter(Boolean)
  if (!ids.length) return
  await db.query('INSERT INTO notifications (user_id, kind, title, body, link, ref) VALUES ?', [
    ids.map((id) => [id, kind, title.slice(0, 150), body?.slice(0, 500) ?? null, link ?? null, ref ?? null]),
  ])
}

/** Kirim ke semua admin/staff aktif kecuali pelaku sendiri. */
export async function notifyStaff(db = pool, actor, payload, { discord = false } = {}) {
  await notifyUsers(db, await staffIds(db, actor?.id), payload)
  if (discord) sendDiscord(db, payload)
}

/**
 * Setelah stok berkurang: beri tahu staff bila barang sudah di bawah/sama dengan stok minimum.
 * Tidak mengirim ulang selama notifikasi stok menipis barang itu belum dibaca.
 */
export async function notifyLowStock(db = pool, itemIds) {
  const ids = [...new Set(itemIds)]
  if (!ids.length) return
  const [items] = await db.query(
    `SELECT i.id, i.name, i.unit, i.min_stock, ${TOTAL_STOCK} AS qty
       FROM items i WHERE i.id IN (?) AND i.deleted_at IS NULL AND i.min_stock > 0`,
    [ids],
  )
  for (const item of items) {
    if (Number(item.qty) > item.min_stock) continue
    const ref = `item:${item.id}`
    const [open] = await db.query(
      `SELECT 1 FROM notifications WHERE kind = 'low_stock' AND ref = ? AND read_at IS NULL LIMIT 1`,
      [ref],
    )
    if (open.length) continue
    await notifyStaff(
      db,
      null,
      {
        kind: 'low_stock',
        title: `Stok menipis: ${item.name}`,
        body: `Sisa ${Number(item.qty)} ${item.unit} (minimum ${item.min_stock})`,
        link: '/stock',
        ref,
        fields: [
          { name: 'Barang', value: item.name, inline: true },
          { name: 'Sisa', value: `${Number(item.qty)} ${item.unit}`, inline: true },
          { name: 'Minimum', value: String(item.min_stock), inline: true },
        ],
      },
      { discord: true },
    )
  }
}
