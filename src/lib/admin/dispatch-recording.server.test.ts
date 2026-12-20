import { expect,it } from 'vitest'
import { createTestD1 } from '../lifecycle/testing'
import { recordCompletedDispatches } from './store.server'
import { registerCustomerCheckout,saveCustomerCheckoutDetails,applyCustomerPaymentSucceeded } from '../customer/store.server'

process.env.AUDIT_CHAIN_SECRET='test-audit-secret'
it('marks a copy fulfilled once the edition dispatch date passes, exactly once',async()=>{
  const db=createTestD1(),paidAt=Date.parse('2026-11-10T10:00:00Z'),dispatch=Date.parse('2026-11-25T04:30:00Z')
  for(const [id,months] of [['annual',12],['monthly',1]] as const){
    await registerCustomerCheckout(db,{id,userId:id,planId:id,planName:id,durationMonths:months,quantity:1,currency:'INR',amountMinor:19900,now:paidAt})
    await saveCustomerCheckoutDetails(db,{id,userId:id,email:id+'@example.com',address:{name:id,line1:'1 Road',city:'Pune',postalCode:'411001',country:'IN'},now:paidAt})
    await applyCustomerPaymentSucceeded(db,{id,payerUserId:id,paymentId:'pay_'+id,paidAt,now:paidAt})
  }
  await db.prepare("UPDATE customer_subscriptions SET renewal_enabled=0 WHERE id='monthly'").run()
  await db.prepare("INSERT INTO editions(id,label,issue_number,eligibility_cutoff_at,dispatch_at,copies_available,printed_copies,status,created_at,updated_at) VALUES('ed1','November issue',1,?,?,50,50,'draft',?,?)").bind(dispatch-86400000,dispatch,paidAt,paidAt).run()
  expect(await recordCompletedDispatches(db,dispatch-1000)).toBe(0)
  expect(await recordCompletedDispatches(db,dispatch+1000)).toBe(2)
  expect(await recordCompletedDispatches(db,dispatch+2000)).toBe(0)
  const rows=(await db.prepare('SELECT id,copies_fulfilled,copies_total,status FROM customer_subscriptions ORDER BY id').all()).results
  expect(rows).toMatchObject([{id:'annual',copies_fulfilled:1,copies_total:12,status:'active'},{id:'monthly',copies_fulfilled:1,copies_total:1,status:'completed'}])
})
