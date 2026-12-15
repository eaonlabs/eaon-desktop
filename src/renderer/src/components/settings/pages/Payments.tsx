import { useCallback, useEffect, useState } from 'react'
import { CreditCard, ShieldAlert, Trash2 } from '../../icons'
import {
  formatMoney,
  ORDER_STAGE_LABEL,
  PAYMENTS_WAIVER,
  PAYMENTS_WAIVER_VERSION,
  type PaymentLimits,
  type PaymentsMode,
  type PaymentsStatus,
  type PurchaseRecord
} from '@shared/payments'
import { Card, Modal, Row, Section, Segmented, Switch } from '../../ui'
import '../../../styles/payments.css'

/**
 * Settings → Workers → Payments: the card the agent pays with, how purchases are
 * allowed, the automatic limits and every purchase so far.
 *
 * "Automatic" never turns on from here directly: picking it opens the
 * waiver, and only accepting that (every box ticked) switches it on — the
 * main process refuses `auto` otherwise, so this page can't get around it.
 */

const errorText = (error: unknown): string => String((error as Error)?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * formatMoney for a purchase record from an older build or a hand-edited
 * file: an amount that isn't a number shows as a dash, and one without a
 * currency as the bare amount, instead of throwing and blanking the page.
 */
function money(amount: unknown, currency: unknown): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '—'
  return typeof currency === 'string' && currency ? formatMoney(amount, currency) : amount.toFixed(2)
}

function CardForm({ onSaved, onCancel }: { onSaved: (status: PaymentsStatus) => void; onCancel?: () => void }): JSX.Element {
  const [number, setNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [cvc, setCvc] = useState('')
  const [name, setName] = useState('')
  const [zip, setZip] = useState('')
  const [label, setLabel] = useState('Agent card')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    const [mm, yy] = expiry.split('/').map((part) => part.trim())
    setSaving(true)
    setError(null)
    try {
      const status = await window.api.payments.setCard({
        number,
        expMonth: Number(mm),
        expYear: Number(yy),
        cvc,
        nameOnCard: name,
        billingZip: zip,
        label
      })
      setNumber('')
      setCvc('')
      onSaved(status)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  // "1234567812345678" → "1234 5678 1234 5678" as it is typed; "0829" → "08/29".
  const spaced = (value: string): string =>
    value
      .replace(/\D/g, '')
      .slice(0, 19)
      .replace(/(\d{4})(?=\d)/g, '$1 ')
  const slashed = (value: string): string => {
    const digits = value.replace(/\D/g, '').slice(0, 4)
    return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits
  }

  return (
    <form
      className="pay-form"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="pay-form__face">
        <CardFace label={label} number={number} name={name} expiry={expiry} />
        <p className="pay-hint">
          Use a virtual card with its own spending limit from your bank or card issuer, so the issuer caps what can be spent as well. The number and code are
          stored encrypted on this computer and are never shown again.
        </p>
      </div>
      <div className="pay-form__fields">
      <label className="pay-field pay-field--wide">
        <span>Card number</span>
        <input className="input pay-mono" inputMode="numeric" autoComplete="off" value={number} placeholder="1234 5678 9012 3456" onChange={(e) => setNumber(spaced(e.target.value))} />
      </label>
      <div className="pay-grid">
        <label className="pay-field">
          <span>Expiry</span>
          <input className="input pay-mono" inputMode="numeric" autoComplete="off" value={expiry} placeholder="MM/YY" onChange={(e) => setExpiry(slashed(e.target.value))} />
        </label>
        <label className="pay-field">
          <span>Security code</span>
          <input className="input pay-mono" type="password" inputMode="numeric" autoComplete="off" value={cvc} placeholder="CVC" maxLength={4} onChange={(e) => setCvc(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label className="pay-field">
          <span>ZIP or postcode</span>
          <input className="input" autoComplete="off" value={zip} onChange={(e) => setZip(e.target.value)} />
        </label>
      </div>
      <div className="pay-grid pay-grid--two">
        <label className="pay-field">
          <span>Name on card</span>
          <input className="input" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="pay-field">
          <span>Call it</span>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
      </div>
      {error && <p className="pay-error">{error}</p>}
      <div className="pay-actions">
        <button className="btn btn--primary" type="submit" disabled={saving || !number || !expiry || !cvc || !name.trim()}>
          {saving ? 'Saving…' : 'Save card'}
        </button>
        {onCancel && (
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      </div>
    </form>
  )
}

/** The network a card is on, from its first digits or the name saved with it. */
function networkOf(digitsOrBrand: string): string {
  const v = digitsOrBrand.toLowerCase()
  if (/^4/.test(v) || v.includes('visa')) return 'VISA'
  if (/^(5[1-5]|2[2-7])/.test(v) || v.includes('master')) return 'mastercard'
  if (/^3[47]/.test(v) || v.includes('amex') || v.includes('american')) return 'AMEX'
  if (/^6/.test(v) || v.includes('discover')) return 'DISCOVER'
  return ''
}

/**
 * The card as a card: its name, number, holder and expiry on a plain dark
 * face. While a card is typed in it fills in as you go; a saved
 * one shows only its last four digits.
 */
function CardFace({ label, number, last4, brand, name, expiry }: { label: string; number?: string; last4?: string; brand?: string; name: string; expiry: string }): JSX.Element {
  const digits = (number ?? '').replace(/\D/g, '')
  const network = networkOf(brand ?? digits)
  const shown = last4
    ? `•••• •••• •••• ${last4}`
    : (digits + '•'.repeat(Math.max(0, 16 - digits.length))).slice(0, Math.max(16, digits.length)).replace(/(.{4})(?=.)/g, '$1 ')
  return (
    <div className="card-face" aria-hidden="true">
      <div className="card-face__top">
        <span className="card-face__label">{label.trim() || 'Agent card'}</span>
        <span className="card-face__network">{network}</span>
      </div>
      <span className="card-face__chip" />
      <div className="card-face__number">{shown}</div>
      <div className="card-face__bottom">
        <span className="card-face__name">{name.trim() || 'Name on card'}</span>
        <span className="card-face__expiry">{expiry || 'MM/YY'}</span>
      </div>
    </div>
  )
}

function WaiverModal({ open, onClose, onAccepted }: { open: boolean; onClose: () => void; onAccepted: (status: PaymentsStatus) => void }): JSX.Element | null {
  const [checks, setChecks] = useState<boolean[]>(() => PAYMENTS_WAIVER.checks.map(() => false))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setChecks(PAYMENTS_WAIVER.checks.map(() => false))
      setError(null)
    }
  }, [open])

  const all = checks.every(Boolean)
  const accept = async (): Promise<void> => {
    if (!all) return
    setBusy(true)
    setError(null)
    try {
      onAccepted(await window.api.payments.acceptWaiver(PAYMENTS_WAIVER_VERSION, checks))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={PAYMENTS_WAIVER.title}
      width={560}
      actions={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" type="button" disabled={!all || busy} onClick={() => void accept()}>
            {busy ? 'Turning on…' : 'Continue'}
          </button>
        </>
      }
    >
      <div className="pay-waiver">
        <div className="pay-waiver__lead">
          <ShieldAlert size={16} strokeWidth={1.9} />
          <span>Read this before letting the agent spend money without asking you.</span>
        </div>
        <div className="pay-waiver__terms" tabIndex={0} aria-label="Terms">
          {PAYMENTS_WAIVER.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
        <div className="pay-waiver__checks">
          {PAYMENTS_WAIVER.checks.map((text, i) => (
            <label key={text} className="pay-check">
              <input type="checkbox" checked={checks[i]} onChange={(e) => setChecks((prev) => prev.map((c, j) => (j === i ? e.target.checked : c)))} />
              <span>{text}</span>
            </label>
          ))}
        </div>
        {error && <p className="pay-error">{error}</p>}
      </div>
    </Modal>
  )
}

function LimitInput({ value, currency, onCommit, label }: { value: number; currency: string; onCommit: (value: number) => void; label: string }): JSX.Element {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = (): void => {
    const next = Number(draft)
    if (Number.isFinite(next) && next >= 0 && next !== value) onCommit(next)
    else setDraft(String(value))
  }
  return (
    <span className="pay-limit">
      <span className="pay-limit__unit">{currency === 'USD' ? '$' : currency}</span>
      <input
        className="input pay-mono"
        inputMode="decimal"
        aria-label={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </span>
  )
}

const STATUS_LABEL: Record<PurchaseRecord['status'], string> = {
  authorized: 'Pending',
  paid: 'Paid',
  failed: 'Failed',
  cancelled: 'Cancelled'
}

function PurchaseRow({ purchase }: { purchase: PurchaseRecord }): JSX.Element {
  // Cut off mid-checkout (Eaon closed after the card was typed): it may have gone through, so the user checks.
  const unsure = purchase.status === 'authorized' && purchase.tracking?.stage === 'problem'
  const when = new Date(purchase.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return (
    <div className="row pay-purchase">
      <div className="row__body">
        <div className="row__title">
          {purchase.merchant}
          {purchase.description ? <span className="pay-purchase__what"> · {purchase.description}</span> : null}
        </div>
        <div className="row__desc">
          {when} · {purchase.how === 'approved' ? 'You approved it' : purchase.how === 'scheduled' ? 'Purchase schedule' : 'Automatic'}
          {purchase.recurring ? ' · Subscription' : ''}
          {purchase.site ? ` · ${purchase.site}` : ''}
          {purchase.overAuthorized ? ` · Charged more than the ${formatMoney(purchase.amount, purchase.currency)} approved` : ''}
          {purchase.note ? ` · ${purchase.note}` : ''}
          {unsure && purchase.tracking?.note ? ` · ${purchase.tracking.note}` : ''}
        </div>
        {purchase.orderId && (
          <div className="row__desc pay-purchase__order">
            Order <span className="pay-mono">{purchase.orderId}</span>
            {purchase.tracking && (
              <>
                {' · '}
                {ORDER_STAGE_LABEL[purchase.tracking.stage]}
                {purchase.tracking.eta && purchase.tracking.stage !== 'delivered' ? `, arrives ${purchase.tracking.eta}` : ''}
                {purchase.tracking.trackingNumber ? ` · ${purchase.tracking.carrier ?? 'Tracking'} ${purchase.tracking.trackingNumber}` : ''}
              </>
            )}
          </div>
        )}
      </div>
      <div className="row__trail">
        <span className="pay-mono pay-purchase__amount">{money(purchase.charged ?? purchase.amount, purchase.currency)}</span>
        <span className={`badge${purchase.status === 'paid' ? ' badge--ok' : purchase.status === 'failed' || unsure ? ' badge--warn' : ''}`}>
          {unsure ? ORDER_STAGE_LABEL.problem : STATUS_LABEL[purchase.status]}
        </span>
      </div>
    </div>
  )
}

export function PaymentsPage(): JSX.Element {
  const [status, setStatus] = useState<PaymentsStatus | null>(null)
  const [replacing, setReplacing] = useState(false)
  const [waiverOpen, setWaiverOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Whether Eaon starts again by itself after a restart, and whether any purchase schedule needs it to.
  const [background, setBackground] = useState<{ supported: boolean; enabled: boolean } | null>(null)
  const [hasPurchaseSchedule, setHasPurchaseSchedule] = useState(false)

  useEffect(() => {
    void window.api.payments.status().then(setStatus)
    void window.api.app.background().then(setBackground, () => undefined)
    // Purchase schedules are routines on workers now; ones made as scheduled tasks before that still run too.
    let tasks = false
    let routines = false
    const update = (): void => setHasPurchaseSchedule(tasks || routines)
    const fromWorkers = (workers: { routines: { purchase?: unknown }[] }[]): void => {
      routines = workers.some((w) => w.routines.some((r) => Boolean(r.purchase)))
      update()
    }
    void window.api.scheduler.list().then((list) => {
      tasks = list.some((t) => Boolean(t.purchase) && t.enabled)
      update()
    }, () => undefined)
    void window.api.workers.list().then(fromWorkers, () => undefined)
    const offWorkers = window.api.workers.onChanged(fromWorkers)
    const offStatus = window.api.payments.onChanged(setStatus)
    return () => {
      offWorkers()
      offStatus()
    }
  }, [])

  const act = useCallback(async (fn: () => Promise<PaymentsStatus>): Promise<void> => {
    setError(null)
    try {
      setStatus(await fn())
    } catch (e) {
      setError(errorText(e))
    }
  }, [])

  if (!status) return <></>
  const { card, currency, limits, spent } = status
  // Purchases happen only while Eaon runs: after a restart (a computer update) it has to start again by itself.
  // A purchase schedule's free orders need no card, so payments being off doesn't stop them.
  const keepsBuying = status.effectiveMode === 'auto' || hasPurchaseSchedule

  const pickMode = (mode: PaymentsMode): void => {
    // Automatic goes through the waiver unless the current one is already accepted.
    if (mode === 'auto' && !status.waiverCurrent) {
      setWaiverOpen(true)
      return
    }
    void act(() => window.api.payments.setMode(mode))
  }

  const setLimit = (key: keyof PaymentLimits, value: number): void => void act(() => window.api.payments.setLimits({ [key]: value }))

  const modeDescription =
    status.effectiveMode === 'auto'
      ? `The agent buys on its own when a purchase fits your limits. Anything over them asks you first.`
      : status.effectiveMode === 'approve'
        ? 'Before every purchase you see who, what and how much, and nothing is paid until you approve.'
        : 'The agent can’t pay for anything.'

  return (
    <>
      <p className="settings__lede">
        Let Eaon and your workers pay for things with a card you save here, like a coffee order, tickets or a subscription. Approve each purchase, or let them buy
        on their own within limits you set.
      </p>

      <Section label="Card">
        <Card>
          {card && !replacing ? (
            <div className="pay-saved">
              <CardFace
                label={card.label}
                last4={card.last4}
                brand={card.brand}
                name={card.nameOnCard}
                expiry={`${String(card.expMonth).padStart(2, '0')}/${String(card.expYear).slice(-2)}`}
              />
              <div className="pay-saved__body">
                <div className="row__title pay-card">
                  <CreditCard size={15} strokeWidth={1.9} />
                  {card.brand} •••• {card.last4}
                </div>
                <div className="row__desc">
                  {card.label} · {card.nameOnCard} · expires {String(card.expMonth).padStart(2, '0')}/{String(card.expYear).slice(-2)}
                </div>
                <div className="pay-saved__actions">
                  <button className="btn btn--sm" onClick={() => setReplacing(true)}>
                    Replace
                  </button>
                  <button className="btn btn--sm btn--ghost" aria-label="Remove card" onClick={() => void act(() => window.api.payments.removeCard())}>
                    <Trash2 size={13} strokeWidth={1.9} />
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <CardForm
              onSaved={(next) => {
                setStatus(next)
                setReplacing(false)
              }}
              onCancel={card ? () => setReplacing(false) : undefined}
            />
          )}
        </Card>
      </Section>

      <Section label="Purchases">
        <Card>
          <Row title="When the agent wants to buy something" description={modeDescription}>
            <Segmented<PaymentsMode>
              value={status.effectiveMode}
              onChange={pickMode}
              options={[
                { value: 'off', label: 'Off' },
                { value: 'approve', label: 'Ask me' },
                { value: 'auto', label: 'Automatic' }
              ]}
            />
          </Row>
          {status.waiver && status.waiverCurrent && (
            <Row
              title="Automatic purchases terms"
              description={`Accepted ${new Date(status.waiver.acceptedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}. Withdrawing turns automatic purchases off.`}
            >
              <button className="btn btn--sm" onClick={() => void act(() => window.api.payments.revokeWaiver())}>
                Withdraw
              </button>
            </Row>
          )}
          {!card && <Row title="Add a card first" description="Payments stay off until there is a card to pay with." />}
          {keepsBuying && background?.supported && !background.enabled && (
            <Row
              title="Keep buying after a restart"
              description="Automatic and scheduled purchases happen only while Eaon is running. Turn this on and Eaon starts in the background when you log in, so a computer update or restart doesn’t stop them. A purchase cut off by a restart is never made twice."
            >
              <Switch
                label="Keep buying after a restart"
                checked={false}
                onChange={(enabled) => void window.api.app.setBackground(enabled).then(setBackground, (e: unknown) => setError(errorText(e)))}
              />
            </Row>
          )}
        </Card>
        {error && <p className="pay-error pay-error--page">{error}</p>}
      </Section>

      <Section label="Automatic limits">
        <Card>
          <Row title="Each purchase" description="Largest single purchase the agent may make without asking">
            <LimitInput label="Each purchase" value={limits.perPurchase} currency={currency} onCommit={(v) => setLimit('perPurchase', v)} />
          </Row>
          <Row title="Each day" description={`Spent today: ${money(spent.today, currency)}`}>
            <LimitInput label="Each day" value={limits.perDay} currency={currency} onCommit={(v) => setLimit('perDay', v)} />
          </Row>
          <Row title="Each month" description={`Spent this month: ${money(spent.month, currency)}`}>
            <LimitInput label="Each month" value={limits.perMonth} currency={currency} onCommit={(v) => setLimit('perMonth', v)} />
          </Row>
        </Card>
      </Section>

      <Section label="History">
        <Card>
          {status.purchases.length === 0 ? (
            <Row title="No purchases yet" description="Everything the agent pays for is listed here, approved or automatic." />
          ) : (
            status.purchases.map((p) => <PurchaseRow key={p.id} purchase={p} />)
          )}
        </Card>
      </Section>

      <WaiverModal
        open={waiverOpen}
        onClose={() => setWaiverOpen(false)}
        onAccepted={(next) => {
          setStatus(next)
          setWaiverOpen(false)
        }}
      />
    </>
  )
}
