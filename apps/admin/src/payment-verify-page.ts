// GFS-SIMPLE-PAYMENT-001. One screen for "I saw this money in my account": one Transaction ID and one Confirm Payment button per row.
// The server applies every payment guard; the click is the administrator's attestation that the credit was checked.
export const PAYMENT_VERIFY_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirm received payments</title>
<style>body{font:15px system-ui,sans-serif;margin:16px;color:#172b1f}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccd8cf;padding:6px;text-align:left}input[type=text]{width:100%;box-sizing:border-box;padding:8px;font-size:1rem}button{padding:10px 14px;font-weight:600;min-height:44px}.bad{color:#9b1c1c}.good{color:#14632f}@media(max-width:720px){th:nth-child(2),td:nth-child(2){display:none}}</style></head><body>
<nav><a href="/">Return to Admin</a></nav><h1>Confirm received payments</h1>
<p>Check the credit (amount and method) in your Garden Shop account history, enter its Transaction ID and press Confirm Payment. Pressing it records that you verified the credit.</p>
<p id="status" role="status"></p>
<table><thead><tr><th>Order</th><th>Method</th><th>Total Payable</th><th>Receipt</th><th>Transaction ID (TID)</th><th></th><th>Result</th></tr></thead><tbody id="rows"></tbody></table>
<section id="late" hidden><h2>Receipts sent after the request expired</h2><p>These pictures were not saved. Check your account statement and the customer's WhatsApp chat. Nothing here can be marked paid.</p><ul id="latelist"></ul></section>
<script>
const $=id=>document.getElementById(id);let items=[],csrf='';
const cell=(row,value)=>{const td=row.insertCell();if(value instanceof Node)td.appendChild(value);else td.textContent=value;return td};
const pattern=/^[A-Za-z0-9][A-Za-z0-9._:\\/-]{3,79}$/;
async function load(){csrf=(await(await fetch('/api/csrf')).json()).csrfToken;const data=await(await fetch('/api/payments/verify-queue')).json();items=data.payments||[];const body=$('rows');body.textContent='';
for(const item of items){const row=body.insertRow();
cell(row,item.orderNumber+(item.kind==='EVIDENCE_MISSING'?' (already paid, evidence missing)':''));cell(row,item.method);
const amount=document.createElement('strong');amount.textContent='Rs.'+Number(item.amountPkr).toLocaleString('en-PK');cell(row,amount);
const link=document.createElement('a');link.textContent='Open';link.target='_blank';link.href='/api/orders/'+encodeURIComponent(item.orderId)+'/receipts/'+encodeURIComponent(item.receiptId)+'/preview';cell(row,link);
const reference=document.createElement('input');reference.type='text';reference.maxLength=80;reference.autocomplete='off';reference.setAttribute('aria-label','Transaction ID (TID)');reference.value=item.reference||'';reference.readOnly=!!item.reference;item.input=reference;cell(row,reference);
const button=document.createElement('button');button.type='button';button.textContent='Confirm Payment \\u2013 Rs.'+Number(item.amountPkr).toLocaleString('en-PK');button.disabled=!item.methodVerified;item.button=button;cell(row,button);
item.result=cell(row,item.methodVerified?'':'Receiving account not verified');
button.onclick=()=>confirmPayment(item)}
const late=data.lateReceipts||[];$('late').hidden=!late.length;const list=$('latelist');list.textContent='';for(const entry of late){const line=document.createElement('li');line.textContent=entry.orderNumber+' \\u00b7 Rs.'+entry.amountPkr+' \\u00b7 '+String(entry.sentAt).slice(0,16).replace('T',' ')+' UTC';list.appendChild(line)}
$('status').textContent=items.length+' payments waiting'}
async function confirmPayment(item){const tid=String(item.input.value||'').trim().replace(/\\s+/g,'');
if(!pattern.test(tid)||tid.toUpperCase()===String(item.orderNumber).replace(/\\s+/g,'').toUpperCase()){item.result.textContent='Enter the genuine Transaction ID.';item.result.className='bad';return}
item.button.disabled=true;item.result.className='';item.result.textContent='Confirming\\u2026';
const response=await fetch('/api/payments/'+encodeURIComponent(item.paymentId)+'/confirm',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify({orderId:item.orderId,reference:tid})});
const data=await response.json().catch(()=>({}));
if(response.ok){item.result.textContent='Paid';item.result.className='good';item.input.readOnly=true}else{item.result.textContent=data.message||data.error||'Not confirmed';item.result.className='bad';item.button.disabled=false}}
load().catch(()=>{$('status').textContent='Could not load payments.'});
</script></body></html>`;
