// Thin, typed wrappers around the Supabase queries and RPCs the screens use.
// Access rules live in the database (RLS + RPC checks), not here.

import { FunctionsHttpError } from '@supabase/supabase-js'
import type { Currency, Material, PaymentMethod, SaleErrorKey, UserErrorKey } from '../i18n/es'
import { supabase } from './supabase'
import type { Profile } from './types'

export type Metal = 'gold' | 'silver'

export interface Category {
  id: number
  name: string
  sort_order: number
  active: boolean
  materials: Material[]
  tracks_stock: boolean
}

export interface MetalPrice {
  id: number
  metal: Metal
  purity: string
  price_per_gram: number | null
  sort_order: number
  active: boolean
  updated_at: string
}

/** One item of a sale. Items bought together share `ticket_id`. A gift has amount 0. */
export interface Sale {
  id: number
  /** When it was typed in. */
  created_at: string
  /** The day it belongs to: equals created_at unless it was registered with a past date. */
  sold_at: string
  ticket_id: string
  category_id: number
  material: Material
  product_name: string | null
  quantity: number
  amount: number
  currency: Currency
  payment_method: PaymentMethod
  metal_price_id: number | null
  purity: string | null
  grams: number | null
  suggested_amount: number | null
  voided: boolean
  edited_at: string | null
  /** Cash handed over and change given, for the whole sale; null when not typed. */
  received_usd: number | null
  received_nio: number | null
  change_nio: number | null
  categories: { name: string } | null
}

/** A sale as the owner sees it in the dashboard (with seller and void details). */
export interface OwnerSale extends Sale {
  seller_id: string
  void_reason: string | null
  seller: { username: string; full_name: string } | null
}

const num = (v: unknown): number | null => (v == null ? null : Number(v))

// --- Reference data -----------------------------------------------------------

export async function fetchCategories(includeInactive = false): Promise<Category[]> {
  let q = supabase
    .from('categories')
    .select('id, name, sort_order, active, materials, tracks_stock')
    .order('sort_order')
    .order('name')
  if (!includeInactive) q = q.eq('active', true)
  const { data, error } = await q
  if (error) throw error
  return data as Category[]
}

export async function fetchMetalPrices(includeInactive = false): Promise<MetalPrice[]> {
  let q = supabase
    .from('metal_prices')
    .select('id, metal, purity, price_per_gram, sort_order, active, updated_at')
    .order('sort_order')
    .order('purity')
  if (!includeInactive) q = q.eq('active', true)
  const { data, error } = await q
  if (error) throw error
  return (data as MetalPrice[]).map((p) => ({ ...p, price_per_gram: num(p.price_per_gram) }))
}

/** C$ per 1 US$, or null if the owner hasn't set it. */
export async function fetchExchangeRate(): Promise<{ rate: number | null; updated_at: string }> {
  const { data, error } = await supabase.from('app_settings').select('exchange_rate, updated_at').eq('id', 1).single()
  if (error) throw error
  return { rate: num(data.exchange_rate), updated_at: data.updated_at as string }
}

/** Everything the sale form needs: active categories and purities, and the exchange rate. */
export interface SaleRefs {
  categories: Category[]
  prices: MetalPrice[]
  rate: number | null
}

export async function loadSaleRefs(): Promise<SaleRefs> {
  const [categories, prices, rate] = await Promise.all([fetchCategories(), fetchMetalPrices(), fetchExchangeRate()])
  return { categories, prices, rate: rate.rate }
}

// --- Sales --------------------------------------------------------------------

export interface SaleItem {
  categoryId: number
  material: Material
  /** Total charged for the item; 0 = gift. */
  amount: number
  quantity: number
  productName: string
  metalPriceId: number | null
  grams: number | null
}

/** What all the items of a sale share. */
export interface SaleTicket {
  currency: Currency
  paymentMethod: PaymentMethod
  /** "YYYY-MM-DD" in Managua; null = today. */
  soldOn: string | null
  /** From "Calcular vuelto"; null = not typed. Only for new cash sales. */
  cash: { receivedUsd: number; receivedNio: number; changeNio: number; rate: number | null } | null
}

export class SaleError extends Error {
  readonly key: SaleErrorKey
  constructor(key: SaleErrorKey) {
    super(key)
    this.key = key
  }
}

/** Records one sale with all its items (all or none). */
export async function recordTicket(items: SaleItem[], ticket: SaleTicket): Promise<void> {
  const { error } = await supabase.rpc('record_ticket', {
    p_items: items.map((s) => ({
      category_id: s.categoryId,
      material: s.material,
      amount: s.amount,
      quantity: s.quantity,
      product_name: s.productName,
      metal_price_id: s.metalPriceId,
      grams: s.grams,
    })),
    p_currency: ticket.currency,
    p_payment_method: ticket.paymentMethod,
    p_sold_on: ticket.soldOn,
    p_cash: ticket.cash && {
      received_usd: ticket.cash.receivedUsd,
      received_nio: ticket.cash.receivedNio,
      change_nio: ticket.cash.changeNio,
      rate: ticket.cash.rate,
    },
  })
  if (error) throw toSaleError(error)
}

/** Maps an exception raised by record_ticket / request_sale_edit to a message key. */
function toSaleError(error: { message?: string }): SaleError {
  const known: SaleErrorKey[] = [
    'not_authorized',
    'invalid_category',
    'invalid_material',
    'invalid_grams',
    'invalid_metal_price',
    'grams_only_for_gold_or_silver',
    'invalid_amount',
    'invalid_date',
    'invalid_items',
    'invalid_payment',
    'sale_not_found',
    'sale_voided',
    'edit_already_pending',
  ]
  const key = known.find((k) => error.message?.includes(k))
  if (key) return new SaleError(key)
  return new SaleError(error.message?.toLowerCase().includes('fetch') ? 'network' : 'unknown')
}

export type EditStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

/**
 * Asks to correct a sale. For staff it waits for approval ('pending');
 * for the owner or the developer it applies at once ('approved').
 */
export async function requestSaleEdit(saleId: number, s: SaleItem, ticket: SaleTicket, reason: string): Promise<EditStatus> {
  const { data, error } = await supabase.rpc('request_sale_edit', {
    p_sale_id: saleId,
    p_category_id: s.categoryId,
    p_material: s.material,
    p_amount: s.amount,
    p_currency: ticket.currency,
    p_payment_method: ticket.paymentMethod,
    p_quantity: s.quantity,
    p_product_name: s.productName,
    p_metal_price_id: s.metalPriceId,
    p_grams: s.grams,
    p_reason: reason,
    p_sold_on: ticket.soldOn,
  })
  if (error) throw toSaleError(error)
  return (data as { status: EditStatus }).status
}

export interface EditState {
  sale_id: number
  status: EditStatus
  review_note: string | null
}

/** The latest edit request of each of these sales (what staff see beside their sales). */
export async function fetchEditStates(saleIds: number[]): Promise<Map<number, EditState>> {
  const out = new Map<number, EditState>()
  if (!saleIds.length) return out
  const { data, error } = await supabase
    .from('sale_edit_requests')
    .select('sale_id, status, review_note, created_at')
    .in('sale_id', saleIds)
    .order('created_at')
  if (error) throw error
  for (const r of data as EditState[]) out.set(r.sale_id, r) // later rows win
  return out
}

const SALE_COLUMNS =
  'id, created_at, sold_at, ticket_id, category_id, material, product_name, quantity, amount, currency, payment_method, metal_price_id, purity, grams, suggested_amount, voided, edited_at, received_usd, received_nio, change_nio, categories(name)'

/** What the given seller typed in during [from, to), newest first (past-date sales included). */
export async function fetchSalesBySeller(sellerId: string, from: Date, to: Date): Promise<Sale[]> {
  const { data, error } = await supabase
    .from('sales')
    .select(SALE_COLUMNS)
    .eq('seller_id', sellerId)
    .gte('created_at', from.toISOString())
    .lt('created_at', to.toISOString())
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
  if (error) throw error
  return (data as unknown as Sale[]).map((r) => ({
    ...r,
    amount: Number(r.amount),
    grams: num(r.grams),
    suggested_amount: num(r.suggested_amount),
  }))
}

// --- Owner: prices --------------------------------------------------------------

/** Updates one metal price row. RLS silently skips rows the user can't change, so check the count. */
export async function updateMetalPrice(
  id: number,
  patch: Partial<Pick<MetalPrice, 'price_per_gram' | 'active'>>,
): Promise<void> {
  const { data, error } = await supabase.from('metal_prices').update(patch).eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('not_authorized')
}

export async function addMetalPrice(metal: Metal, purity: string, pricePerGram: number | null, sortOrder: number) {
  const { error } = await supabase
    .from('metal_prices')
    .insert({ metal, purity, price_per_gram: pricePerGram, sort_order: sortOrder })
  if (error) throw error
}

export async function updateExchangeRate(rate: number): Promise<void> {
  const { data, error } = await supabase.from('app_settings').update({ exchange_rate: rate }).eq('id', 1).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('not_authorized')
}

// --- Owner: categories ------------------------------------------------------------

export type CategoryPatch = Partial<Pick<Category, 'name' | 'sort_order' | 'active' | 'materials' | 'tracks_stock'>>

export async function updateCategory(id: number, patch: CategoryPatch): Promise<void> {
  const { data, error } = await supabase.from('categories').update(patch).eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('not_authorized')
}

export async function addCategory(c: Omit<Category, 'id' | 'active'>): Promise<void> {
  const { error } = await supabase.from('categories').insert(c)
  if (error) throw error
}

// --- Owner: users --------------------------------------------------------------------

export interface UserRow extends Profile {
  created_at: string
}

export async function fetchProfiles(): Promise<UserRow[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, full_name, role, active, created_at')
    .is('deleted_at', null) // deleted accounts that had history stay only for old records
    .order('active', { ascending: false })
    .order('full_name')
  if (error) throw error
  return data as UserRow[]
}

export class UserAdminError extends Error {
  readonly key: UserErrorKey
  constructor(key: UserErrorKey) {
    super(key)
    this.key = key
  }
}

// The role of a new account follows the caller: the developer creates owners, owners create employees.
type UserAction =
  | { action: 'create'; username: string; full_name: string; password: string }
  | { action: 'reset_password'; user_id: string; password: string }
  | { action: 'set_active'; user_id: string; active: boolean }
  | { action: 'set_name'; user_id: string; full_name: string }
  // Developer only:
  | { action: 'set_username'; user_id: string; username: string }
  | { action: 'set_role'; user_id: string; role: 'owner' | 'employee' }
  | { action: 'delete_user'; user_id: string }

/** Calls the create-user Edge Function (service key stays on the server). */
export async function manageUser(body: UserAction): Promise<{ mode?: 'deleted' | 'retired' }> {
  const { data, error } = await supabase.functions.invoke('create-user', { body })
  if (!error) return (data ?? {}) as { mode?: 'deleted' | 'retired' }
  if (error instanceof FunctionsHttpError) {
    const res = error.context as Response
    if (res.status === 404) throw new UserAdminError('not_deployed')
    const code = await res
      .json()
      .then((b: { error?: string }) => b.error)
      .catch(() => undefined)
    const known: UserErrorKey[] = [
      'invalid_username',
      'weak_password',
      'username_taken',
      'not_authorized',
      'not_authenticated',
      'cannot_deactivate_self',
      'invalid_name',
    ]
    throw new UserAdminError(known.find((k) => k === code) ?? 'unknown')
  }
  // Network/CORS failure: most often the function isn't deployed yet.
  throw new UserAdminError('not_deployed')
}

// --- Owner: sales dashboard ------------------------------------------------------------

export interface SummaryRow {
  category_id: number
  category_name: string
  material: Material
  payment_method: PaymentMethod
  currency: Currency
  sales_count: number
  items: number
  grams: number
  total: number
  /** Sales with something paid, each counted once per currency: safe to add up. */
  tickets: number
  gift_items: number
}

export async function fetchSalesSummary(from: Date, to: Date): Promise<SummaryRow[]> {
  const { data, error } = await supabase.rpc('sales_summary', { p_from: from.toISOString(), p_to: to.toISOString() })
  if (error) throw error
  return (data as SummaryRow[]).map((r) => ({
    ...r,
    sales_count: Number(r.sales_count),
    items: Number(r.items),
    grams: Number(r.grams ?? 0),
    total: Number(r.total),
    tickets: Number(r.tickets),
    gift_items: Number(r.gift_items),
  }))
}

/** Cash that really moved in the drawer, per currency. */
export interface DrawerCash {
  /** Cash sales charged in this currency. */
  sales: number
  /** Dollars received for C$ sales, change given in C$…; negative = it went out. */
  exchange: number
  /** Cash taken out ("Salidas de caja"), as a positive amount. */
  cashOut: number
}

export async function fetchCashDrawer(from: Date, to: Date): Promise<Record<Currency, DrawerCash>> {
  const { data, error } = await supabase.rpc('cash_drawer', { p_from: from.toISOString(), p_to: to.toISOString() })
  if (error) throw error
  const out: Record<Currency, DrawerCash> = {
    NIO: { sales: 0, exchange: 0, cashOut: 0 },
    USD: { sales: 0, exchange: 0, cashOut: 0 },
  }
  for (const r of data as { currency: Currency; sales: number; exchange: number; cash_out: number }[]) {
    out[r.currency] = { sales: Number(r.sales), exchange: Number(r.exchange), cashOut: Number(r.cash_out) }
  }
  return out
}

/** Cash taken from the drawer for water, snacks… */
export interface CashOut {
  id: number
  created_at: string
  user_id: string
  amount: number
  currency: Currency
  note: string
  voided: boolean
  person: { username: string; full_name: string } | null
}

export async function recordCashOut(amount: number, currency: Currency, note: string): Promise<void> {
  const { error } = await supabase.rpc('record_cash_out', { p_amount: amount, p_currency: currency, p_note: note })
  if (error) throw error
}

export async function voidCashOut(id: number): Promise<void> {
  const { error } = await supabase.rpc('void_cash_out', { p_id: id })
  if (error) throw error
}

/** Cash outs in [from, to), newest first, optionally of one person. Employees only get their own. */
export async function fetchCashOuts(from: Date, to: Date, userId?: string): Promise<CashOut[]> {
  let q = supabase
    .from('cash_outs')
    .select('id, created_at, user_id, amount, currency, note, voided, person:profiles!cash_outs_user_id_fkey(username, full_name)')
    .gte('created_at', from.toISOString())
    .lt('created_at', to.toISOString())
    .order('created_at', { ascending: false })
  if (userId) q = q.eq('user_id', userId)
  const { data, error } = await q
  if (error) throw error
  return (data as unknown as CashOut[]).map((c) => ({ ...c, amount: Number(c.amount) }))
}

const OWNER_SALE_COLUMNS = `${SALE_COLUMNS}, seller_id, void_reason, seller:profiles!sales_seller_id_fkey(username, full_name)`
const PAGE = 1000 // PostgREST returns at most 1000 rows per request

/** All sales whose day is in [from, to), newest first, optionally for one seller. */
export async function fetchSales(from: Date, to: Date, sellerId?: string): Promise<OwnerSale[]> {
  const rows: OwnerSale[] = []
  for (let offset = 0; ; offset += PAGE) {
    let q = supabase
      .from('sales')
      .select(OWNER_SALE_COLUMNS)
      .gte('sold_at', from.toISOString())
      .lt('sold_at', to.toISOString())
      .order('sold_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + PAGE - 1)
    if (sellerId) q = q.eq('seller_id', sellerId)
    const { data, error } = await q
    if (error) throw error
    const page = (data as unknown as OwnerSale[]).map((r) => ({
      ...r,
      amount: Number(r.amount),
      grams: num(r.grams),
      suggested_amount: num(r.suggested_amount),
    }))
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

export async function voidSale(id: number, reason: string): Promise<void> {
  const { error } = await supabase.rpc('void_sale', { p_sale_id: id, p_reason: reason })
  if (error) throw error
}

/** Voids every item of the sale that isn't voided yet. */
export async function voidTicket(ticketId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('void_ticket', { p_ticket_id: ticketId, p_reason: reason })
  if (error) throw error
}

// --- Owner: inventory --------------------------------------------------------------------

export interface StockRow {
  category_id: number
  material: Material
  qty: number
}

export interface Movement {
  id: number
  created_at: string
  category_id: number
  material: Material
  delta: number
  reason: 'sale' | 'restock' | 'adjustment' | 'void' | 'edit'
  note: string | null
  categories: { name: string } | null
  profiles: { username: string; full_name: string } | null
}

export async function fetchStock(): Promise<StockRow[]> {
  const { data, error } = await supabase.from('stock').select('category_id, material, qty')
  if (error) throw error
  return data as StockRow[]
}

export async function fetchMovements(limit = 50): Promise<Movement[]> {
  const { data, error } = await supabase
    .from('inventory_movements')
    .select('id, created_at, category_id, material, delta, reason, note, categories(name), profiles(username, full_name)')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit)
  if (error) throw error
  return data as unknown as Movement[]
}

export async function adjustStock(
  categoryId: number,
  material: Material,
  delta: number,
  reason: 'restock' | 'adjustment',
  note: string,
): Promise<void> {
  const { error } = await supabase.rpc('adjust_stock', {
    p_category_id: categoryId,
    p_material: material,
    p_delta: delta,
    p_reason: reason,
    p_note: note,
  })
  if (error) throw error
}

// --- Owner / developer: notices ("Avisos") --------------------------------------------------

/** Number of notices waiting (badge on the Avisos tab). */
export async function fetchPendingNotices(): Promise<number> {
  const { data, error } = await supabase.rpc('pending_notices')
  if (error) throw error
  const row = (data as { sale_edits: number; password_requests: number }[])[0]
  return row ? Number(row.sale_edits) + Number(row.password_requests) : 0
}

export interface PendingEdit {
  id: number
  created_at: string
  reason: string | null
  category_id: number
  material: Material
  product_name: string | null
  quantity: number
  amount: number
  currency: Currency
  payment_method: PaymentMethod
  purity: string | null
  grams: number | null
  /** The corrected date; null = not changed. */
  sold_at: string | null
  category: { name: string } | null
  requester: { username: string; full_name: string } | null
  sale: Sale
}

export async function fetchPendingEdits(): Promise<PendingEdit[]> {
  const { data, error } = await supabase
    .from('sale_edit_requests')
    .select(
      `id, created_at, reason, category_id, material, product_name, quantity, amount, currency, payment_method, purity, grams, sold_at,
       category:categories(name),
       requester:profiles!sale_edit_requests_requested_by_fkey(username, full_name),
       sale:sales(${SALE_COLUMNS})`,
    )
    .eq('status', 'pending')
    .order('created_at')
  if (error) throw error
  return (data as unknown as PendingEdit[]).map((r) => ({
    ...r,
    amount: Number(r.amount),
    grams: num(r.grams),
    sale: { ...r.sale, amount: Number(r.sale.amount), grams: num(r.sale.grams) },
  }))
}

export async function reviewSaleEdit(id: number, approve: boolean, note: string): Promise<void> {
  const { error } = await supabase.rpc('review_sale_edit', { p_request_id: id, p_approve: approve, p_note: note })
  if (error) throw error
}

export interface PasswordRequest {
  id: number
  created_at: string
  user_id: string
  profile: { username: string; full_name: string; role: Profile['role'] } | null
}

export async function fetchPasswordRequests(): Promise<PasswordRequest[]> {
  const { data, error } = await supabase
    .from('password_requests')
    .select('id, created_at, user_id, profile:profiles!password_requests_user_id_fkey(username, full_name, role)')
    .eq('status', 'pending')
    .order('created_at')
  if (error) throw error
  return data as unknown as PasswordRequest[]
}

export async function dismissPasswordRequest(id: number): Promise<void> {
  const { error } = await supabase.rpc('dismiss_password_request', { p_request_id: id })
  if (error) throw error
}

/** From the login page, without a session. Answers the same for any username. */
export async function requestPasswordHelp(username: string): Promise<void> {
  const { error } = await supabase.rpc('request_password_help', { p_username: username })
  if (error) throw error
}
