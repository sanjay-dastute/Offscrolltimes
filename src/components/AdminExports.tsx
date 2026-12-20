import { CTA,H2 } from '#/lib/uiKit'

export function AdminExports(){
  return <section className="max-w-2xl"><h2 className={H2}>Delivery print list</h2><p className="mt-3 text-graphite-soft">Download confirmed paid subscribers, including prepaid subscriptions waiting to start. The PDF uses the latest saved delivery details, with three addresses per page. Expired, cancelled, refunded and unpaid subscriptions are excluded. For a specific dispatch, print address labels from its inventory edition.</p><div className="mt-6 rounded-2xl border border-graphite bg-paper p-6"><a className={`${CTA} inline-flex text-center`} href="/api/admin/dispatch?format=pdf">Download current delivery PDF</a></div></section>
}
