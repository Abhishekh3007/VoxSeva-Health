// Read-only public-key checks. Never prints keys, tokens, user data, or patient rows.
import { readFileSync } from 'node:fs';
const config = Object.fromEntries(readFileSync('.env','utf8').split(/\r?\n/).filter(line => /^[A-Z_]+=/.test(line)).map(line => {
  const at = line.indexOf('='); return [line.slice(0,at),line.slice(at+1).trim().replace(/^['"]|['"]$/g,'')];
}));
const url = config.VITE_SUPABASE_URL, key = config.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Both public Supabase settings are required');
const headers = { apikey:key, 'Content-Type':'application/json' };
for (const [name, endpoint, body] of [
  ['anonymous registry read','/rest/v1/patients?select=id&limit=1',null],
  ['anonymous scoped RPC','/rest/v1/rpc/resolve_registry_patient',{p_id:'P102'}],
  ['auth settings','/auth/v1/settings',null],
]) {
  try {
    const response = await fetch(url + endpoint,{headers,method:body ? 'POST':'GET',body:body ? JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
    const data = await response.json();
    console.log(JSON.stringify({check:name,status:response.status,code:data?.code, ...(name === 'auth settings' ? {disable_signup:data.disable_signup,anonymous_enabled:data.external?.anonymous_users} : {})}));
  } catch (error) { console.log(JSON.stringify({check:name,error:error.cause?.code ?? error.name})); process.exitCode=1; }
}
