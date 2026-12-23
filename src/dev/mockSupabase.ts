// Dev-only, in-memory stand-in for Supabase so screens can be tried without real
// accounts or data. Enabled with `?mock` on the dev server (see MOCK_API in
// lib/supabase.ts); never bundled into production. Data resets on reload.
//
// Logins: "susan" (developer), "dueno" (owner), "maria" (employee), "inactivo" (deactivated).
// Any password works except "mal", which simulates a wrong password.
//
// It mimics only what the app uses: a few PostgREST filters and embeds, the RLS
// rules that matter for the UI, the RPCs and the create-user Edge Function.
// It starts with ~6 weeks of made-up sales and stock so the dashboards have data. The real rules are tested in
// supabase/migrations against Postgres.

import { MOCK_URL } from '../lib/supabase'

type Row = Record<string, unknown>

const OWNER = '00000000-0000-0000-0000-00000000000a'
const EMP = '00000000-0000-0000-0000-00000000000b'
const INACTIVE = '00000000-0000-0000-0000-00000000000c'
const DEV = '00000000-0000-0000-0000-00000000000d'

const now = () => new Date().toISOString()
const all = ['gold', 'silver', 'other']

const db: Record<string, Row[]> = {
  profiles: [
    { id: DEV, username: 'susan', full_name: 'Susan (prueba)', role: 'developer', active: true },
    { id: OWNER, username: 'dueno', full_name: 'Frank (prueba)', role: 'owner', active: true },
    { id: EMP, username: 'maria', full_name: 'María (prueba)', role: 'employee', active: true },
    { id: INACTIVE, username: 'inactivo', full_name: 'Inactivo', role: 'employee', active: false },
  ],
  categories: [
    ['Collares', 10, all, true],
    ['Aretes', 20, all, true],
    ['Anillos', 30, all, true],
    ['Pulseras', 40, all, true],
    ['Relojes', 50, all, true],
    ['Lentes de sol', 60, all, true],
    ['Dijes', 70, all, true],
    ['Material de empaque', 80, ['other'], true],
    ['Servicio y reparación', 90, all, false],
  ].map(([name, sort_order, materials, tracks_stock], i) => ({
    id: i + 1,
    name,
    sort_order,
    active: true,
    materials,
    tracks_stock,
  })),
  metal_prices: [
    { id: 1, metal: 'gold', purity: '10K', price_per_gram: null, sort_order: 10, active: true, updated_at: now() },
    { id: 2, metal: 'gold', purity: '14K', price_per_gram: 2500, sort_order: 20, active: true, updated_at: now() },
    { id: 3, metal: 'gold', purity: '18K', price_per_gram: null, sort_order: 30, active: true, updated_at: now() },
    { id: 4, metal: 'silver', purity: '925', price_per_gram: 40, sort_order: 40, active: true, updated_at: now() },
  ],
  app_settings: [{ id: 1, exchange_rate: 36.6, updated_at: now() }],
  sales: [],
  stock: [],
  inventory_movements: [],
  sale_edit_requests: [],
  password_requests: [],
  cash_outs: [],
}

// --- Stock + movements helpers (mirror the apply_inventory_movement trigger) ---

function addMovement(m: { category_id: unknown; material: unknown; delta: number; reason: string; user_id: unknown; sale_id?: unknown; note?: unknown; created_at?: string }) {
  db.inventory_movements.push({ id: db.inventory_movements.length + 1, created_at: m.created_at ?? now(), sale_id: null, note: null, ...m })
  let row = db.stock.find((r) => r.category_id === m.category_id && r.material === m.material)
  if (!row) db.stock.push((row = { category_id: m.category_id, material: m.material, qty: 0 }))
  row.qty = (row.qty as number) + m.delta
}

// --- Made-up history: initial stock 45 days ago, then 2–7 sales a day. ---
;(() => {
  let seed = 42
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
  const DAY = 86_400_000
  const start = Date.now() - 45 * DAY
  for (const c of db.categories) {
    if (!c.tracks_stock) continue
    for (const m of c.materials as string[]) {
      addMovement({ category_id: c.id, material: m, delta: 12 + Math.floor(rnd() * 20), reason: 'restock', user_id: OWNER, note: 'Inventario inicial', created_at: new Date(start).toISOString() })
    }
  }
  for (let d = 44; d >= 0; d--) {
    const n = 2 + Math.floor(rnd() * 6)
    for (let i = 0; i < n; i++) {
      // Between 09:00 and 18:00 Managua (15:00–24:00 UTC), and never in the future.
      const dayStart = new Date(Date.now() - d * DAY)
      dayStart.setUTCHours(15, 0, 0, 0)
      const at = dayStart.getTime() + rnd() * 9 * 3600_000
      if (at > Date.now()) continue
      const cat = pick(db.categories.filter((c) => c.id !== 9 || rnd() < 0.3))
      const material = pick(cat.materials as string[])
      const usd = rnd() < 0.15
      const price = material === 'gold' ? db.metal_prices[1] : material === 'silver' ? db.metal_prices[3] : null
      const grams = price ? Math.round((1 + rnd() * 8) * 10) / 10 : null
      const suggestedNio = price && grams ? grams * (price.price_per_gram as number) : 200 + Math.round(rnd() * 30) * 50
      const amount = Math.round((usd ? suggestedNio / 36.6 : suggestedNio) * (0.9 + rnd() * 0.2) * 100) / 100
      const sale: Row = {
        id: db.sales.length + 1,
        created_at: new Date(at).toISOString(),
        sold_at: new Date(at).toISOString(),
        ticket_id: crypto.randomUUID(),
        category_id: cat.id,
        material,
        product_name: rnd() < 0.3 ? pick(['Cadena cubana', 'Argollas', 'Anillo de compromiso', 'Esclava', 'Bolsita']) : null,
        quantity: rnd() < 0.85 ? 1 : 2,
        amount,
        currency: usd ? 'USD' : 'NIO',
        payment_method: rnd() < 0.65 ? 'cash' : 'card',
        seller_id: rnd() < 0.6 ? EMP : OWNER,
        metal_price_id: price?.id ?? null,
        purity: price?.purity ?? null,
        grams,
        price_per_gram: price?.price_per_gram ?? null,
        exchange_rate: usd ? 36.6 : null,
        suggested_amount: price && grams ? Math.round((usd ? suggestedNio / 36.6 : suggestedNio) * 100) / 100 : null,
        voided: false,
        void_reason: null,
      }
      db.sales.push(sale)
      if (cat.tracks_stock) addMovement({ category_id: cat.id, material, delta: -(sale.quantity as number), reason: 'sale', user_id: sale.seller_id, sale_id: sale.id, created_at: sale.created_at as string })
    }
  }
  db.sales.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).forEach((x, i) => (x.id = i + 1))
})()

const json = (body: unknown, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

const b64url = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const fakeJwt = (sub: string) =>
  `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.mock`

function currentUser(headers: Headers): string | null {
  const token = headers.get('authorization')?.replace(/^Bearer /, '')
  try {
    return JSON.parse(atob(token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub
  } catch {
    return null
  }
}

const profileOf = (uid: string | null) => db.profiles.find((p) => p.id === uid)
// "Owner" in the database rules means owner or developer (public.is_owner()).
const isOwner = (uid: string | null) =>
  ['owner', 'developer'].includes(profileOf(uid)?.role as string) && profileOf(uid)?.active === true
/** public.can_manage_user */
function canManage(uid: string | null, target: unknown): boolean {
  const me = profileOf(uid)
  const t = profileOf(target as string)
  if (!me?.active || !t) return false
  return me.role === 'developer' ? t.role !== 'developer' : me.role === 'owner' && t.role === 'employee'
}

/** Applies PostgREST-style `col=eq.x`, `gte.`, `lt.` filters and `order`. */
function query(rows: Row[], params: URLSearchParams): Row[] {
  let out = rows
  for (const [key, value] of params) {
    if (key === 'select' || key === 'order' || key === 'limit' || key === 'offset') continue
    const [op, ...rest] = value.split('.')
    const v = rest.join('.')
    out = out.filter((r) => {
      const cell = r[key]
      if (op === 'eq') return String(cell) === v
      if (op === 'gte') return String(cell) >= v
      if (op === 'lt') return String(cell) < v
      if (op === 'is') return v === 'null' ? cell == null : String(cell) === v
      if (op === 'in') return v.replace(/^\(|\)$/g, '').split(',').includes(String(cell))
      return true
    })
  }
  const order = params.get('order')
  if (order) {
    const keys = order.split(',').map((o) => o.split('.'))
    out = [...out].sort((a, b) => {
      for (const [k, dir] of keys) {
        const x = a[k] as string | number
        const y = b[k] as string | number
        if (x !== y) return (x < y ? -1 : 1) * (dir === 'desc' ? -1 : 1)
      }
      return 0
    })
  }
  const offset = Number(params.get('offset') ?? 0)
  const limit = params.has('limit') ? Number(params.get('limit')) : Infinity
  return out.slice(offset, offset + limit)
}

/** Mirrors sale_moment: the stored moment of a sale of `day` typed in at `recorded`; null = invalid date. */
function saleMoment(day: unknown, recorded: string): string | null {
  const dayOf = (iso: string) => new Date(new Date(iso).getTime() - 6 * 3600_000).toISOString().slice(0, 10)
  if (day == null || day === dayOf(recorded)) return recorded
  if (String(day) > dayOf(now()) || String(day) < '2020-01-01') return null
  return new Date(`${day}T18:00:00.000Z`).toISOString() // noon in Managua
}

/** Mirrors record_sale without saving: the new sale row, or an error message. */
function buildSale(uid: string | null, p: Row): Row | string {
  const err = (m: string) => m
  if (!profileOf(uid)?.active) return err('not_authorized')
  const cat = db.categories.find((c) => c.id === p.p_category_id && c.active)
  if (!cat) return err('invalid_category')
  const material = p.p_material as string
  if (!(cat.materials as string[]).includes(material)) return err('invalid_material')
  let price: Row | undefined
  let suggested: number | null = null
  let rate: number | null = null
  // Grams are optional for a service (a category without stock).
  if (material !== 'other' && (cat.tracks_stock || p.p_grams != null)) {
    const grams = Number(p.p_grams)
    if (!(grams > 0)) return err('invalid_grams')
    price = db.metal_prices.find((m) => m.id === p.p_metal_price_id && m.metal === material && m.active)
    if (!price) return err('invalid_metal_price')
    if (p.p_currency === 'USD') rate = db.app_settings[0].exchange_rate as number | null
    if (price.price_per_gram != null) {
      suggested = Math.round(grams * (price.price_per_gram as number) * 100) / 100
      if (p.p_currency === 'USD') suggested = rate ? Math.round((suggested / rate) * 100) / 100 : null
    }
  } else if (p.p_grams != null || p.p_metal_price_id != null) {
    return err('grams_only_for_gold_or_silver')
  }
  if (p.p_amount == null || Number(p.p_amount) < 0) return err('invalid_amount')
  return {
    created_at: now(),
    category_id: cat.id,
    material,
    product_name: (p.p_product_name as string)?.trim() || null,
    quantity: p.p_quantity ?? 1,
    amount: p.p_amount,
    currency: p.p_currency,
    payment_method: p.p_payment_method,
    seller_id: uid,
    metal_price_id: price?.id ?? null,
    purity: price?.purity ?? null,
    grams: material === 'other' ? null : p.p_grams,
    price_per_gram: price?.price_per_gram ?? null,
    exchange_rate: rate,
    suggested_amount: suggested,
    voided: false,
    void_reason: null,
  }
}

/** Mirrors record_ticket: all the items or none. */
function recordTicket(uid: string | null, p: Row): Response {
  const err = (m: string) => json({ code: 'P0001', message: m }, 400)
  const items = p.p_items as Row[]
  if (!Array.isArray(items) || items.length < 1 || items.length > 50) return err('invalid_items')
  const at = now()
  const soldAt = saleMoment(p.p_sold_on, at)
  if (!soldAt) return err('invalid_date')
  const ticket = crypto.randomUUID()
  const cash = p.p_cash as { received_usd: number; received_nio: number; change_nio: number; rate: number | null } | null | undefined
  const r2 = (n: number) => Math.round(n * 100) / 100
  const total = r2(items.reduce((a, i) => a + Number(i.amount), 0))
  const usdSale = p.p_currency === 'USD'
  if (cash) {
    const due = usdSale ? total * (cash.rate ?? 0) : total
    const got = cash.received_usd * (cash.rate ?? 0) + cash.received_nio
    const needsRate = (cash.received_usd > 0 || usdSale) && !cash.rate
    if (p.p_payment_method !== 'cash' || total <= 0 || got <= 0 || needsRate || cash.change_nio < 0 || Math.abs(got - cash.change_nio - due) > 0.05) {
      return err('invalid_payment')
    }
  }
  const cashColumns = cash
    ? {
        received_usd: cash.received_usd,
        received_nio: cash.received_nio,
        change_nio: cash.change_nio,
        paid_currency: p.p_currency,
        exchange_usd: r2(cash.received_usd - (usdSale ? total : 0)),
        exchange_nio: r2(cash.received_nio - cash.change_nio - (usdSale ? 0 : total)),
      }
    : {}
  const built = items.map((i) =>
    buildSale(uid, {
      ...Object.fromEntries(Object.entries(i).map(([k, v]) => [`p_${k}`, v])),
      p_currency: p.p_currency,
      p_payment_method: p.p_payment_method,
    }),
  )
  const problem = built.find((b) => typeof b === 'string')
  if (problem) return err(problem as string)
  const rows = (built as Row[]).map((b) => {
    const sale: Row = { ...b, id: db.sales.length + 1, created_at: at, sold_at: soldAt, ticket_id: ticket, ...cashColumns }
    db.sales.push(sale)
    if (db.categories.find((c) => c.id === sale.category_id)?.tracks_stock) {
      addMovement({ category_id: sale.category_id, material: sale.material, delta: -(sale.quantity as number), reason: 'sale', user_id: uid, sale_id: sale.id })
    }
    return sale
  })
  return json(rows)
}

function voidSale(uid: string | null, sale: Row, reason: unknown) {
  Object.assign(sale, { voided: true, void_reason: reason || null, voided_by: uid, voided_at: now() })
  db.sale_edit_requests.filter((r) => r.sale_id === sale.id && r.status === 'pending').forEach((r) => (r.status = 'cancelled'))
  const cat = db.categories.find((c) => c.id === sale.category_id)
  if (cat?.tracks_stock) addMovement({ category_id: sale.category_id, material: sale.material, delta: sale.quantity as number, reason: 'void', user_id: uid, sale_id: sale.id })
}

/** Mirrors request_sale_edit's checks and price snapshot; returns the request or an error message. */
function buildEdit(uid: string | null, p: Row): Row | string {
  const sale = db.sales.find((x) => x.id === p.p_sale_id)
  if (!sale || (!isOwner(uid) && sale.seller_id !== uid)) return 'sale_not_found'
  if (sale.voided) return 'sale_voided'
  const cat = db.categories.find((c) => c.id === p.p_category_id && c.active)
  if (!cat) return 'invalid_category'
  const material = p.p_material as string
  if (!(cat.materials as string[]).includes(material)) return 'invalid_material'
  let price: Row | undefined
  let suggested: number | null = null
  let rate: number | null = null
  if (material !== 'other' && (cat.tracks_stock || p.p_grams != null)) {
    const grams = Number(p.p_grams)
    if (!(grams > 0)) return 'invalid_grams'
    price = db.metal_prices.find((m) => m.id === p.p_metal_price_id && m.metal === material && m.active)
    if (!price) return 'invalid_metal_price'
    if (p.p_currency === 'USD') rate = db.app_settings[0].exchange_rate as number | null
    if (price.price_per_gram != null) {
      suggested = Math.round(grams * (price.price_per_gram as number) * 100) / 100
      if (p.p_currency === 'USD') suggested = rate ? Math.round((suggested / rate) * 100) / 100 : null
    }
  }
  const soldDay = new Date(new Date(sale.sold_at as string).getTime() - 6 * 3600_000).toISOString().slice(0, 10)
  const moved = p.p_sold_on != null && p.p_sold_on !== soldDay
  const soldAt = moved ? saleMoment(p.p_sold_on, sale.created_at as string) : null
  if (moved && !soldAt) return 'invalid_date'
  return {
    sold_at: soldAt,
    id: db.sale_edit_requests.length + 1,
    created_at: now(),
    sale_id: sale.id,
    requested_by: uid,
    reason: (p.p_reason as string)?.trim() || null,
    status: 'pending',
    category_id: cat.id,
    material,
    product_name: (p.p_product_name as string)?.trim() || null,
    quantity: p.p_quantity ?? 1,
    amount: p.p_amount,
    currency: p.p_currency,
    payment_method: p.p_payment_method,
    metal_price_id: price?.id ?? null,
    purity: price?.purity ?? null,
    grams: material === 'other' ? null : p.p_grams,
    price_per_gram: price?.price_per_gram ?? null,
    exchange_rate: rate,
    suggested_amount: suggested,
    review_note: null,
  }
}

/** Mirrors apply_sale_edit: moves only the stock difference, then updates the sale. */
function applyEdit(uid: string | null, r: Row) {
  const sale = db.sales.find((x) => x.id === r.sale_id)!
  const net = new Map<string, number>()
  for (const m of db.inventory_movements.filter((m) => m.sale_id === sale.id)) {
    const k = `${m.category_id}|${m.material}`
    net.set(k, (net.get(k) ?? 0) + (m.delta as number))
  }
  const want = new Map<string, number>()
  if (db.categories.find((c) => c.id === r.category_id)?.tracks_stock) want.set(`${r.category_id}|${r.material}`, -(r.quantity as number))
  for (const k of new Set([...net.keys(), ...want.keys()])) {
    const delta = (want.get(k) ?? 0) - (net.get(k) ?? 0)
    const [c, m] = k.split('|')
    if (delta) addMovement({ category_id: Number(c), material: m, delta, reason: 'edit', user_id: uid, sale_id: sale.id, note: r.reason })
  }
  for (const k of ['category_id', 'material', 'product_name', 'quantity', 'amount', 'currency', 'payment_method', 'metal_price_id', 'purity', 'grams', 'price_per_gram', 'exchange_rate', 'suggested_amount']) sale[k] = r[k]
  Object.assign(sale, { sold_at: r.sold_at ?? sale.sold_at, edited_at: now(), edited_by: uid })
}

async function handle(url: URL, init: RequestInit): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : {}
  const uid = currentUser(headers)
  const path = url.pathname

  // --- Auth ---
  if (path === '/auth/v1/token') {
    const username = String(body.email ?? '').split('@')[0]
    const p = db.profiles.find((x) => x.username === username)
    if (!p || body.password === 'mal') {
      return json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400)
    }
    const user = { id: p.id, aud: 'authenticated', role: 'authenticated', email: body.email, app_metadata: {}, user_metadata: {}, created_at: now() }
    return json({
      access_token: fakeJwt(p.id as string),
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: 'mock-refresh',
      user,
    })
  }
  if (path === '/auth/v1/logout') return json(null, 204)
  if (path === '/auth/v1/user') return json({ id: uid, aud: 'authenticated', role: 'authenticated' })

  // --- RPC ---
  if (path === '/rest/v1/rpc/record_ticket') return recordTicket(uid, body)
  if (path === '/rest/v1/rpc/request_password_help') {
    // Anyone, no session. Unknown/inactive users and the developer are ignored silently.
    const p = db.profiles.find((x) => x.username === String(body.p_username ?? '').trim().toLowerCase() && x.active && x.role !== 'developer')
    if (p && !db.password_requests.some((q) => q.user_id === p.id && q.status === 'pending')) {
      db.password_requests.push({ id: db.password_requests.length + 1, created_at: now(), user_id: p.id, status: 'pending' })
    }
    return json(null, 204)
  }
  if (path === '/rest/v1/rpc/request_sale_edit') {
    const err = (m: string) => json({ code: 'P0001', message: m }, 400)
    if (!profileOf(uid)?.active) return err('not_authorized')
    const r = buildEdit(uid, body)
    if (typeof r === 'string') return err(r)
    for (const old of db.sale_edit_requests) {
      if (old.sale_id === r.sale_id && old.status === 'pending' && (isOwner(uid) || old.requested_by === uid)) old.status = 'cancelled'
    }
    if (db.sale_edit_requests.some((x) => x.sale_id === r.sale_id && x.status === 'pending')) return err('edit_already_pending')
    db.sale_edit_requests.push(r)
    if (isOwner(uid)) {
      applyEdit(uid, r)
      Object.assign(r, { status: 'approved', reviewed_by: uid, reviewed_at: now() })
    }
    return json(r)
  }
  if (path === '/rest/v1/rpc/record_cash_out') {
    const err = (m: string) => json({ code: 'P0001', message: m }, 400)
    if (!profileOf(uid)?.active) return err('not_authorized')
    const note = String(body.p_note ?? '').trim()
    if (!(Number(body.p_amount) > 0)) return err('invalid_amount')
    if (!note || note.length > 200) return err('invalid_note')
    const row = { id: db.cash_outs.length + 1, created_at: now(), user_id: uid, amount: body.p_amount, currency: body.p_currency, note, voided: false }
    db.cash_outs.push(row)
    return json(row)
  }
  if (path.startsWith('/rest/v1/rpc/')) {
    const err = (m: string) => json({ code: 'P0001', message: m }, 400)
    if (!isOwner(uid)) return err('not_authorized')
    const fn = path.slice('/rest/v1/rpc/'.length)
    if (fn === 'sales_summary') {
      const groups = new Map<string, Row>()
      const counted = new Set<string>() // ticket|currency already counted
      for (const s of db.sales) {
        if (s.voided || String(s.sold_at) < body.p_from || String(s.sold_at) >= body.p_to) continue
        const cat = db.categories.find((c) => c.id === s.category_id)!
        const k = [s.category_id, s.material, s.payment_method, s.currency].join('|')
        const g = groups.get(k) ?? { category_id: cat.id, category_name: cat.name, sort_order: cat.sort_order, material: s.material, payment_method: s.payment_method, currency: s.currency, sales_count: 0, items: 0, grams: null, total: 0, tickets: 0, gift_items: 0 }
        g.sales_count = (g.sales_count as number) + 1
        g.items = (g.items as number) + (s.quantity as number)
        const ticketKey = `${s.ticket_id}|${s.currency}`
        if (s.amount === 0) g.gift_items = (g.gift_items as number) + (s.quantity as number)
        else if (!counted.has(ticketKey)) {
          counted.add(ticketKey)
          g.tickets = (g.tickets as number) + 1
        }
        if (s.grams != null) g.grams = ((g.grams as number) ?? 0) + (s.grams as number)
        g.total = Math.round(((g.total as number) + (s.amount as number)) * 100) / 100
        groups.set(k, g)
      }
      return json([...groups.values()].sort((a, b) => (a.sort_order as number) - (b.sort_order as number)).map((r) => { const { sort_order, ...rest } = r; void sort_order; return rest }))
    }
    if (fn === 'cash_drawer') {
      const isCash = (s: Row) => !s.voided && s.payment_method === 'cash' && (s.amount as number) > 0
      const rows = db.sales.filter((s) => isCash(s) && String(s.sold_at) >= body.p_from && String(s.sold_at) < body.p_to)
      const first = rows.filter(
        (s) => s.paid_currency === s.currency && !db.sales.some((o) => o.ticket_id === s.ticket_id && (o.id as number) < (s.id as number) && isCash(o)),
      )
      const sum = (list: Row[], key: string) => Math.round(list.reduce((a, s) => a + ((s[key] as number) ?? 0), 0) * 100) / 100
      const taken = (c: string) =>
        sum(db.cash_outs.filter((o) => !o.voided && o.currency === c && String(o.created_at) >= body.p_from && String(o.created_at) < body.p_to), 'amount')
      return json([
        { currency: 'NIO', cash_out: taken('NIO'), sales: sum(rows.filter((s) => s.currency === 'NIO'), 'amount'), exchange: sum(first, 'exchange_nio') },
        { currency: 'USD', cash_out: taken('USD'), sales: sum(rows.filter((s) => s.currency === 'USD'), 'amount'), exchange: sum(first, 'exchange_usd') },
      ])
    }
    if (fn === 'void_cash_out') {
      const o = db.cash_outs.find((x) => x.id === body.p_id && !x.voided)
      if (!o) return err('cash_out_not_found_or_already_voided')
      Object.assign(o, { voided: true, voided_by: uid, voided_at: now() })
      return json(null, 204)
    }
    if (fn === 'void_sale') {
      const sale = db.sales.find((x) => x.id === body.p_sale_id)
      if (!sale) return err('sale_not_found')
      if (sale.voided) return err('already_voided')
      voidSale(uid, sale, body.p_reason)
      return json(sale)
    }
    if (fn === 'void_ticket') {
      const open = db.sales.filter((x) => x.ticket_id === body.p_ticket_id && !x.voided)
      if (!open.length) return err('sale_not_found_or_already_voided')
      open.forEach((x) => voidSale(uid, x, body.p_reason))
      return json(open.length)
    }
    if (fn === 'review_sale_edit') {
      const r = db.sale_edit_requests.find((x) => x.id === body.p_request_id)
      if (!r || r.status !== 'pending') return err('request_not_pending')
      if (body.p_approve) {
        if (db.sales.find((x) => x.id === r.sale_id)?.voided) return err('sale_voided')
        applyEdit(uid, r)
      }
      Object.assign(r, { status: body.p_approve ? 'approved' : 'rejected', reviewed_by: uid, reviewed_at: now(), review_note: (body.p_note as string)?.trim() || null })
      return json(r)
    }
    if (fn === 'dismiss_password_request') {
      const q = db.password_requests.find((x) => x.id === body.p_request_id && x.status === 'pending')
      if (!q || !canManage(uid, q.user_id)) return err('not_authorized')
      q.status = 'dismissed'
      return json(null, 204)
    }
    if (fn === 'pending_notices') {
      return json([{
        sale_edits: db.sale_edit_requests.filter((r) => r.status === 'pending').length,
        password_requests: db.password_requests.filter((q) => q.status === 'pending' && canManage(uid, q.user_id)).length,
      }])
    }
    if (fn === 'adjust_stock') {
      const cat = db.categories.find((c) => c.id === body.p_category_id)
      if (!cat?.tracks_stock) return err('category_has_no_stock')
      if (!(cat.materials as string[]).includes(body.p_material)) return err('invalid_material')
      addMovement({ category_id: cat.id, material: body.p_material, delta: body.p_delta, reason: body.p_reason, user_id: uid, note: body.p_note || null })
      return json(null, 204)
    }
    return json({ code: 'mock', message: `Not mocked: rpc ${fn}` }, 501)
  }

  // --- Edge Function: create-user ---
  if (path === '/functions/v1/create-user') {
    if (method === 'OPTIONS') return json(null, 204)
    if (!uid) return json({ error: 'not_authenticated' }, 401)
    if (!isOwner(uid)) return json({ error: 'not_authorized' }, 403)
    const target = db.profiles.find((x) => x.id === body.user_id)
    const allowed = (allowSelf: boolean) => (target?.id === uid ? allowSelf : canManage(uid, target?.id))
    if (body.action === 'create') {
      const username = String(body.username ?? '').trim().toLowerCase()
      if (!/^[a-z0-9._-]{2,32}$/.test(username)) return json({ error: 'invalid_username' }, 400)
      if (String(body.password ?? '').length < 6) return json({ error: 'weak_password' }, 400)
      if (db.profiles.some((x) => x.username === username)) return json({ error: 'username_taken' }, 409)
      const id = crypto.randomUUID()
      // The developer creates owners; owners create employees.
      db.profiles.push({ id, username, full_name: body.full_name || '', role: profileOf(uid)?.role === 'developer' ? 'owner' : 'employee', active: true, created_at: now() })
      return json({ ok: true, user_id: id })
    }
    if (!target) return json({ error: 'invalid_user' }, 400)
    if (body.action === 'reset_password') {
      if (String(body.password ?? '').length < 6) return json({ error: 'weak_password' }, 400)
      if (!allowed(true)) return json({ error: 'not_authorized' }, 403)
      db.password_requests.filter((q) => q.user_id === target.id && q.status === 'pending').forEach((q) => (q.status = 'done'))
      return json({ ok: true })
    }
    if (body.action === 'set_active') {
      if (target.id === uid) return json({ error: 'cannot_deactivate_self' }, 400)
      if (!allowed(false)) return json({ error: 'not_authorized' }, 403)
      target.active = body.active === true
      return json({ ok: true })
    }
    const developer = profileOf(uid)?.role === 'developer'
    if (body.action === 'set_username') {
      const username = String(body.username ?? '').trim().toLowerCase()
      if (!developer || !allowed(true)) return json({ error: 'not_authorized' }, 403)
      if (!/^[a-z0-9._-]{2,32}$/.test(username)) return json({ error: 'invalid_username' }, 400)
      if (db.profiles.some((x) => x.username === username && x !== target)) return json({ error: 'username_taken' }, 409)
      target.username = username
      return json({ ok: true })
    }
    if (body.action === 'set_role') {
      if (!developer || target.id === uid || !allowed(false)) return json({ error: 'not_authorized' }, 403)
      if (body.role !== 'owner' && body.role !== 'employee') return json({ error: 'invalid_role' }, 400)
      target.role = body.role
      return json({ ok: true })
    }
    if (body.action === 'delete_user') {
      if (!developer || target.id === uid || !allowed(false)) return json({ error: 'not_authorized' }, 403)
      const history = db.sales.some((x) => x.seller_id === target.id) || db.inventory_movements.some((m) => m.user_id === target.id) || db.cash_outs.some((o) => o.user_id === target.id)
      if (!history) {
        db.profiles.splice(db.profiles.indexOf(target), 1)
        return json({ ok: true, mode: 'deleted' })
      }
      Object.assign(target, { username: `${target.username}.borrado.${String(target.id).slice(0, 6)}`, active: false, deleted_at: now() })
      return json({ ok: true, mode: 'retired' })
    }
    if (body.action === 'set_name') {
      const name = String(body.full_name ?? '').trim()
      if (!name || name.length > 60) return json({ error: 'invalid_name' }, 400)
      if (!allowed(true)) return json({ error: 'not_authorized' }, 403)
      target.full_name = name
      return json({ ok: true })
    }
    return json({ error: 'invalid_action' }, 400)
  }

  // --- Tables ---
  const table = path.replace('/rest/v1/', '')
  if (!(table in db) || !profileOf(uid)) return json({ code: '42501', message: 'permission denied' }, 401)
  const single = headers.get('accept')?.includes('vnd.pgrst.object')
  let rows = db[table]

  // RLS, as far as the UI can tell.
  if (table === 'profiles' && !isOwner(uid)) rows = rows.filter((r) => r.id === uid)
  if (table === 'sales' && !isOwner(uid)) rows = rows.filter((r) => r.seller_id === uid)
  if (table === 'inventory_movements' && !isOwner(uid)) rows = []
  if (table === 'cash_outs' && !isOwner(uid)) rows = rows.filter((r) => r.user_id === uid)
  if (table === 'sale_edit_requests' && !isOwner(uid)) rows = rows.filter((r) => r.requested_by === uid)
  if (table === 'password_requests') rows = rows.filter((r) => canManage(uid, r.user_id))

  if (method === 'GET') {
    let out = query(rows, url.searchParams)
    const embedProfile = (id: unknown) => {
      const p = profileOf(id as string)
      return p ? { username: p.username, full_name: p.full_name } : null
    }
    if (table === 'sales' || table === 'inventory_movements') {
      out = out.map((s) => ({
        ...s,
        categories: { name: db.categories.find((c) => c.id === s.category_id)?.name },
        seller: embedProfile(s.seller_id),
        profiles: embedProfile(s.user_id),
      }))
    }
    if (table === 'cash_outs') out = out.map((r) => ({ ...r, person: embedProfile(r.user_id) }))
    const catName = (id: unknown) => ({ name: db.categories.find((c) => c.id === id)?.name })
    if (table === 'sale_edit_requests') {
      out = out.map((r) => {
        const sale = db.sales.find((x) => x.id === r.sale_id)!
        return { ...r, category: catName(r.category_id), requester: embedProfile(r.requested_by), sale: { ...sale, categories: catName(sale.category_id) } }
      })
    }
    if (table === 'password_requests') {
      out = out.map((r) => {
        const p = profileOf(r.user_id as string)
        return { ...r, profile: p ? { username: p.username, full_name: p.full_name, role: p.role } : null }
      })
    }
    if (single) return out.length === 1 ? json(out[0]) : json({ code: 'PGRST116', message: 'not one row' }, 406)
    return json(out)
  }

  if (!isOwner(uid)) return json([]) // RLS: writes silently affect no rows

  if (method === 'PATCH') {
    const hit = query(rows, url.searchParams)
    if (table === 'categories' && body.name && db.categories.some((c) => !hit.includes(c) && String(c.name).toLowerCase() === String(body.name).toLowerCase())) {
      return json({ code: '23505', message: 'duplicate key value' }, 409)
    }
    hit.forEach((r) => Object.assign(r, body, table === 'categories' ? {} : { updated_at: now() }))
    return json(hit)
  }
  if (method === 'POST' && table === 'metal_prices') {
    if (db.metal_prices.some((m) => m.metal === body.metal && m.purity === body.purity)) {
      return json({ code: '23505', message: 'duplicate key value' }, 409)
    }
    db.metal_prices.push({ id: db.metal_prices.length + 1, active: true, updated_at: now(), ...body })
    return json(null, 201)
  }
  if (method === 'POST' && table === 'categories') {
    if (db.categories.some((c) => String(c.name).toLowerCase() === String(body.name).toLowerCase())) {
      return json({ code: '23505', message: 'duplicate key value' }, 409)
    }
    db.categories.push({ id: Math.max(...db.categories.map((c) => c.id as number)) + 1, active: true, ...body })
    return json(null, 201)
  }
  return json({ code: 'mock', message: `Not mocked: ${method} ${path}` }, 501)
}

export function installMockSupabase() {
  const realFetch = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.origin !== new URL(MOCK_URL).origin) return realFetch(input, init)
    await new Promise((r) => setTimeout(r, 250)) // make loading states visible
    return handle(url, init)
  }
  console.info('[mock] Supabase mock active. Logins: dueno / maria / inactivo (password "mal" = wrong).')
}
