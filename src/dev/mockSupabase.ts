// Dev-only, in-memory stand-in for Supabase so screens can be tried without real
// accounts or data. Enabled with `?mock` on the dev server (see MOCK_API in
// lib/supabase.ts); never bundled into production. Data resets on reload.
//
// Logins: "dueno" (owner), "maria" (employee), "inactivo" (deactivated).
// Any password works except "mal", which simulates a wrong password.
//
// It mimics only what the app uses: a few PostgREST filters, the RLS rules that
// matter for the UI, and record_sale. The real rules are tested in
// supabase/migrations against Postgres.

import { MOCK_URL } from '../lib/supabase'

type Row = Record<string, unknown>

const OWNER = '00000000-0000-0000-0000-00000000000a'
const EMP = '00000000-0000-0000-0000-00000000000b'
const INACTIVE = '00000000-0000-0000-0000-00000000000c'

const now = () => new Date().toISOString()
const all = ['gold', 'silver', 'other']

const db: Record<string, Row[]> = {
  profiles: [
    { id: OWNER, username: 'dueno', full_name: 'Dueño de prueba', role: 'owner', active: true },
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
}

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
const isOwner = (uid: string | null) => profileOf(uid)?.role === 'owner' && profileOf(uid)?.active === true

/** Applies PostgREST-style `col=eq.x`, `gte.`, `lt.` filters and `order`. */
function query(rows: Row[], params: URLSearchParams): Row[] {
  let out = rows
  for (const [key, value] of params) {
    if (key === 'select' || key === 'order' || key === 'limit') continue
    const [op, ...rest] = value.split('.')
    const v = rest.join('.')
    out = out.filter((r) => {
      const cell = r[key]
      if (op === 'eq') return String(cell) === v
      if (op === 'gte') return String(cell) >= v
      if (op === 'lt') return String(cell) < v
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
  return out
}

function recordSale(uid: string | null, p: Row): Response {
  const err = (m: string) => json({ code: 'P0001', message: m }, 400)
  if (!profileOf(uid)?.active) return err('not_authorized')
  const cat = db.categories.find((c) => c.id === p.p_category_id && c.active)
  if (!cat) return err('invalid_category')
  const material = p.p_material as string
  if (!(cat.materials as string[]).includes(material)) return err('invalid_material')
  let price: Row | undefined
  let suggested: number | null = null
  let rate: number | null = null
  if (material !== 'other') {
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
  const sale: Row = {
    id: db.sales.length + 1,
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
  }
  db.sales.push(sale)
  return json(sale)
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
  if (path === '/rest/v1/rpc/record_sale') return recordSale(uid, body)

  // --- Tables ---
  const table = path.replace('/rest/v1/', '')
  if (!(table in db) || !profileOf(uid)) return json({ code: '42501', message: 'permission denied' }, 401)
  const single = headers.get('accept')?.includes('vnd.pgrst.object')
  let rows = db[table]

  // RLS, as far as the UI can tell.
  if (table === 'profiles' && !isOwner(uid)) rows = rows.filter((r) => r.id === uid)
  if (table === 'sales' && !isOwner(uid)) rows = rows.filter((r) => r.seller_id === uid)

  if (method === 'GET') {
    let out = query(rows, url.searchParams)
    if (table === 'sales') {
      out = out.map((s) => ({ ...s, categories: { name: db.categories.find((c) => c.id === s.category_id)?.name } }))
    }
    if (single) return out.length === 1 ? json(out[0]) : json({ code: 'PGRST116', message: 'not one row' }, 406)
    return json(out)
  }

  if (!isOwner(uid)) return json([]) // RLS: writes silently affect no rows

  if (method === 'PATCH') {
    const hit = query(rows, url.searchParams)
    hit.forEach((r) => Object.assign(r, body, { updated_at: now() }))
    return json(hit)
  }
  if (method === 'POST' && table === 'metal_prices') {
    if (db.metal_prices.some((m) => m.metal === body.metal && m.purity === body.purity)) {
      return json({ code: '23505', message: 'duplicate key value' }, 409)
    }
    db.metal_prices.push({ id: db.metal_prices.length + 1, active: true, updated_at: now(), ...body })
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
