import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useArticles } from '../articles/hooks'
import { useEmployees } from '../employees/hooks'
import { buildServiceShoeMap } from '../employees/serviceShoeEntitlement'
import { useOrders } from './hooks'
import { useOrderStatuses } from '../orderStatuses/hooks'
import { Autocomplete, type AutocompleteOption } from '../../shared/components/Autocomplete'
import { ConfirmDialog } from '../../shared/components/ConfirmDialog'
import { useToast } from '../../shared/components/ToastProvider'
import { FormCard, FormField, formInputClass } from '../../shared/components/FormField'
import { formatDateDe, todayISO } from '../../shared/utils/date'
import { listPath } from '../../shared/hooks/useUrlFilters'
import { articleDisplayLabel } from '../../types/article'
import { employeeDisplayName } from '../../types/employee'
import { hasOrderStatusSemanticKey } from '../../types/orderStatus'
import type { OrderInput } from '../../types/order'
import { createOrder, getOrder, updateOrder } from './api'
import { recordOrderTime, TIME_TRACKING_FAILED_MESSAGE } from '../timeTracking/api'

interface FormState {
  employeeId: string
  employeeName: string
  articleId: string
  articleName: string
  articleNumber: string
  comment: string
  articleSize: string
  pickupLocationName: string
  quantity: string
  statusId: string
  status: string
  orderDate: string
  isLoanIssue: boolean
  issuedDate: string
  returnedDate: string
  returnRequired: boolean
  exchangedFromOrderId: string
  exchangedFromArticleName: string
  exchangedToOrderId: string
  exchangedToArticleName: string
}

const emptyForm: FormState = {
  employeeId: '',
  employeeName: '',
  articleId: '',
  articleName: '',
  articleNumber: '',
  comment: '',
  articleSize: '',
  pickupLocationName: '',
  quantity: '1',
  statusId: '',
  status: '',
  orderDate: todayISO(),
  isLoanIssue: false,
  issuedDate: '',
  returnedDate: '',
  returnRequired: true,
  exchangedFromOrderId: '',
  exchangedFromArticleName: '',
  exchangedToOrderId: '',
  exchangedToArticleName: '',
}

export function OrderForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const { showToast } = useToast()

  const { data: employees } = useEmployees(false)
  const { data: articles } = useArticles(false)
  const { data: statuses } = useOrderStatuses(false)

  const [form, setForm] = useState<FormState>(emptyForm)
  const [loading, setLoading] = useState(isEdit)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [original, setOriginal] = useState<{ articleId: string; quantity: number } | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<{ payload: OrderInput; message: string } | null>(null)

  // For the Dienstschuh warning: all orders (no employeeId filter — that would need a composite index) and
  // ALL articles, so inactive shoe articles still count.
  const { data: allOrders } = useOrders({})
  const { data: allArticles } = useArticles('all')
  const shoeIds = useMemo(() => new Set(allArticles.filter((a) => a.isServiceShoe).map((a) => a.id)), [allArticles])

  useEffect(() => {
    if (isEdit || form.statusId || statuses.length === 0) return
    const defaultStatus =
      statuses.find((s) => hasOrderStatusSemanticKey(s, 'to_order')) ??
      statuses.find((s) => !hasOrderStatusSemanticKey(s, 'issued'))
    if (!defaultStatus) return
    setForm((f) => ({ ...f, statusId: defaultStatus.id, status: defaultStatus.name }))
  }, [isEdit, form.statusId, statuses])

  useEffect(() => {
    if (!id) return
    getOrder(id).then((order) => {
      if (order) {
        setForm({
          employeeId: order.employeeId,
          employeeName: order.employeeName,
          articleId: order.articleId,
          articleName: order.articleName,
          articleNumber: order.articleNumber,
          comment: order.comment ?? '',
          articleSize: order.articleSize ?? '',
          pickupLocationName: order.pickupLocationName ?? '',
          quantity: String(order.quantity),
          statusId: order.statusId,
          status: order.status,
          orderDate: order.orderDate,
          isLoanIssue: order.isLoanIssue ?? false,
          issuedDate: order.issuedDate ?? '',
          returnedDate: order.returnedDate ?? '',
          returnRequired: order.returnRequired ?? true,
          exchangedFromOrderId: order.exchangedFromOrderId ?? '',
          exchangedFromArticleName: order.exchangedFromArticleName ?? '',
          exchangedToOrderId: order.exchangedToOrderId ?? '',
          exchangedToArticleName: order.exchangedToArticleName ?? '',
        })
        setOriginal({ articleId: order.articleId, quantity: order.quantity })
      }
      setLoading(false)
    })
  }, [id])

  // Active master data for selection, plus the record currently assigned to this order even
  // if it has since been deactivated — editing an order must not force a new pick just
  // because an unrelated employee/article/status was deactivated afterwards.
  const employeeOptions: AutocompleteOption<null>[] = employees.map((e) => ({
    value: e.id,
    label: employeeDisplayName(e),
    searchText: e.personnelNumber,
    data: null,
  }))
  if (form.employeeId && !employeeOptions.some((o) => o.value === form.employeeId)) {
    employeeOptions.unshift({ value: form.employeeId, label: `${form.employeeName} (inaktiv)`, data: null })
  }

  const articleOptions: AutocompleteOption<null>[] = articles.map((a) => ({
    value: a.id,
    label: articleDisplayLabel(a),
    searchText: a.size,
    data: null,
  }))
  if (form.articleId && !articleOptions.some((o) => o.value === form.articleId)) {
    articleOptions.unshift({ value: form.articleId, label: `${form.articleName} (inaktiv)`, data: null })
  }

  const issuedStatus = statuses.find((s) => hasOrderStatusSemanticKey(s, 'issued'))
  const statusOptions = statuses.filter((s) => !hasOrderStatusSemanticKey(s, 'issued'))
  if (form.statusId && !statusOptions.some((s) => s.id === form.statusId)) {
    statusOptions.unshift({
      id: form.statusId,
      name: `${form.status} (inaktiv)`,
      sortOrder: -1,
      active: false,
      color: '',
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  }

  const selectedArticle = articles.find((a) => a.id === form.articleId)

  /** Stock the selected article would have after this order is saved, or null if it isn't tracked. */
  function projectedStock(quantity: number): number | null {
    if (!selectedArticle || !selectedArticle.trackInventory) return null
    const sameArticleAsOriginal = isEdit && original && original.articleId === selectedArticle.id
    return sameArticleAsOriginal
      ? selectedArticle.inventoryQuantity - (quantity - original!.quantity)
      : selectedArticle.inventoryQuantity - quantity
  }

  async function doSave(payload: OrderInput) {
    setSaving(true)
    try {
      if (isEdit && id) {
        await updateOrder(id, payload)
      } else {
        const orderId = await createOrder(payload)
        if (!payload.isLoanIssue && !(await recordOrderTime([{ id: orderId, articleName: payload.articleName }], 'order'))) {
          showToast(TIME_TRACKING_FAILED_MESSAGE, 'error')
        }
      }
      navigate(listPath('/orders'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)

    const quantity = Number(form.quantity)
    const isLoanIssue = isEdit ? form.isLoanIssue : Boolean(selectedArticle?.isLoanArticle)
    if (!form.employeeId || !form.articleId || !form.orderDate || (!isLoanIssue && !form.statusId)) {
      setError('Bitte alle Felder ausfüllen.')
      return
    }
    if (isLoanIssue && !issuedStatus) {
      setError('Der automatische Status „Ausgegeben“ ist noch nicht verfügbar. Bitte Seite kurz neu laden.')
      return
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setError('Menge muss eine positive ganze Zahl sein.')
      return
    }

    const payload: OrderInput = {
      employeeId: form.employeeId,
      employeeName: form.employeeName,
      articleId: form.articleId,
      articleName: form.articleName,
      articleNumber: form.articleNumber,
      comment: form.comment.trim(),
      articleSize: form.articleSize,
      pickupLocationName: form.pickupLocationName,
      quantity,
      statusId: isLoanIssue ? issuedStatus!.id : form.statusId,
      status: isLoanIssue ? issuedStatus!.name : form.status,
      orderDate: form.orderDate,
      isLoanIssue,
      issuedDate: isLoanIssue ? form.orderDate : '',
      returnedDate: form.returnedDate,
      returnRequired: isLoanIssue ? form.returnRequired : false,
      exchangedFromOrderId: form.exchangedFromOrderId,
      exchangedFromArticleName: form.exchangedFromArticleName,
      exchangedToOrderId: form.exchangedToOrderId,
      exchangedToArticleName: form.exchangedToArticleName,
    }

    const warnings: string[] = []
    const projected = projectedStock(quantity)
    if (projected !== null && projected < 0) {
      warnings.push(`Der Lagerbestand von "${form.articleName}" würde auf ${projected} sinken.`)
    }
    if (shoeIds.has(form.articleId)) {
      // Exclude the order being edited, so it doesn't lock the employee against itself.
      const entitlement = buildServiceShoeMap(
        allOrders.filter((o) => o.id !== id),
        shoeIds,
      ).get(form.employeeId)
      if (entitlement && form.orderDate < entitlement.nextEligibleDate) {
        warnings.push(
          `${form.employeeName} hat zuletzt am ${formatDateDe(entitlement.lastOrderDate)} Dienstschuhe bestellt. Nächster Anspruch erst ab ${formatDateDe(entitlement.nextEligibleDate)}.`,
        )
      }
    }
    if (warnings.length > 0) {
      setPendingConfirm({ payload, message: `${warnings.join(' ')} Trotzdem speichern?` })
      return
    }

    await doSave(payload)
  }

  if (loading) return <p className="p-6 text-gray-400">Lädt…</p>

  return (
    <FormCard title={isEdit ? 'Bestellung bearbeiten' : 'Neue Bestellung'} subtitle="Bestellungen · Neuer Eintrag">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <FormField label="Mitarbeiter">
          <Autocomplete
            options={employeeOptions}
            value={form.employeeId || null}
            onChange={(value, option) =>
              setForm({ ...form, employeeId: value, employeeName: option?.label.replace(' (inaktiv)', '') ?? '' })
            }
            placeholder="Mitarbeiter auswählen…"
          />
        </FormField>

        <FormField label="Artikel">
          <Autocomplete
            options={articleOptions}
            value={form.articleId || null}
            onChange={(value) => {
              const selected = articles.find((a) => a.id === value)
              setForm({
                ...form,
                articleId: value,
                articleName: selected?.articleName ?? form.articleName,
                articleNumber: selected?.articleNumber ?? form.articleNumber,
                articleSize: selected?.size ?? '',
                pickupLocationName: selected?.pickupLocationName ?? '',
              })
            }}
            placeholder="Artikel auswählen…"
          />
          {selectedArticle?.trackInventory ? (
            (() => {
              const quantity = Number(form.quantity)
              const projected = Number.isInteger(quantity) && quantity > 0 ? projectedStock(quantity) : null
              return (
                <p className="mt-1 text-[12.5px] text-black/45">
                  Lagerbestand: {selectedArticle.inventoryQuantity}
                  {projected !== null ? (
                    <>
                      {' · nach dieser Bestellung: '}
                      <span className={projected < 0 ? 'font-bold text-red-600' : undefined}>{projected}</span>
                    </>
                  ) : null}
                </p>
              )
            })()
          ) : null}
        </FormField>

        <FormField label="Kommentar">
          <textarea
            rows={3}
            value={form.comment}
            onChange={(e) => setForm({ ...form, comment: e.target.value })}
            placeholder="Optionaler Kommentar zur Bestellung…"
            className={`${formInputClass} resize-y`}
          />
        </FormField>

        <FormField label="Menge">
          <input
            type="number"
            min={1}
            step={1}
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            className={formInputClass}
          />
        </FormField>

        {selectedArticle?.isLoanArticle || form.isLoanIssue ? (
          <FormField label="Status">
            <p className="rounded-lg border border-black/[0.08] bg-page px-3.5 py-2.5 text-[13.5px] font-semibold text-gray-900">
              {issuedStatus?.name ?? 'Ausgegeben'}
            </p>
            <p className="mt-1 text-[12.5px] text-black/45">Wird bei einer Leihgabe automatisch gesetzt.</p>
          </FormField>
        ) : (
          <FormField label="Status">
            <select
              value={form.statusId}
              onChange={(e) => {
                const selected = statusOptions.find((s) => s.id === e.target.value)
                setForm({ ...form, statusId: e.target.value, status: selected?.name.replace(' (inaktiv)', '') ?? '' })
              }}
              className={formInputClass}
            >
              <option value="" disabled>
                Status auswählen…
              </option>
              {statusOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </FormField>
        )}

        <FormField label={selectedArticle?.isLoanArticle || form.isLoanIssue ? 'Ausgabedatum' : 'Bestelldatum'}>
          <input
            type="date"
            value={form.orderDate}
            onChange={(e) => setForm({ ...form, orderDate: e.target.value })}
            className={formInputClass}
          />
        </FormField>

        {selectedArticle?.isLoanArticle || form.isLoanIssue ? (
          <FormField label="Rückgabe">
            <label className="flex items-center gap-2 text-[13.5px] text-gray-900">
              <input
                type="checkbox"
                checked={form.returnRequired}
                disabled={Boolean(form.returnedDate)}
                onChange={(e) => setForm({ ...form, returnRequired: e.target.checked })}
                className="h-4 w-4 rounded border-black/[0.25] accent-brand disabled:opacity-50"
              />
              Rückgabe erforderlich
            </label>
            <p className="mt-1 text-[12.5px] text-black/45">
              {form.returnRequired
                ? 'Bei der Rückgabe wird der Bestand wieder eingebucht.'
                : 'Keine Rückgabe vorgesehen; die Ausgabe reduziert den Bestand dauerhaft.'}
            </p>
          </FormField>
        ) : null}

        {error ? <p className="text-[13px] text-red-600">{error}</p> : null}

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => navigate(listPath('/orders'))}
            className="rounded-lg border border-black/[0.12] px-4.5 py-2.5 text-[13.5px] font-bold text-gray-900"
          >
            Abbrechen
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-brand px-4.5 py-2.5 text-[13.5px] font-bold text-white hover:bg-brand-dark disabled:opacity-50"
          >
            Speichern
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={pendingConfirm !== null}
        title="Bitte bestätigen"
        message={pendingConfirm?.message ?? ''}
        confirmLabel="Trotzdem speichern"
        onConfirm={() => {
          if (pendingConfirm) void doSave(pendingConfirm.payload)
          setPendingConfirm(null)
        }}
        onCancel={() => setPendingConfirm(null)}
      />
    </FormCard>
  )
}
