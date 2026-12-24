// GFS-WA-COEX-008. Static Embedded Signup page for coexistence onboarding of the secondary Business-app number.
// Public identifiers only (app id, configuration id). The page sends nothing to our server: the authorization code
// is never displayed, stored or exchanged here; the owner reads only the WABA / phone number ids the flow returns.

export const SIGNUP_PATH = "/coex/signup";

const APP_ID = /^\d{10,20}$/;
const GRAPH_VERSION = /^v\d{2}\.\d$/;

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

export function signupPageHtml(config: Required<SignupConfig>, nonce: string): string {
  const launch = {
    config_id: config.configId,
    response_type: "code",
    override_default_response_type: true,
    extras: { setup: {}, featureType: "whatsapp_business_app_onboarding" }
  };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>GFS Coexistence onboarding (staging)</title>
<style nonce="${nonce}">body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#1d2b1f}
button{font:inherit;padding:12px 20px;border:0;border-radius:8px;background:#1f7a3a;color:#fff;cursor:pointer}
button:disabled{background:#8a9a8d}ol li{margin:4px 0}#out{white-space:pre-wrap;background:#f2f5f2;padding:12px;border-radius:8px;min-height:3em}</style>
</head><body>
<h1>Connect the secondary WhatsApp Business app number</h1>
<p>Staging only. App ${config.appId}. Nothing on this page is sent to Get Free Seeds servers.</p>
<ol><li>Use WhatsApp Business app 2.24.17 or later on the secondary phone.</li>
<li>Choose <b>Connect your existing WhatsApp Business app</b>.</li>
<li>Scan the QR code shown by Meta in the Business app and confirm.</li>
<li><b>Decline</b> sharing chat history.</li></ol>
<button id="go" disabled>Start onboarding</button>
<h2>Result</h2><div id="out">Waiting.</div>
<script nonce="${nonce}">
(function(){
  var out=document.getElementById('out'), go=document.getElementById('go');
  function show(t){ out.textContent=t; }
  window.fbAsyncInit=function(){ FB.init({appId:${JSON.stringify(config.appId)},autoLogAppEvents:true,xfbml:false,version:${JSON.stringify(config.graphVersion)}}); go.disabled=false; };
  window.addEventListener('message',function(event){
    if(!/^https:\\/\\/([a-z0-9-]+\\.)*facebook\\.com$/.test(event.origin)) return;
    var data; try{ data=JSON.parse(event.data); }catch(e){ return; }
    if(!data||data.type!=='WA_EMBEDDED_SIGNUP') return;
    var d=data.data||{};
    if(data.event==='FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'||data.event==='FINISH'){
      show('Finished ('+data.event+').\\nWABA id: '+(d.waba_id||'not returned')+'\\nPhone number id: '+(d.phone_number_id||'not returned')+'\\nBusiness id: '+(d.business_id||'not returned')+'\\nSend these ids to the operator. Do not share any code.');
    } else if(data.event==='CANCEL'){ show('Cancelled at step: '+(d.current_step||'unknown')); }
    else if(data.event==='ERROR'){ show('Error '+(d.error_code||'')+': '+(d.error_message||'')+'\\nSession: '+(d.session_id||'')); }
  });
  go.addEventListener('click',function(){
    go.disabled=true; show('Meta window open. Follow the steps there.');
    FB.login(function(r){ if(!(r&&r.authResponse&&r.authResponse.code)&&out.textContent.indexOf('Finished')<0) show(out.textContent+'\\nNo authorization returned (closed or cancelled).'); go.disabled=false; }, ${JSON.stringify(launch)});
  });
})();
</script>
<script nonce="${nonce}" async defer crossorigin="anonymous" src="https://connect.facebook.net/en_US/sdk.js"></script>
</body></html>`;
}

export function signupResponse(config: SignupConfig, forbiddenAppIds: readonly string[]): Response {
  const problems = signupConfigProblems(config, forbiddenAppIds);
  if (problems.length) return Response.json({ error: "COEX_SIGNUP_REFUSED", problems }, { status: 503 });
  const nonce = crypto.randomUUID().replace(/-/g, "");
  return new Response(signupPageHtml(config as Required<SignupConfig>, nonce), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-content-type-options": "nosniff",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}' https://connect.facebook.net; style-src 'nonce-${nonce}'; connect-src https://*.facebook.com https://connect.facebook.net; frame-src https://*.facebook.com; img-src https://*.facebook.com https://*.fbcdn.net data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    }
  });
}
