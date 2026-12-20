import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { SiteHeader } from '#/components/SiteHeader'
import { SiteFooter } from '#/components/Faq'
import { CTA, H2 } from '#/lib/uiKit'

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open(): void
      on(event: 'payment.failed', callback: (response: unknown) => void): void
    }
  }
}

type State = 'form' | 'creating' | 'paying' | 'verifying' | 'success' | 'failed' | 'cancelled'
type Quote = { currency: string; subtotalMinor: number; durationDiscountMinor: number; offerDiscountMinor: number; referralDiscountMinor: number; shippingMinor: number; totalMinor: number }
type Country = { code: string; name: string }

const money = (value: number, currency: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(value / 100)

export const Route = createFileRoute('/checkout/razorpay')({
  validateSearch: (s: Record<string, unknown>) => ({
    duration: Math.max(1, Number(s.duration ?? 1) || 1),
    quantity: Math.max(1, Number(s.quantity ?? 1) || 1),
    country: typeof s.country === 'string' ? s.country : 'IN',
    code: typeof s.code === 'string' ? s.code : '',
    referral: typeof s.referral === 'string' ? s.referral : '',
  }),
  component: Checkout,
})

function Checkout() {
  const search = Route.useSearch()
  const [state, setState] = useState<State>('form')
  const [csrf, setCsrf] = useState('')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [countries, setCountries] = useState<Country[]>([])
  const [country, setCountry] = useState(search.country)
  const [referral, setReferral] = useState(search.referral)
  const [error, setError] = useState('')
  const [gift, setGift] = useState(false)
  const idempotency = useRef(crypto.randomUUID())
  const checkoutScript = useRef<Promise<void> | null>(null)

  useEffect(() => {
    void fetch('/api/session').then(async r => await r.json() as { csrf?: string }).then(r => setCsrf(r.csrf ?? ''))
    void fetch('/api/pricing?catalog=1').then(async r => r.ok ? await r.json() as { countries?: Country[] } : null).then(r => {
      if (!r?.countries?.length) return
      setCountries(r.countries)
      if (!r.countries.some(c => c.code === search.country)) setCountry(r.countries[0].code)
    }).catch(() => undefined)
  }, [search.country])

  useEffect(() => {
    const qs = new URLSearchParams({ duration: String(search.duration), quantity: String(search.quantity), country, code: search.code, referral })
    void fetch(`/api/pricing?${qs}`).then(async r => ({ r, body: await r.json() as { quote?: Quote; error?: string } })).then(({ r, body }) => {
      if (r.ok && body.quote) {
        setQuote(body.quote)
        setError('')
      } else {
        setQuote(null)
        setError(body.error ?? 'Pricing is unavailable.')
      }
    }).catch(() => {
      setQuote(null)
      setError('Pricing is unavailable. Please retry.')
    })
  }, [country, referral, search.code, search.duration, search.quantity])

  function ensureRazorpay(): Promise<void> {
    if (window.Razorpay) return Promise.resolve()
    if (!checkoutScript.current) {
      checkoutScript.current = new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = 'https://checkout.razorpay.com/v1/checkout.js'
        script.async = true
        script.onload = () => window.Razorpay ? resolve() : reject(new Error('Razorpay checkout did not initialise.'))
        script.onerror = () => reject(new Error('Razorpay checkout could not be loaded. Check your connection and try again.'))
        document.head.appendChild(script)
      })
    }
    return checkoutScript.current
  }

  useEffect(() => { void ensureRazorpay().catch(() => undefined) }, [])

  async function call(action: 'create' | 'verify', body: Record<string, unknown>) {
    const response = await fetch('/api/razorpay/subscription', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, csrf, ...body }),
    })
    const result = await response.json() as Record<string, unknown>
    if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'Payment request failed.')
    return result
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!csrf) {
      location.assign(`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`)
      return
    }
    setState('creating')
    setError('')
    const form = new FormData(event.currentTarget)
    // Read the country from the submitted form so the customer's final checkout
    // selection always overrides any region selected on the previous page.
    const finalCountry = String(form.get('country') ?? '').toUpperCase()
    const address = Object.fromEntries(['name', 'line1', 'line2', 'city', 'region', 'postalCode', 'country'].map(key => [key, form.get(key)]))
    if (gift) address.name = form.get('recipientName')
    try {
      // Avoid creating an unused Razorpay subscription if its checkout script is unavailable.
      await ensureRazorpay()
      const order = await call('create', {
        idempotencyKey: idempotency.current,
        durationMonths: search.duration,
        quantity: search.quantity,
        countryCode: finalCountry,
        discountCode: search.code,
        referralCode: referral,
        email: form.get('email'),
        phone: form.get('phone'),
        address,
        acceptTerms: form.get('terms') === 'on',
        gift: gift ? { from: form.get('giftFrom'), message: form.get('giftMessage') } : null,
      })
      if (!window.Razorpay) throw new Error('Secure payment window did not load. Please retry.')
      setState('paying')
      const checkout = new window.Razorpay({
        key: order.keyId,
        subscription_id: order.subscriptionId,
        currency: order.currency,
        amount: order.amount,
        name: 'Offscroll Times',
        description: `${search.duration}-month subscription · ${search.quantity} copies`,
        prefill: { name: form.get('name'), email: form.get('email'), contact: form.get('phone') },
        theme: { color: '#f6c945' },
        modal: { ondismiss: () => setState('cancelled') },
        handler: async (payment: Record<string, string>) => {
          setState('verifying')
          try {
            const verified = await call('verify', payment)
            if (verified.status !== 'captured') throw new Error('Mandate authorisation is awaiting capture. Check your account in a moment.')
            setState('success')
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Mandate verification failed.')
            setState('failed')
          }
        },
      })
      checkout.on('payment.failed', () => {
        setError('Payment failed. No subscription has been activated. Please try again.')
        setState('failed')
      })
      checkout.open()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Payment could not be started.')
      setState('failed')
    }
  }

  if (state === 'success') return <><SiteHeader /><main className="mx-auto max-w-2xl px-5 py-24 text-center"><h1 className={H2}>Payment confirmed.</h1><p className="mt-4">Your subscription is active. Your receipt and expected dispatch are available in your account.</p><a className={`${CTA} mt-7`} href="/account">View account</a></main><SiteFooter /></>

  return <><SiteHeader /><main className="checkout-page mx-auto max-w-5xl px-4 py-12 md:py-20"><h1 className={H2}>Secure checkout</h1><p className="mt-3 text-graphite-soft">Razorpay securely collects payment details. Offscroll Times never stores raw card information.</p><div className="mt-8 grid gap-8 lg:grid-cols-[1fr_380px]"><form onSubmit={submit} className="grid gap-4 rounded-2xl border border-graphite bg-paper-raised p-6 md:grid-cols-2"><input required name="name" placeholder="Full name" autoComplete="name" className="rounded-xl border p-3" /><input required name="email" type="email" placeholder="Email" autoComplete="email" className="rounded-xl border p-3" /><input required name="phone" type="tel" placeholder="Phone number" autoComplete="tel" className="rounded-xl border p-3 md:col-span-2" /><label className="md:col-span-2"><span className="sr-only">Referral code</span><input value={referral} onChange={e => setReferral(e.target.value.toUpperCase())} placeholder="Referral code (optional)" className="w-full rounded-xl border p-3" /><small className="mt-1 block text-graphite-soft">For a first subscription only. A valid referral stacks with eligible plan and promotion discounts.</small></label><fieldset className="grid gap-3 rounded-xl border border-graphite p-4 md:col-span-2"><label className="flex items-center gap-3 font-bold"><input type="checkbox" checked={gift} onChange={e => setGift(e.target.checked)} />This subscription is a gift</label>{gift && <><p className="text-sm text-graphite-soft">Enter the recipient's delivery address below. Your receipt and account updates still go to you.</p><input required name="recipientName" placeholder="Recipient's full name" className="rounded-xl border p-3" /><input name="giftFrom" maxLength={100} placeholder="From (name shown to the recipient, optional)" className="rounded-xl border p-3" /><textarea name="giftMessage" maxLength={300} placeholder="Gift message (optional)" className="min-h-20 rounded-xl border p-3" /></>}</fieldset><input required name="line1" placeholder="Address line 1" autoComplete="address-line1" className="rounded-xl border p-3 md:col-span-2" /><input name="line2" placeholder="Address line 2 (optional)" autoComplete="address-line2" className="rounded-xl border p-3 md:col-span-2" /><input required name="city" placeholder="City / town" autoComplete="address-level2" className="rounded-xl border p-3" /><input required name="region" placeholder="State" autoComplete="address-level1" className="rounded-xl border p-3" /><input required name="postalCode" placeholder="Postcode / PIN code" autoComplete="postal-code" className="rounded-xl border p-3" /><select required name="country" value={country} onChange={e => setCountry(e.target.value)} className="rounded-xl border p-3">{countries.length ? countries.map(c => <option key={c.code} value={c.code}>{c.name}</option>) : <option value={country}>{country}</option>}</select><label className="flex items-start gap-3 md:col-span-2"><input required name="terms" type="checkbox" className="mt-1" /><span>I accept the <a className="underline" href="/policies/subscription">subscription terms</a>, <a className="underline" href="/policies/refund">cancellation policy</a> and <a className="underline" href="/policies/privacy">privacy policy</a>.</span></label><button disabled={!quote || ['creating', 'paying', 'verifying'].includes(state)} className={`${CTA} md:col-span-2`}>{state === 'creating' ? 'Creating secure order…' : state === 'verifying' ? 'Verifying payment…' : 'Continue to Razorpay'}</button>{error && <p role="alert" className="text-red-700 md:col-span-2">{error}</p>}{['failed', 'cancelled'].includes(state) && <button type="button" className="underline md:col-span-2" onClick={() => setState('form')}>Return and retry safely</button>}</form><aside className="rounded-2xl border-2 border-graphite bg-sun p-6"><h2 className="text-2xl font-bold">Order summary</h2><dl className="mt-5 grid gap-3"><div className="flex justify-between"><dt>Duration</dt><dd>{search.duration} months</dd></div><div className="flex justify-between"><dt>Copies each month</dt><dd>{search.quantity}</dd></div>{quote && <><div className="flex justify-between"><dt>Subtotal</dt><dd>{money(quote.subtotalMinor, quote.currency)}</dd></div><div className="flex justify-between"><dt>Discount</dt><dd>−{money(quote.durationDiscountMinor + quote.offerDiscountMinor, quote.currency)}</dd></div>{quote.referralDiscountMinor > 0 && <div className="flex justify-between"><dt>Referral discount</dt><dd>−{money(quote.referralDiscountMinor, quote.currency)}</dd></div>}<div className="flex justify-between"><dt>Delivery</dt><dd>{money(quote.shippingMinor, quote.currency)}</dd></div><div className="flex justify-between border-t pt-3 text-lg font-bold"><dt>Payable now</dt><dd>{money(quote.totalMinor, quote.currency)}</dd></div></>}</dl><p className="mt-5 text-sm">The full selected term is charged now. Your subscription starts on the scheduled 25th; the next automatic payment is due after your prepaid term ends.</p></aside></div></main><SiteFooter /></>
}
