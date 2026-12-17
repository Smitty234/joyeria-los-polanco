import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Toast } from '../../components/Toast'
import { useToast } from '../../components/useToast'
import { es, type Material } from '../../i18n/es'
import { addCategory, fetchCategories, updateCategory, type Category, type CategoryPatch } from '../../lib/api'

const MATERIALS: Material[] = ['gold', 'silver', 'other']

const isDuplicate = (err: unknown) => (err as { code?: string }).code === '23505'

/** Owner: rename, reorder, (de)activate categories; choose materials and stock tracking. */
export default function CategoriesSection() {
  const [cats, setCats] = useState<Category[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [drafts, setDrafts] = useState<Record<number, CategoryPatch>>({})
  const [busy, setBusy] = useState(false)
  const { toast, show, hide } = useToast()

  const reload = useCallback(async () => {
    setCats(await fetchCategories(true))
    setDrafts({})
  }, [])

  useEffect(() => {
    let cancelled = false
    fetchCategories(true).then(
      (c) => !cancelled && setCats(c),
      () => !cancelled && setLoadError(true),
    )
    return () => {
      cancelled = true
    }
  }, [])

  if (loadError) return <p className="text-red-700">{es.common.loadError}</p>
  if (!cats) return <p className="text-stone-500">{es.common.loading}</p>

  const view = (c: Category): Category => ({ ...c, ...drafts[c.id] })
  const setDraft = (id: number, patch: CategoryPatch) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }))

  async function run(action: () => Promise<void>, okText: string) {
    setBusy(true)
    try {
      await action()
      show(okText)
      await reload()
    } catch (err) {
      show(isDuplicate(err) ? es.categoriesAdmin.duplicate : es.categoriesAdmin.error, 'error')
    } finally {
      setBusy(false)
    }
  }

  function save(c: Category) {
    const patch = drafts[c.id]
    if (!patch) return
    if (patch.name !== undefined && !patch.name.trim()) return show(es.categoriesAdmin.needName, 'error')
    if (patch.materials && patch.materials.length === 0) return show(es.categoriesAdmin.needMaterial, 'error')
    const clean = patch.name !== undefined ? { ...patch, name: patch.name.trim() } : patch
    void run(() => updateCategory(c.id, clean), es.categoriesAdmin.saved)
  }

  function move(index: number, dir: -1 | 1) {
    const list = cats!
    const a = list[index]
    const b = list[index + dir]
    if (!b) return
    // Swap sort orders (if equal, nudge so the order really changes).
    const aOrder = b.sort_order === a.sort_order ? a.sort_order + dir : b.sort_order
    void run(async () => {
      await updateCategory(a.id, { sort_order: aOrder })
      await updateCategory(b.id, { sort_order: a.sort_order })
    }, es.categoriesAdmin.saved)
  }

  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold">{es.categoriesAdmin.title}</h2>
        <p className="text-sm text-stone-500">{es.categoriesAdmin.intro}</p>
      </div>

      <ul className="space-y-3">
        {cats.map((raw, i) => {
          const c = view(raw)
          const dirty = drafts[raw.id] !== undefined
          return (
            <li key={raw.id} className={`rounded-xl border bg-white p-4 shadow-sm ${c.active ? 'border-stone-200' : 'border-dashed border-stone-300 opacity-70'}`}>
              <div className="flex items-center gap-2">
                <div className="flex flex-col">
                  <button
                    type="button"
                    aria-label={es.categoriesAdmin.moveUp}
                    disabled={busy || i === 0}
                    onClick={() => move(i, -1)}
                    className="rounded px-2 text-stone-500 hover:text-stone-900 disabled:opacity-30"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    aria-label={es.categoriesAdmin.moveDown}
                    disabled={busy || i === cats.length - 1}
                    onClick={() => move(i, 1)}
                    className="rounded px-2 text-stone-500 hover:text-stone-900 disabled:opacity-30"
                  >
                    ▼
                  </button>
                </div>
                <input
                  aria-label={es.categoriesAdmin.name}
                  value={c.name}
                  onChange={(e) => setDraft(raw.id, { name: e.target.value })}
                  className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-lg font-semibold outline-none focus:border-gold-500"
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 pl-10">
                <div className="flex gap-1.5">
                  {MATERIALS.map((m) => {
                    const on = c.materials.includes(m)
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setDraft(raw.id, {
                            materials: on ? c.materials.filter((x) => x !== m) : MATERIALS.filter((x) => x === m || c.materials.includes(x)),
                          })
                        }
                        className={`rounded-full border px-3 py-1 text-sm font-medium ${
                          on ? 'border-stone-900 bg-stone-900 text-gold-300' : 'border-stone-300 bg-white text-stone-500'
                        }`}
                      >
                        {es.material[m]}
                      </button>
                    )
                  })}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={c.tracks_stock}
                    onChange={(e) => setDraft(raw.id, { tracks_stock: e.target.checked })}
                    className="size-5 accent-gold-600"
                  />
                  {es.categoriesAdmin.tracksStock}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={c.active}
                    onChange={(e) => setDraft(raw.id, { active: e.target.checked })}
                    className="size-5 accent-gold-600"
                  />
                  {es.categoriesAdmin.active}
                </label>
                {dirty && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => save(raw)}
                    className="ml-auto rounded-lg bg-gold-500 px-4 py-1.5 text-sm font-semibold text-black hover:bg-gold-400 disabled:opacity-60"
                  >
                    {es.categoriesAdmin.save}
                  </button>
                )}
              </div>
              {!c.active && <p className="mt-2 pl-10 text-xs text-stone-500">{es.categoriesAdmin.inactiveNote}</p>}
            </li>
          )
        })}
      </ul>

      <AddCategoryForm
        nextSortOrder={Math.max(0, ...cats.map((c) => c.sort_order)) + 10}
        busy={busy}
        onAdd={(c) => run(() => addCategory(c), es.categoriesAdmin.added)}
        onInvalid={(msg) => show(msg, 'error')}
      />

      <Toast toast={toast} onHide={hide} />
    </section>
  )
}

function AddCategoryForm({
  nextSortOrder,
  busy,
  onAdd,
  onInvalid,
}: {
  nextSortOrder: number
  busy: boolean
  onAdd: (c: Omit<Category, 'id' | 'active'>) => Promise<void>
  onInvalid: (msg: string) => void
}) {
  const [name, setName] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return onInvalid(es.categoriesAdmin.needName)
    await onAdd({ name: name.trim(), sort_order: nextSortOrder, materials: [...MATERIALS], tracks_stock: true })
    setName('')
  }

  return (
    <form onSubmit={onSubmit} className="rounded-xl border border-dashed border-stone-300 p-4">
      <h3 className="mb-3 font-semibold">{es.categoriesAdmin.addTitle}</h3>
      <div className="flex flex-wrap gap-3">
        <input
          aria-label={es.categoriesAdmin.newName}
          placeholder={es.categoriesAdmin.newName}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2.5 outline-none focus:border-gold-500"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg border border-stone-900 px-5 py-2.5 font-medium hover:bg-stone-900 hover:text-gold-300 disabled:opacity-60"
        >
          {es.categoriesAdmin.add}
        </button>
      </div>
    </form>
  )
}
