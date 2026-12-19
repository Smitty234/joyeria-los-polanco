import { useEffect, useState } from 'react'
import { es } from '../i18n/es'
import { loadSaleRefs, requestSaleEdit, type EditStatus, type Sale, type SaleRefs } from '../lib/api'
import { Modal } from './Modal'
import { SaleForm } from './SaleForm'

/**
 * "Corregir venta": the sale form filled with the sale's values. Staff send the
 * correction for approval; the owner and the developer save it at once.
 */
export function EditSaleDialog({
  sale,
  manager,
  onClose,
  onDone,
}: {
  sale: Sale
  manager: boolean
  onClose: () => void
  onDone: (status: EditStatus) => void
}) {
  const [refs, setRefs] = useState<SaleRefs | null>(null)
  const [failed, setFailed] = useState(false)
  const [reason, setReason] = useState('')

  useEffect(() => {
    let cancelled = false
    loadSaleRefs().then(
      (r) => !cancelled && setRefs(r),
      () => !cancelled && setFailed(true),
    )
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <Modal title={es.sale.editTitle} onClose={onClose} wide>
      {failed ? (
        <p className="text-red-700">{es.sale.loadError}</p>
      ) : !refs ? (
        <p className="text-stone-500">{es.common.loading}</p>
      ) : (
        <div className="space-y-4">
          {!manager && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{es.sale.editHelp}</p>}
          <SaleForm
            refs={refs}
            initial={sale}
            submitLabel={manager ? es.sale.editSave : es.sale.editSend}
            submittingLabel={es.sale.editSending}
            extra={
              <label className="block">
                <span className="mb-2 block text-sm font-semibold tracking-wide text-stone-600 uppercase">{es.sale.editReason}</span>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  autoComplete="off"
                  className="w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/40"
                />
              </label>
            }
            onSave={async ([item], ticket) => onDone(await requestSaleEdit(sale.id, item, ticket, reason))}
          />
        </div>
      )}
    </Modal>
  )
}
