// One screen for "I saw this money in my account". The server applies every payment guard per row.
export const PAYMENT_VERIFY_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirm received payments</title>
<style>body{font:15px system-ui,sans-serif;margin:16px;color:#172b1f}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccd8cf;padding:6px;text-align:left}input[type=text]{width:100%;box-sizing:border-box;padding:6px}button{padding:10px 16px;font-weight:600}#bar{display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin:12px 0}.bad{color:#9b1c1c}.good{color:#14632f}</style></head><body>
<nav><a href="/">Return to Admin</a></nav><h1>Confirm received payments</h1>
<p>Open your account statement. Tick only the payments you can see there, check the transaction ID against the receipt, then mark them paid.</p>
<div id="bar"><label>Statement checked<br><input type="text" id="statement" placeholder="JazzCash-statement-2026-12-08"></label><button id="submit">Mark selected paid</button><span id="status" role="status"></span></div>
<table><thead><tr><th></th><th>Order</th><th>Method</th><th>Amount (Rs.)</th><th>Receipt</th><th>Transaction ID</th><th>Result</th></tr></thead><tbody id="rows"></tbody></table>
<section id="late" hidden><h2>Receipts sent after the request expired</h2><p>These pictures were not saved. Check your account statement and the customer's WhatsApp chat. Nothing here can be marked paid.</p><ul id="latelist"></ul></section>
<script>
const $=id=>document.getElementById(id);let items=[],csrf='';
const cell=(row,value)=>{const td=row.insertCell();if(value instanceof Node)td.appendChild(value);else td.textContent=value;return td};
async function load(){csrf=(await(await fetch('/api/csrf')).json()).csrfToken;const data=await(await fetch('/api/payments/verify-queue')).json();items=data.payments||[];const body=$('rows');body.textContent='';
for(const item of items){const row=body.insertRow();const tick=document.createElement('input');tick.type='checkbox';tick.disabled=!item.methodVerified;item.tick=tick;cell(row,tick);
cell(row,item.orderNumber+(item.kind==='EVIDENCE_MISSING'?' (already paid, evidence missing)':''));cell(row,item.method);cell(row,item.amountPkr);
const link=document.createElement('a');link.textContent='Open';link.target='_blank';link.href='/api/orders/'+encodeURIComponent(item.orderId)+'/receipts/'+encodeURIComponent(item.receiptId)+'/preview';cell(row,link);
const reference=document.createElement('input');reference.type='text';reference.value=item.reference||'';reference.readOnly=!!item.reference;item.input=reference;cell(row,reference);
item.result=cell(row,item.methodVerified?'':'Receiving account not verified');}
const late=data.lateReceipts||[];$('late').hidden=!late.length;const list=$('latelist');list.textContent='';for(const entry of late){const line=document.createElement('li');line.textContent=entry.orderNumber+' · Rs.'+entry.amountPkr+' · '+String(entry.sentAt).slice(0,16).replace('T',' ')+' UTC';list.appendChild(line)}
$('status').textContent=items.length+' payments waiting'}
$('submit').onclick=async()=>{const chosen=items.filter(item=>item.tick.checked);if(!chosen.length||chosen.length>50){$('status').textContent='Tick 1 to 50 payments.';return}
const total=chosen.reduce((sum,item)=>sum+item.amountPkr,0);if(!confirm('Mark '+chosen.length+' payments (Rs.'+total+') as received?'))return;$('submit').disabled=true;
const response=await fetch('/api/payments/verify-received',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify({statementRef:$('statement').value,confirmation:'RECEIVED '+chosen.length,items:chosen.map(item=>({paymentId:item.paymentId,orderId:item.orderId,amountPkr:item.amountPkr,reference:item.input.value}))})});
const data=await response.json();$('submit').disabled=false;if(!response.ok){$('status').textContent=data.message||data.error;return}
for(const outcome of data.results){const item=chosen.find(entry=>entry.paymentId===outcome.paymentId);item.result.textContent=outcome.ok?'Paid':(outcome.message||outcome.error);item.result.className=outcome.ok?'good':'bad';if(outcome.ok){item.tick.checked=false;item.tick.disabled=true}}
$('status').textContent=data.results.filter(entry=>entry.ok).length+' of '+data.results.length+' marked paid'};
load().catch(()=>{$('status').textContent='Could not load payments.'});
</script></body></html>`;
