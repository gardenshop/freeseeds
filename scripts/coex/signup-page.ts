// GFS-WA-COEX-009. Embedded Signup page for coexistence onboarding of the secondary Business-app number.
// Public identifiers only (app id, configuration id) plus a one-time state. The authorization code is never shown:
// it goes once, same-origin, with the state and the returned asset ids, to /coex/signup/complete, where the Worker
// exchanges it server-side (scripts/coex/onboarding.ts).

export const SIGNUP_PATH = "/coex/signup";

const APP_ID = /^\d{10,20}$/;
const GRAPH_VERSION = /^v\d{2}\.\d$/;
const STATE = /^[A-Za-z0-9_-]{43}$/;

export type SignupConfig = { appId?: string; configId?: string; graphVersion?: string };

/** Problems that keep the page from being served (fail closed, no partial page). */
export function signupConfigProblems(config: SignupConfig, forbiddenAppIds: readonly string[]): string[] {
  const problems: string[] = [];
  if (!APP_ID.test(config.appId ?? "")) problems.push("SIGNUP_APP_ID_MISSING");
  else if (forbiddenAppIds.includes(config.appId!)) problems.push("SIGNUP_APP_IS_THE_PRODUCTION_APP");
  if (!APP_ID.test(config.configId ?? "")) problems.push("SIGNUP_CONFIG_ID_MISSING");
  if (!GRAPH_VERSION.test(config.graphVersion ?? "")) problems.push("SIGNUP_GRAPH_VERSION_MISSING");
  return problems;
}

export function signupPageHtml(config: Required<SignupConfig>, nonce: string, state: string): string {
  const launch = {
    config_id: config.configId,
    response_type: "code",
    override_default_response_type: true,
    extras: { setup: {}, featureType: "whatsapp_business_app_onboarding" }
  };
  const NL = "\\n";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>GFS Coexistence onboarding (staging)</title>
<style nonce="${nonce}">body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#1d2b1f}
button{font:inherit;padding:12px 20px;border:0;border-radius:8px;background:#1f7a3a;color:#fff;cursor:pointer}
button:disabled{background:#8a9a8d}ol li{margin:4px 0}#out{white-space:pre-wrap;background:#f2f5f2;padding:12px;border-radius:8px;min-height:3em}</style>
</head><body>
<h1>Connect the secondary WhatsApp Business app number</h1>
<p>Staging only. App ${config.appId}. Only the onboarding result is sent to the Get Free Seeds staging server.</p>
<ol><li>Use WhatsApp Business app 2.24.17 or later on the secondary phone.</li>
<li>Choose <b>Connect your existing WhatsApp Business app</b>.</li>
<li>Scan the QR code shown by Meta in the Business app and confirm.</li>
<li><b>Decline</b> sharing chat history.</li></ol>
<button id="go" disabled>Start onboarding</button>
<h2>Result</h2><div id="out">Waiting.</div>
<script nonce="${nonce}">
(function(){
  var out=document.getElementById('out'), go=document.getElementById('go'), ids=null, sent=false, STATE=${JSON.stringify(state)};
  function show(t){ out.textContent=t; }
  function complete(code){
    if(sent) return; sent=true; show('Completing onboarding on the server...');
    fetch('/coex/signup/complete',{method:'POST',credentials:'omit',headers:{'content-type':'application/json'},
      body:JSON.stringify({state:STATE,code:code,waba_id:ids&&ids.waba_id,phone_number_id:ids&&ids.phone_number_id,business_id:ids&&ids.business_id})})
      .then(function(r){ return r.json().then(function(j){ return [r.status,j]; }); })
      .then(function(x){ var j=x[1]; show((x[0]===200?'Onboarding complete.':'Onboarding stopped: '+(j.error||x[0]))
        +'${NL}Status: '+(j.status||'-')+'${NL}WABA id: '+(j.waba_id||'-')+'${NL}Phone number id: '+(j.phone_number_id||'-')
        +(j.error_code?'${NL}Code: '+j.error_code:'')+(j.problems?'${NL}Problems: '+j.problems.join(', '):'')); })
      .catch(function(){ show('Could not reach the staging server. Tell the operator; do not retry.'); });
  }
  window.fbAsyncInit=function(){ FB.init({appId:${JSON.stringify(config.appId)},autoLogAppEvents:true,xfbml:false,version:${JSON.stringify(config.graphVersion)}}); go.disabled=false; };
  window.addEventListener('message',function(event){
    if(!/^https:\\/\\/([a-z0-9-]+\\.)*facebook\\.com$/.test(event.origin)) return;
    var data; try{ data=JSON.parse(event.data); }catch(e){ return; }
    if(!data||data.type!=='WA_EMBEDDED_SIGNUP') return;
    var d=data.data||{};
    if(data.event==='FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'||data.event==='FINISH'){
      ids={waba_id:d.waba_id||null,phone_number_id:d.phone_number_id||null,business_id:d.business_id||null};
      show('Meta finished ('+data.event+'). WABA id: '+(ids.waba_id||'not returned')+', phone number id: '+(ids.phone_number_id||'not returned')+'.');
    } else if(data.event==='CANCEL'){ show('Cancelled at step: '+(d.current_step||'unknown')); }
    else if(data.event==='ERROR'){ show('Error '+(d.error_code||'')+': '+(d.error_message||'')+'${NL}Session: '+(d.session_id||'')); }
  });
  go.addEventListener('click',function(){
    go.disabled=true; show('Meta window open. Follow the steps there.');
    FB.login(function(r){
      var code=r&&r.authResponse&&r.authResponse.code;
      if(!code){ show(out.textContent+'${NL}No authorization returned (closed or cancelled).'); go.disabled=false; return; }
      var tries=0; (function wait(){ if(ids||tries>=20) return complete(code); tries++; setTimeout(wait,250); })();
    }, ${JSON.stringify(launch)});
  });
})();
</script>
<script nonce="${nonce}" async defer crossorigin="anonymous" src="https://connect.facebook.net/en_US/sdk.js"></script>
</body></html>`;
}

export function signupResponse(config: SignupConfig, forbiddenAppIds: readonly string[], state = ""): Response {
  const problems = signupConfigProblems(config, forbiddenAppIds);
  if (!STATE.test(state)) problems.push("SIGNUP_STATE_MISSING");
  if (problems.length) return Response.json({ error: "COEX_SIGNUP_REFUSED", problems }, { status: 503 });
  const nonce = crypto.randomUUID().replace(/-/g, "");
  return new Response(signupPageHtml(config as Required<SignupConfig>, nonce, state), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}' https://connect.facebook.net; style-src 'nonce-${nonce}'; connect-src 'self' https://*.facebook.com https://connect.facebook.net; frame-src https://*.facebook.com; img-src https://*.facebook.com https://*.fbcdn.net data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    }
  });
}
