// Real browser/build/IndexedDB and speech adapters; speech engines and connected HTTP are stand-ins.
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { translate } from "../../src/shared/localization";
import type { Language } from "../../src/shared/contracts";
const ORIGIN = "https://voxseva.test";
function installEngine() {
  const heard: string[] = [];
  class Engine {
    onstart: (() => void) | null = null; onresult: ((event: object) => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null; onend: (() => void) | null = null;
    start() {
      setTimeout(() => {
        this.onstart?.(); const next = heard.shift() ?? "error:no-speech";
        if (next.startsWith("error:")) this.onerror?.({ error: next.slice(6) });
        else this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, length: 1, 0: { transcript: next } }] });
        this.onend?.();
      },20);
    }
    stop() { this.onend?.(); } abort() { this.onend?.(); }
  }
  // Deterministic synthesis exercises the adapter without implying audible hardware playback.
  const synthesis = { getVoices: () => [{lang:"kn-IN",name:"Test Kannada"},{lang:"en-IN",name:"Test English"}],
    speak: (u: { onstart?: () => void; onend?: () => void }) => { u.onstart?.(); setTimeout(() => u.onend?.(),5); },
    cancel: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
  Object.defineProperty(window,"speechSynthesis",{value:synthesis,configurable:true});
  Object.assign(window,{SpeechRecognition:Engine,webkitSpeechRecognition:Engine,heard});
}
async function open(page: Page, language: Language = "kn-IN", connected = false, setup = installEngine, start = true) {
  const build = path.resolve(connected ? "dist-e2e-connected" : "dist-e2e");
  await page.route(ORIGIN + "/**", route => {
    const file = path.join(build,new URL(route.request().url()).pathname);
    return route.fulfill({path: existsSync(file) && statSync(file).isFile() ? file : path.join(build,"index.html")});
  });
  await page.addInitScript(setup); await page.goto(ORIGIN);
  if (language === "en-IN") await page.getByRole("combobox").selectOption(language);
  if (start) await page.getByRole("button",{name:new RegExp("^"+translate(language,"Begin visit"))}).click();
}
async function say(page: Page, text: string, language: Language = "kn-IN") {
  await expect(page.locator(".assistant-status")).toHaveText(translate(language,"Ready"));
  await page.evaluate(text => (window as unknown as {heard:string[]}).heard.push(text),text);
  const names = [translate(language,"Start listening"),translate(language,"Speak correction or confirmation")];
  await page.getByRole("button",{name:new RegExp("^("+names.join("|")+")$")}).click();
  await expect(page.locator(".worker-message").last()).toHaveText(text);
  await expect(page.locator("#typed-turn")).toBeEnabled();
}
async function review(page: Page, language: Language = "kn-IN", category = "household") {
  for (const text of [language === "kn-IN" ? "ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು" : "P one zero two",
    language === "kn-IN" ? "ಲಕ್ಷ್ಮಿ" : "Lakshmi", category, language === "kn-IN" ? "ಜ್ವರ ಇಲ್ಲ" : "No fever reported",
    "skip","skip","skip","skip","skip","skip","skip"]) await say(page,text,language);
  await expect(page.getByRole("heading",{name:translate(language,"Review before saving")})).toBeVisible();
}
async function confirmAndSubmit(page: Page, language: Language = "kn-IN") {
  await say(page,language === "kn-IN" ? "ವಿವರಗಳನ್ನು ದೃಢಪಡಿಸಿ" : "Confirm details",language);
  await expect(page.locator(".assistant-status")).toHaveText(translate(language,"Ready"));
  // Separate submit command. A click is allowed only after explicit voice confirmation.
  await page.getByRole("button",{name:translate(language,"Save visit"),exact:true}).click();
}

for (const language of ["kn-IN","en-IN"] as const) {
  test(language + ": wrong names, no-vitals capture, correction, save and refresh", async ({page}) => {
    await open(page,language);
    await say(page,"P102",language);
    await expect(page.getByText(/Lakshmi|ಲಕ್ಷ್ಮಿ/)).toHaveCount(0);
    await say(page,"Meena",language); await say(page,"yes",language);
    await expect(page.getByRole("heading",{name:language === "kn-IN" ? "ರೋಗಿಯ ಗುರುತು ಪರಿಶೀಲನೆ" : "Verify patient identity"})).toBeVisible();
    await say(page,language === "kn-IN" ? "ಲಕ್ಷ್ಮಿ" : "Lakshmi",language);
    for (const text of ["household","No fever reported","skip","skip","skip","skip","skip","skip","skip"]) await say(page,text,language);
    await page.getByLabel(translate(language,"Manual correction or response")).fill("Confirm details");
    await page.getByRole("button",{name:translate(language,"Send"),exact:true}).click();
    await expect(page.getByRole("button",{name:translate(language,"Save visit"),exact:true})).toBeDisabled();
    await say(page,"Confirm details",language);
    await say(page,"change observations to No fever; sleep discussed",language);
    await expect(page.getByRole("button",{name:translate(language,"Save visit"),exact:true})).toBeDisabled();
    await confirmAndSubmit(page,language);
    await expect(page.getByRole("heading",{name:translate(language,"Visit Saved Successfully")})).toBeVisible();
    await page.reload();
    await expect(page.getByText("1 ಉಳಿದಿವೆ")).toBeVisible();
    await page.locator(".chat-history summary").click();
    await page.getByRole("button",{name:/P102/}).click();
    await expect(page.getByText("No fever; sleep discussed",{exact:true})).toBeVisible();
  });
}
test("maternal and immunisation prompts preserve reported services", async ({page}) => {
  await open(page,"en-IN"); await review(page,"en-IN","maternal newborn");
  await say(page,"change services to Feeding support provided","en-IN");
  await confirmAndSubmit(page,"en-IN");
  await expect(page.getByRole("heading",{name:"Visit Saved Successfully"})).toBeVisible();
  await page.getByRole("button",{name:/Start another visit/}).click();
  await review(page,"en-IN","immunisation");
  await say(page,"change services to Vaccine record checked; appointment arranged","en-IN");
  await confirmAndSubmit(page,"en-IN");
  await expect(page.getByText("2 saved")).toBeVisible();
});

// No real account credentials are used by this simulated connected-mode browser test.
async function mockConnected(page: Page, approved: boolean) {
  const rows: Record<string,unknown>[] = []; let loseResponse = true;
  await page.addInitScript(() => localStorage.setItem("sb-example-auth-token",JSON.stringify({
    access_token:"worker-test-token",refresh_token:"test-refresh",token_type:"bearer",expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,
    user:{id:"11111111-1111-4111-8111-111111111111",email:"worker@example.test",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},is_anonymous:false,created_at:"2026-11-30T00:00:00Z"}
  })));
  await page.route("https://example.supabase.co/**",async route => {
    const url = new URL(route.request().url()), body = route.request().postDataJSON();
    const respond = (data:unknown,status=200) => route.fulfill({status,contentType:"application/json",body:JSON.stringify(data)});
    if (url.pathname.endsWith("/is_active_asha")) return respond(approved);
    if (!approved) return respond({message:"Active ASHA membership required"},403);
    if (url.pathname.endsWith("/resolve_registry_patient")) return respond(body.p_id === "P102");
    if (url.pathname.endsWith("/verify_registry_patient")) return respond(["Lakshmi","ಲಕ್ಷ್ಮಿ"].includes(body.p_name) ? {
      verificationId:"22222222-2222-4222-8222-222222222222",patient:{id:"P102",name:"ಲಕ್ಷ್ಮಿ",nameEn:"Lakshmi",village:"Byrasandra"}} : null);
    if (url.pathname.endsWith("/submit_verified_visit")) {
      const v = body.p_visit, previous = rows.find(r => r.client_submission_id === v.submissionId);
      if (previous) return respond(previous);
      rows.push({id:"33333333-3333-4333-8333-333333333333",owner_id:"11111111-1111-4111-8111-111111111111",
        patient_id:v.patientId,visit_date:v.visitDate,category:v.category,observations:v.observations,
        bp_systolic:null,bp_diastolic:null,glucose_value:null,glucose_context:null,follow_up_date:null,
        visit_notes:null,created_at:new Date().toISOString(),verified_at:new Date().toISOString(),client_submission_id:v.submissionId});
      if (loseResponse) { loseResponse=false; return respond({message:"Response lost after commit"},504); }
      return respond(rows[0]);
    }
    if (url.pathname.endsWith("/visits")) return respond(url.searchParams.has("id") ? rows[0] ?? null : rows);
    return respond({message:"Unexpected endpoint"},403);
  });
  return rows;
}
test("connected UI rejects an unapproved worker",async ({page}) => {
  await mockConnected(page,false); await open(page,"kn-IN",true,installEngine,false);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button",{name:/^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/})).toBeDisabled();
  await expect(page.locator("#typed-turn")).toHaveCount(0);
});
test("connected UI retries a lost commit response once and retrieves after refresh",async ({page}) => {
  const rows=await mockConnected(page,true); await open(page,"en-IN",true); await review(page,"en-IN");
  await confirmAndSubmit(page,"en-IN");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Visit Saved Successfully"})).toHaveCount(0);
  await expect(page.locator("#typed-turn")).toBeDisabled();
  await page.getByRole("button",{name:"Retry saving the same confirmed visit"}).click();
  await expect(page.getByRole("heading",{name:"Visit Saved Successfully"})).toBeVisible(); expect(rows).toHaveLength(1);
  await page.reload(); await expect(page.getByText("1 ಉಳಿದಿವೆ")).toBeVisible();
  await page.locator(".chat-history summary").click(); await page.getByRole("button",{name:/P102/}).click();
  await expect(page.getByText("No fever reported",{exact:true})).toBeVisible();
});
for (const [failure,message] of [["not-allowed","Microphone permission was denied"],["network","may need the internet"],["no-speech","No speech was heard"]]) {
  test("explains microphone "+failure+" and keeps typed fallback", async ({page}) => {
    await open(page,"en-IN");
    await page.evaluate(text => (window as unknown as {heard:string[]}).heard.push(text),"error:"+failure);
    await expect(page.locator(".assistant-status")).toHaveText("Ready");
    await page.getByRole("button",{name:"Start listening"}).click();
    await expect(page.getByText(new RegExp(message)).first()).toBeVisible();
    await expect(page.getByLabel("Manual correction or response")).toBeEnabled();
  });
}
