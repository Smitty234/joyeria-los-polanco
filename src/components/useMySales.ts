import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { fetchCashOuts, fetchEditStates, fetchSalesBySeller, type CashOut, type EditState, type Sale } from '../lib/api'
import { managuaDayRange } from '../lib/periods'

export interface MySalesData {
  sales: Sale[]
  edits: Map<number, EditState>
  cashOuts: CashOut[]
}

/** What the logged-in person registered today: sales, the state of their corrections, and cash outs. */
export function useMySales(): { data: MySalesData | null; failed: boolean; reload: () => Promise<void> } {
  const { state } = useAuth()
  const userId = state.status === 'signedIn' ? state.profile.id : null
  const [data, setData] = useState<MySalesData | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (): Promise<MySalesData> => {
    if (!userId) return { sales: [], edits: new Map(), cashOuts: [] }
    const { from, to } = managuaDayRange()
    const [sales, cashOuts] = await Promise.all([fetchSalesBySeller(userId, from, to), fetchCashOuts(from, to, userId)])
    const edits = await fetchEditStates(sales.map((s) => s.id))
    return { sales, edits, cashOuts }
  }, [userId])

  const reload = useCallback(
    () =>
      load().then(
        (d) => {
          setData(d)
          setFailed(false)
        },
        () => setFailed(true),
      ),
    [load],
  )

  useEffect(() => {
    let cancelled = false
    load().then(
      (d) => !cancelled && setData(d),
      () => !cancelled && setFailed(true),
    )
    return () => {
      cancelled = true
    }
  }, [load])

  return { data, failed, reload }
}
