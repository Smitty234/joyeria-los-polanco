// Thin, typed wrappers around the Supabase queries and RPCs the screens use.
// Access rules live in the database (RLS + RPC checks), not here.

import type { Currency, Material, PaymentMethod, SaleErrorKey } from '../i18n/es'
import { supabase } from './supabase'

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

export interface Sale {
  id: number
  created_at: string
  category_id: number
  material: Material
  product_name: string | null
  quantity: number
  amount: number
  currency: Currency
  payment_method: PaymentMethod
  purity: string | null
  grams: number | null
  suggested_amount: number | null
  voided: boolean
  categories: { name: string } | null
}

const num = (v: unknown): number | null => (v == null ? null : Number(v))

// --- Reference data -----------------------------------------------------------

export async function fetchCategories(): Promise<Category[]> {
  const { data, error } = await supabase
    .from('categories')
    .select('id, name, sort_order, active, materials, tracks_stock')
    .eq('active', true)
    .order('sort_order')
    .order('name')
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

// --- Sales --------------------------------------------------------------------

export interface NewSale {
  categoryId: number
  material: Material
  amount: number
  currency: Currency
  paymentMethod: PaymentMethod
  quantity: number
  productName: string
  metalPriceId: number | null
  grams: number | null
}

export class SaleError extends Error {
  readonly key: SaleErrorKey
  constructor(key: SaleErrorKey) {
    super(key)
    this.key = key
  }
}

export async function recordSale(s: NewSale): Promise<Sale> {
  const { data, error } = await supabase.rpc('record_sale', {
    p_category_id: s.categoryId,
    p_material: s.material,
    p_amount: s.amount,
    p_currency: s.currency,
    p_payment_method: s.paymentMethod,
    p_quantity: s.quantity,
    p_product_name: s.productName,
    p_metal_price_id: s.metalPriceId,
    p_grams: s.grams,
  })
  if (error) {
    const known = [
      'not_authorized',
      'invalid_category',
      'invalid_material',
      'invalid_grams',
      'invalid_metal_price',
      'grams_only_for_gold_or_silver',
    ] as const
    const key = known.find((k) => error.message?.includes(k))
    if (key) throw new SaleError(key)
    throw new SaleError(error.message?.toLowerCase().includes('fetch') ? 'network' : 'unknown')
  }
  return data as Sale
}

const SALE_COLUMNS =
  'id, created_at, category_id, material, product_name, quantity, amount, currency, payment_method, purity, grams, suggested_amount, voided, categories(name)'

/** The given seller's sales in [from, to), newest first. */
export async function fetchSalesBySeller(sellerId: string, from: Date, to: Date): Promise<Sale[]> {
  const { data, error } = await supabase
    .from('sales')
    .select(SALE_COLUMNS)
    .eq('seller_id', sellerId)
    .gte('created_at', from.toISOString())
    .lt('created_at', to.toISOString())
    .order('created_at', { ascending: false })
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
