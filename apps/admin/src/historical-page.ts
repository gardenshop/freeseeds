export const HISTORICAL_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Historical orders</title>
<style>body{font:15px system-ui,sans-serif;margin:16px;color:#172b1f}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccd8cf;padding:5px;text-align:left}.bar{display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin:10px 0}button{padding:9px 14px;font-weight:600}input,select{padding:6px}#groups span{display:inline-block;border:1px solid #ccd8cf;padding:4px 8px;margin:2px}#reason{min-width:min(480px,90vw)}</style></head><body>
<h1>Historical orders: owner confirmation</h1>
<p>Confirm only what you know happened. This records your statement. It adds no transaction ID, tracking number or date, sends nothing, and cannot be undone.</p>
<div id="groups"></div>
<div class="bar"><label>Orders<br><select id="type"><option value="cod">Confirmed COD</option><option value="receipt">Advance with receipt</option><option value="approved">Approved, evidence missing</option><option value="single">Advance without receipt (one at a time)</option></select></label>
<label>From<br><input type="date" id="from"></label><label>To<br><input type="date" id="to"></label><button id="load">Show</button><button id="all">Tick all shown</button></div>
<div class="bar"><label><input type="checkbox" class="dim" value="PAYMENT" checked> Payment received</label><label><input type="checkbox" class="dim" value="DISPATCH" checked> Dispatched</label><label><input type="checkbox" class="dim" value="DELIVERY" checked> Delivered</label></div>
<div class="bar"><label>Why evidence is missing<br><input id="reason" value="Historical order: confirmation was not recorded in Admin at the time."></label><button id="preview">Preview and confirm</button></div>
<p id="status" role="status"></p>
<table><thead><tr><th></th><th>Order</th><th>Date</th><th>City</th><th>Status</th><th>Amount (Rs.)</th><th>Result</th></tr></thead><tbody id="rows"></tbody></table>
<script>
const $=id=>document.getElementById(id);let orders=[],csrf='';
const post=async(path,body)=>{const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify(body)});return{ok:response.ok,data:await response.json()}};
async function summary(){const data=await(await fetch('/api/historical/summary')).json();const root=$('groups');root.textContent='';for(const[name,count]of Object.entries(data.groups||{})){const chip=document.createElement('span');chip.textContent=name.replaceAll('_',' ').toLowerCase()+': '+count;root.appendChild(chip)}const rates=data.rates||{},percent=value=>typeof value==='number'?(value*100).toFixed(1)+'%':'unknown';for(const[label,value]of[['confirmed with evidence',percent(rates.verifiedConfirmation)+' of '+rates.denominatorOrderRequests+' order requests'],['abandoned',percent(rates.abandonment)+' of '+rates.denominatorMaturedOrderRequests+' requests older than a day'],['returned to origin',percent(rates.returnToOrigin)]]){const chip=document.createElement('span');chip.textContent=label+': '+value;root.appendChild(chip)}}
async function load(){const query=new URLSearchParams({type:$('type').value,from:$('from').value,to:$('to').value});const data=await(await fetch('/api/historical/candidates?'+query)).json();orders=data.orders||[];const body=$('rows');body.textContent='';
for(const order of orders){const row=body.insertRow();const tick=document.createElement('input');tick.type='checkbox';order.tick=tick;row.insertCell().appendChild(tick);for(const value of[order.order_number,order.created,order.city||'',order.state,order.amountPkr])row.insertCell().textContent=value;order.result=row.insertCell()}
$('status').textContent=orders.length+' orders shown'+(orders.length===data.limit?' (first '+data.limit+'; confirm these, then press Show again)':'')}
$('load').onclick=load;$('all').onclick=()=>orders.forEach(order=>order.tick.checked=true);
$('preview').onclick=async()=>{const chosen=orders.filter(order=>order.tick.checked);const dimensions=[...document.querySelectorAll('.dim:checked')].map(box=>box.value);const selection={orderIds:chosen.map(order=>order.id),dimensions};
const plan=await post('/api/historical/preview',selection);if(!plan.ok){$('status').textContent=plan.data.message||plan.data.error;return}
for(const item of plan.data.orders){const order=chosen.find(entry=>entry.id===item.orderId);if(order)order.result.textContent=item.eligible?'Will confirm: '+item.apply.join(', '):item.reason}
if(!plan.data.eligibleCount){$('status').textContent='Nothing eligible in this selection.';return}
if(!confirm('You are confirming '+plan.data.eligibleCount+' orders worth Rs.'+plan.data.totalPkr+' ('+dimensions.join(', ')+'). Payment attested: Rs.'+plan.data.paymentTotalPkr+'. This cannot be undone. Continue?'))return;
const done=await post('/api/historical/confirm',{...selection,reason:$('reason').value,confirmation:plan.data.confirmation});
$('status').textContent=done.ok?done.data.confirmedOrders+' orders confirmed. Audit reference: '+done.data.batchId:(done.data.message||done.data.error);if(done.ok){await summary();for(const order of chosen){if(order.result.textContent.startsWith('Will')){order.result.textContent='Confirmed';order.tick.checked=false;order.tick.disabled=true}}}};
fetch('/api/csrf').then(response=>response.json()).then(data=>{csrf=data.csrfToken;return summary()}).then(load).catch(()=>{$('status').textContent='Could not load.'});
</script></body></html>`;
