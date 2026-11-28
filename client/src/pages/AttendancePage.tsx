import { useState } from 'react'
import { Camera, CalendarPlus, CheckCircle2, ChevronLeft, ChevronRight, Circle, Clock, Loader2, Search, Trash2, Check } from 'lucide-react'
import {
  EmptyState,
  ErrorState,
  FilterTabs,
  LoadingState,
  PageHeader,
  PageStack,
  ToneBadge,
} from '@/components/common'
import {
  CheckInDialogs,
  DayGrid,
  DayStrip,
  IzinDialog,
  PhotoThumb,
  statusLabel,
  statusTone,
  useCheckIn,
} from '@/components/attendance'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { api } from '@/lib/api'
import { formatClock, formatDayLong, formatDayShort, formatNumber, formatWeekday, shiftDay } from '@/lib/format'
import type { AttendanceDay, AttendanceDays, AttendancePerson, AttendanceStatus, MyAttendance } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { cn } from '@/lib/utils'

/* ---------- Bagian yang dipakai tampilan "Absen saya" dan tampilan fokus ---------- */

function StatTiles({ summary, className }: { summary: MyAttendance['summary']; className: string }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className={className}>
        <p className="text-xs text-muted-foreground">Tingkat kehadiran</p>
        <p className="text-2xl font-bold tabular-nums">{summary.percent === null ? '—' : `${summary.percent}%`}</p>
      </div>
      <div className={className}>
        <p className="text-xs text-muted-foreground">Hadir</p>
        <p className="text-2xl font-bold text-emerald-300 tabular-nums">{summary.present}</p>
      </div>
      <div className={className}>
        <p className="text-xs text-muted-foreground">Izin</p>
        <p className="text-2xl font-bold text-amber-300 tabular-nums">{summary.excused}</p>
      </div>
      <div className={className}>
        <p className="text-xs text-muted-foreground">Tidak hadir</p>
        <p className={cn('text-2xl font-bold tabular-nums', summary.absent > 0 && 'text-destructive')}>{summary.absent}</p>
      </div>
    </div>
  )
}

/** Catatan terbaru: hanya hari yang punya status (hadir, izin, tidak hadir), dengan foto absennya bila ada. */
function RecordsList({ days }: { days: MyAttendance['days'] }) {
  const [showAll, setShowAll] = useState(false)
  const recorded = days.filter((d) => d.status !== null)
  const listed = showAll ? recorded : recorded.slice(0, 6)
  return (
    <div className="min-w-0">
      <p className="mb-2 text-xs font-semibold text-muted-foreground">Catatan terbaru</p>
      {recorded.length === 0 ? (
        <p className="rounded-lg bg-muted/20 px-3 py-8 text-center text-sm text-muted-foreground">Belum ada catatan kehadiran</p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
          {listed.map((d) => (
            <li key={d.day} className="flex items-center gap-3 px-3 py-2 text-sm">
              {d.has_photo && d.id ? <PhotoThumb id={d.id} title={formatDayLong(d.day)} subtitle="Foto absenmu" className="size-9" /> : null}
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{formatDayLong(d.day)}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {d.note ? `${d.note} · ` : ''}
                  {d.status === 'present' && d.at ? `${formatClock(d.at)} WIB` : ''}
                  {d.by_staff ? ' · dicatat staff' : ''}
                </span>
              </span>
              {d.status ? <ToneBadge tone={statusTone[d.status]}>{statusLabel[d.status]}</ToneBadge> : null}
            </li>
          ))}
        </ul>
      )}
      {recorded.length > 6 ? (
        <Button size="sm" variant="ghost" className="mt-1" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${recorded.length})`}
        </Button>
      ) : null}
    </div>
  )
}

function UpcomingCard({ upcoming }: { upcoming: MyAttendance['upcoming'] }) {
  if (upcoming.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Izin terjadwal</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border/60">
          {upcoming.map((u) => (
            <li key={u.day} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0">
                <span className="block font-medium">{formatDayLong(u.day)}</span>
                {u.note ? <span className="block truncate text-xs text-muted-foreground">{u.note}</span> : null}
              </span>
              <ToneBadge tone="warn">Izin</ToneBadge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

/* ---------- Absen saya ---------- */

function MyAttendanceView() {
  const { data, error, loading, reload } = useAsync(() => api<MyAttendance>('/attendance/me'), [])
  const ctl = useCheckIn(reload)

  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <LoadingState />
  const { today, summary, days, upcoming } = data
  const mine = today.mine

  const hero = mine
    ? mine.status === 'present'
      ? { Icon: CheckCircle2, tone: 'bg-emerald-500/15 text-emerald-300', title: 'Kamu sudah masuk kota hari ini' }
      : { Icon: Clock, tone: 'bg-amber-500/15 text-amber-300', title: 'Kamu izin hari ini' }
    : { Icon: Circle, tone: 'bg-muted/60 text-muted-foreground', title: 'Kamu belum absen hari ini' }
  const detail = mine
    ? `${mine.note ? `${mine.note} · ` : ''}${mine.by_staff ? 'dicatat staff' : `dicatat ${formatClock(mine.at)} WIB`}`
    : 'Tekan Absen hadir (dengan foto) saat kamu masuk kota.'

  return (
    <div className={cn('flex flex-col gap-4', loading && 'opacity-60')}>
      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            {mine?.has_photo ? (
              <PhotoThumb id={mine.id} title="Foto absenmu hari ini" subtitle={formatDayLong(today.day)} className="size-14 rounded-2xl" />
            ) : (
              <span className={cn('flex size-14 shrink-0 items-center justify-center rounded-2xl', hero.tone)}>
                <hero.Icon className="size-7" aria-hidden />
              </span>
            )}
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{formatDayLong(today.day)}</p>
              <p className="text-lg leading-tight font-semibold">{hero.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
            </div>
          </div>
          {mine?.by_staff ? (
            <p className="max-w-56 text-xs text-muted-foreground sm:text-right">Dicatat staff, jadi tidak bisa kamu ubah sendiri.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {mine?.status !== 'present' ? (
                <Button size="lg" className="h-10 px-4" disabled={ctl.busy} onClick={ctl.openHadir}>
                  <Camera /> Absen hadir
                </Button>
              ) : null}
              <Button size="lg" variant="outline" className="h-10 px-4" disabled={ctl.busy} onClick={ctl.openIzin}>
                <CalendarPlus /> {mine?.status === 'excused' ? 'Ubah izin' : 'Izin'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <UpcomingCard upcoming={upcoming} />

      <Card>
        <CardHeader>
          <CardTitle>Kehadiran {summary.window_days} hari terakhir</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <StatTiles summary={summary} className="rounded-xl border border-border bg-muted/20 px-4 py-3" />
          <div className="grid gap-6 md:grid-cols-[minmax(0,22rem)_1fr]">
            <DayGrid days={days} today={today.day} />
            <RecordsList days={days} />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Izin tidak dihitung sebagai tidak hadir. Hari yang sudah lewat tanpa absen dihitung tidak hadir, sejak absensi mulai dipakai.
          </p>
        </CardContent>
      </Card>

      <CheckInDialogs ctl={ctl} today={today.day} mine={mine} />
    </div>
  )
}

/* ---------- Tampilan fokus: akun yang hanya boleh absen (Holly, Hangaround) ---------- */

// Satu-satunya halaman mereka, jadi bukan tampilan "dashboard": satu kolom di tengah, kartu hari ini besar di atas,
// lalu ringkasan, kalender, dan catatan terbaru. Kerangka (logo + menu akun) ada di AttendanceLayout.
function FocusedAttendanceView() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api<MyAttendance>('/attendance/me'), [])
  const ctl = useCheckIn(reload)

  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return <LoadingState />
  const { today, summary, days, upcoming } = data
  const mine = today.mine

  const theme = !mine
    ? { Icon: Circle, box: 'border-primary/40 bg-primary/10', icon: 'bg-primary/20 text-primary', title: 'Sudah masuk kota hari ini?' }
    : mine.status === 'present'
      ? { Icon: CheckCircle2, box: 'border-emerald-500/40 bg-emerald-500/10', icon: 'bg-emerald-500/20 text-emerald-300', title: 'Kamu sudah masuk kota hari ini' }
      : { Icon: Clock, box: 'border-amber-500/40 bg-amber-500/10', icon: 'bg-amber-500/20 text-amber-300', title: 'Kamu izin hari ini' }
  const detail = mine
    ? `${mine.note ? `${mine.note} · ` : ''}${mine.by_staff ? 'dicatat staff' : `dicatat ${formatClock(mine.at)} WIB`}`
    : 'Tekan Absen hadir dan lampirkan foto saat kamu masuk kota, atau ajukan izin kalau tidak bisa.'

  return (
    <div className={cn('flex flex-col gap-5', loading && 'opacity-60')}>
      <section className={cn('rounded-3xl border p-6 text-center sm:p-8', theme.box)}>
        <p className="text-sm text-muted-foreground">Halo, {user?.name}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{formatDayLong(today.day)}</h1>
        {mine?.has_photo ? (
          <div className="mx-auto mt-5 w-fit">
            <PhotoThumb id={mine.id} title="Foto absenmu hari ini" subtitle={formatDayLong(today.day)} className="size-24 rounded-full ring-2 ring-emerald-500/50" />
          </div>
        ) : (
          <span className={cn('mx-auto mt-5 flex size-20 items-center justify-center rounded-full', theme.icon)}>
            <theme.Icon className="size-10" aria-hidden />
          </span>
        )}
        <p className="mt-4 text-xl font-semibold sm:text-2xl">{theme.title}</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{detail}</p>
        {mine?.by_staff ? (
          <p className="mx-auto mt-5 max-w-sm text-xs text-muted-foreground">Dicatat staff, jadi tidak bisa kamu ubah sendiri.</p>
        ) : (
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            {mine?.status !== 'present' ? (
              <Button size="lg" className="h-12 px-8 text-base" disabled={ctl.busy} onClick={ctl.openHadir}>
                <Camera /> Absen hadir
              </Button>
            ) : null}
            <Button size="lg" variant="outline" className="h-12 px-8 text-base" disabled={ctl.busy} onClick={ctl.openIzin}>
              <CalendarPlus /> {mine?.status === 'excused' ? 'Ubah izin' : 'Izin'}
            </Button>
          </div>
        )}
        <div className="mx-auto mt-6 max-w-md">
          <p className="mb-1.5 text-left text-xs text-muted-foreground">7 hari terakhir</p>
          <DayStrip days={days.slice(0, 7)} today={today.day} />
        </div>
      </section>

      <StatTiles summary={summary} className="rounded-xl border border-border bg-card px-4 py-3" />
      <UpcomingCard upcoming={upcoming} />

      <Card>
        <CardHeader>
          <CardTitle>Kehadiran {summary.window_days} hari terakhir</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6 sm:grid-cols-[minmax(0,19rem)_1fr]">
          <DayGrid days={days} today={today.day} />
          <RecordsList days={days} />
        </CardContent>
      </Card>
      <p className="px-1 text-center text-[11px] text-muted-foreground">
        Izin tidak dihitung sebagai tidak hadir. Hari yang sudah lewat tanpa absen dihitung tidak hadir, sejak absensi mulai dipakai.
      </p>

      <CheckInDialogs ctl={ctl} today={today.day} mine={mine} />
    </div>
  )
}

/* ---------- Staff: siapa yang masuk kota ---------- */

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase()
}

/** Warna kecil untuk label role di daftar. */
function roleChip(role: string) {
  if (role === 'admin' || role === 'staff') return 'bg-primary/15 text-primary'
  if (role === 'holly' || role === 'hangaround') return 'bg-violet-500/15 text-violet-300'
  if (role === 'highrank') return 'bg-sky-500/15 text-sky-300'
  return 'bg-muted text-muted-foreground'
}

function DayRosterView() {
  const toast = useToast()
  const overview = useAsync(() => api<AttendanceDays>('/attendance/days?limit=14'), [])
  const [picked, setPicked] = useState<string | null>(null)
  const day = picked ?? overview.data?.today ?? null
  const roster = useAsync(() => (day ? api<AttendanceDay>(`/attendance/day/${day}`) : Promise.resolve(null)), [day])
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'present' | 'excused' | 'none'>('all')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [izin, setIzin] = useState<AttendancePerson | null>(null)

  const refresh = () => {
    roster.reload()
    overview.reload()
  }

  async function mark(p: AttendancePerson, body: { status: AttendanceStatus | 'none'; note?: string }) {
    setBusyId(p.user_id)
    try {
      await api(`/attendance/day/${day}/users/${p.user_id}`, { method: 'PUT', body })
      setIzin(null)
      refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan')
    } finally {
      setBusyId(null)
    }
  }

  if (overview.error) return <ErrorState message={overview.error} onRetry={overview.reload} />
  if (!overview.data || !day) return <LoadingState />
  const { today, days } = overview.data
  const data = roster.data
  const q = search.trim().toLowerCase()
  const people = (data?.people ?? []).filter(
    (p) =>
      (!q || p.name.toLowerCase().includes(q) || p.username.includes(q)) &&
      (filter === 'all' || (filter === 'none' ? p.status === null : p.status === filter)),
  )

  return (
    <div className="flex flex-col gap-4">
      {/* Pilih tanggal */}
      <Card>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="icon" aria-label="Hari sebelumnya" onClick={() => setPicked(shiftDay(day, -1))}>
              <ChevronLeft />
            </Button>
            <Input type="date" className="w-44" value={day} max={shiftDay(today, 14)} onChange={(e) => e.target.value && setPicked(e.target.value)} aria-label="Tanggal" />
            <Button variant="outline" size="icon" aria-label="Hari berikutnya" onClick={() => setPicked(shiftDay(day, 1))} disabled={day >= shiftDay(today, 14)}>
              <ChevronRight />
            </Button>
            {day !== today ? (
              <Button variant="ghost" onClick={() => setPicked(null)}>
                Hari ini
              </Button>
            ) : null}
            <p className="ml-auto text-sm font-medium">{formatDayLong(day)}</p>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Pilih hari">
            {[...days].reverse().map((d) => (
              <button
                key={d.day}
                type="button"
                onClick={() => setPicked(d.day)}
                aria-pressed={d.day === day}
                className={cn(
                  'flex min-w-14 shrink-0 flex-col items-center rounded-lg border px-2 py-1.5 text-[11px] leading-tight transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  d.day === day ? 'border-primary/50 bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                <span className="font-medium">{formatWeekday(d.day)}</span>
                <span className="tabular-nums">{formatDayShort(d.day)}</span>
                <span className="mt-0.5 font-semibold text-emerald-300 tabular-nums">{d.present}</span>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Angka hijau = jumlah yang masuk kota pada hari itu. Foto absen disimpan {overview.data.photo_days} hari, lalu dihapus otomatis
            (catatan hadirnya tetap).
          </p>
        </CardContent>
      </Card>

      {/* Ringkasan hari terpilih: sekaligus filter (klik untuk menyaring daftar) */}
      {data ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Saring daftar">
          {(
            [
              { key: 'all', label: 'Semua akun', value: data.people.length, tone: 'text-foreground', ring: 'border-primary/50 bg-primary/10' },
              { key: 'present', label: 'Masuk kota', value: data.counts.present, tone: 'text-emerald-300', ring: 'border-emerald-500/50 bg-emerald-500/10' },
              { key: 'excused', label: 'Izin', value: data.counts.excused, tone: 'text-amber-300', ring: 'border-amber-500/50 bg-amber-500/10' },
              {
                key: 'none',
                label: data.state === 'past' ? (data.tracked ? 'Tidak hadir' : 'Tanpa catatan') : 'Belum mengisi',
                value: data.counts.none,
                tone: data.state === 'past' && data.tracked ? 'text-destructive' : 'text-foreground',
                ring: 'border-border bg-muted/40',
              },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key)}
              aria-pressed={filter === t.key}
              className={cn(
                'rounded-xl border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                filter === t.key ? t.ring : 'border-border bg-card hover:bg-muted/40',
              )}
            >
              <p className="text-xs text-muted-foreground">{t.label}</p>
              <p className={cn('text-2xl font-bold tabular-nums', t.tone)}>{formatNumber(t.value)}</p>
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="pl-8" placeholder="Cari nama atau username…" aria-label="Cari nama" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {data ? (
          <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {people.length} dari {data.people.length}
          </p>
        ) : null}
      </div>

      {roster.error ? (
        <ErrorState message={roster.error} onRetry={roster.reload} />
      ) : !data ? (
        <LoadingState />
      ) : people.length === 0 ? (
        <EmptyState text="Tidak ada yang cocok" />
      ) : (
        <ul className={cn('grid gap-2 lg:grid-cols-2', roster.loading && 'opacity-60')}>
          {people.map((p) => {
            const status = p.status ?? (data.state === 'past' && data.tracked ? 'absent' : null)
            const accent =
              p.status === 'present' ? 'border-l-emerald-500' : p.status === 'excused' ? 'border-l-amber-500' : status === 'absent' ? 'border-l-destructive' : 'border-l-border'
            return (
              <li key={p.user_id} className={cn('flex flex-col gap-2.5 rounded-xl border border-l-4 border-border bg-card p-3 text-sm', accent)}>
                <div className="flex items-start gap-3">
                  {p.has_photo && p.record_id ? (
                    <PhotoThumb
                      id={p.record_id}
                      title={p.name}
                      subtitle={`${formatDayLong(data.day)}${p.checked_at ? ` · ${formatClock(p.checked_at)} WIB` : ''}`}
                      className="size-12"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className={cn(
                        'flex size-12 shrink-0 items-center justify-center rounded-lg text-sm font-semibold',
                        p.status === 'present' ? 'bg-emerald-500/15 text-emerald-300' : p.status === 'excused' ? 'bg-amber-500/15 text-amber-300' : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {initials(p.name)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <p className="truncate font-semibold">{p.name}</p>
                      <span className={cn('rounded px-1.5 py-px text-[10px] font-medium tracking-wide uppercase', roleChip(p.role))}>{p.role}</span>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">@{p.username}</p>
                    {p.status ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {p.checked_at ? `${formatClock(p.checked_at)} WIB · ` : ''}
                        {p.marked_by_staff ? `dicatat staff (${p.marked_by_name})` : 'mengisi sendiri'}
                        {p.status === 'present' && !p.has_photo ? ' · tanpa foto' : ''}
                      </p>
                    ) : null}
                    {p.note ? <p className="mt-1 line-clamp-2 text-xs text-foreground/80">“{p.note}”</p> : null}
                  </div>
                  <div className="shrink-0">
                    {p.status ? (
                      <ToneBadge tone={statusTone[p.status]}>{p.status === 'present' ? 'Masuk kota' : 'Izin'}</ToneBadge>
                    ) : status === 'absent' ? (
                      <ToneBadge tone="bad">Tidak hadir</ToneBadge>
                    ) : data.state === 'past' ? (
                      <ToneBadge>Tanpa catatan</ToneBadge>
                    ) : (
                      <ToneBadge>Belum mengisi</ToneBadge>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
                  {data.state !== 'future' ? (
                    <Button size="sm" variant={p.status === 'present' ? 'secondary' : 'outline'} disabled={busyId !== null} onClick={() => mark(p, { status: 'present' })}>
                      {busyId === p.user_id ? <Loader2 className="animate-spin" /> : <Check />} Hadir
                    </Button>
                  ) : null}
                  <Button size="sm" variant={p.status === 'excused' ? 'secondary' : 'outline'} disabled={busyId !== null} onClick={() => setIzin(p)}>
                    <CalendarPlus /> Izin
                  </Button>
                  {p.status ? (
                    <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground hover:text-destructive" disabled={busyId !== null} onClick={() => mark(p, { status: 'none' })} aria-label={`Hapus catatan ${p.name}`}>
                      <Trash2 /> Hapus
                    </Button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <IzinDialog
        open={izin !== null}
        title={`Izin untuk ${izin?.name ?? ''}`}
        description={`Staff mencatat izin atas nama orang ini untuk ${formatDayLong(day)}. Keterangan wajib diisi.`}
        initialDay={day}
        initialNote={izin?.status === 'excused' ? (izin.note ?? '') : ''}
        busy={busyId !== null}
        onSubmit={(_d, note) => izin && void mark(izin, { status: 'excused', note })}
        onClose={() => setIzin(null)}
      />
    </div>
  )
}

/* ---------- Admin: tes log Discord ---------- */

type DiscordTest = { configured: boolean; ok: boolean; detail: string }

function DiscordTestButton() {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<DiscordTest | null>(null)
  const run = async () => {
    setBusy(true)
    setResult(null)
    try {
      setResult(await api<DiscordTest>('/system/test-attendance-discord', { method: 'POST' }))
    } catch (e) {
      setResult({ configured: false, ok: false, detail: e instanceof Error ? e.message : 'Gagal menghubungi server.' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3 text-sm">
      <Button type="button" variant="outline" size="sm" onClick={run} disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
        Tes log Discord
      </Button>
      {result ? (
        <span role="status" className={result.ok ? 'text-emerald-400' : 'text-amber-300'}>
          {result.ok ? '✅ ' : '⚠️ '}
          {result.detail}
        </span>
      ) : (
        <span className="text-muted-foreground">Khusus admin: kirim pesan uji ke channel log absensi dan lihat hasilnya di sini.</span>
      )}
    </div>
  )
}

/* ---------- Halaman ---------- */

export function AttendancePage() {
  const { isStaff, isAdmin, isAttendanceOnly } = useAuth()
  const [tab, setTab] = useState<'me' | 'staff'>('me')

  // Holly/Hangaround: halaman ini satu-satunya, jadi tampilannya dibuat fokus (bukan dashboard).
  if (isAttendanceOnly) return <FocusedAttendanceView />

  return (
    <PageStack>
      <PageHeader
        title="Absensi"
        subtitle={
          tab === 'staff'
            ? 'Lihat siapa saja yang masuk kota di hari tertentu (lengkap dengan foto absennya), dan koreksi bila perlu.'
            : 'Absen setiap hari saat kamu masuk kota dengan melampirkan foto, atau ajukan izin dengan keterangan.'
        }
      />
      {isAdmin ? <DiscordTestButton /> : null}
      {isStaff ? (
        <FilterTabs
          value={tab}
          onChange={(v) => setTab(v as 'me' | 'staff')}
          label="Tampilan absensi"
          tabs={[
            { value: 'me', label: 'Absen saya' },
            { value: 'staff', label: 'Siapa masuk kota' },
          ]}
        />
      ) : null}
      {tab === 'staff' && isStaff ? <DayRosterView /> : <MyAttendanceView />}
    </PageStack>
  )
}
