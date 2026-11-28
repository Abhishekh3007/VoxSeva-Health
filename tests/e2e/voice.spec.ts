// Real browser, real build, real IndexedDB, and the app's own speech adapter. Only the
// recognition engine is a stand-in: Chrome's engine needs a microphone and Google's service.
// Check the real microphone by hand (docs/TEST_PLAN.md).
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const ORIGIN = "https://voxseva.test"; // https, so the page counts as secure
const BUILD = path.resolve("dist-e2e");

// Each microphone start "hears" the next entry. "error:<code>" makes the engine fail.
function installEngine() {
  const heard: string[] = [];
  class Engine {
    onstart: (() => void) | null = null;
    onresult: ((event: object) => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    start() {
      setTimeout(() => {
        this.onstart?.();
        const next = heard.shift() ?? "error:no-speech";
        if (next.startsWith("error:")) this.onerror?.({ error: next.slice(6) });
        else {
          const result = { isFinal: true, length: 1, 0: { transcript: next } };
          this.onresult?.({ resultIndex: 0, results: [result] });
        }
        this.onend?.();
      }, 20);
    }
    stop() {
      this.onend?.();
    }
    abort() {
      this.onend?.();
    }
  }
  Object.assign(window, { SpeechRecognition: Engine, webkitSpeechRecognition: Engine, heard });
}

async function open(page: Page, setup: () => void = installEngine) {
  await page.route(`${ORIGIN}/**`, (route) => {
    const file = path.join(BUILD, new URL(route.request().url()).pathname);
    const found = existsSync(file) && statSync(file).isFile();
    return route.fulfill({ path: found ? file : path.join(BUILD, "index.html") });
  });
  await page.addInitScript(setup);
  await page.goto(ORIGIN);
  await page.getByRole("button", { name: /Begin visit/ }).click();
}

async function say(page: Page, button: string, words: string) {
  await page.evaluate((text) => (window as unknown as { heard: string[] }).heard.push(text), words);
  // The microphone stays closed while the assistant is talking.
  await expect(page.locator(".assistant-status")).toHaveText("Ready");
  await page.getByRole("button", { name: button }).click();
}

async function selectPatient(page: Page) {
  await say(page, "Speak patient name", "Lakshmi");
  await expect(page.getByRole("button", { name: /Lakshmi/ })).toBeVisible();
  await say(page, "Speak patient name", "yes");
  await expect(page.getByRole("heading", { name: "Tell me about this visit" })).toBeVisible();
}

test("records by voice, corrects a value, saves once and keeps it after a refresh", async ({ page }) => {
  await open(page);
  await selectPatient(page);
  await say(page, "Start listening", "BP 120 by 80 sugar 110 fasting follow up 2099-12-04");
  await say(page, "Start listening", "yes");
  await expect(page.getByRole("heading", { name: "Review before saving" })).toBeVisible();

  await page.getByRole("button", { name: "Make a correction" }).click();
  await say(page, "Start listening", "change sugar to 115");
  await expect(page.getByText("115 mg/dL", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Confirm details/ }).click();
  await page.getByRole("button", { name: /Save visit/ }).click();
  await expect(page.getByRole("heading", { name: "Visit Saved Successfully" })).toBeVisible();
  await expect(page.getByText("1 saved")).toBeVisible();

  await page.reload();
  await expect(page.getByText("1 saved")).toBeVisible();
});

test("explains a denied microphone and keeps typing available", async ({ page }) => {
  await open(page);
  await say(page, "Speak patient name", "error:not-allowed");
  await expect(page.getByText(/Microphone permission was denied/).first()).toBeVisible();
  await expect(page.getByLabel("Manual correction or response")).toBeVisible();
});

test("explains a lost connection", async ({ page }) => {
  await open(page);
  await say(page, "Speak patient name", "error:network");
  await expect(page.getByText(/may need the internet/).first()).toBeVisible();
});

test("explains an unsupported browser and keeps typing available", async ({ page }) => {
  await open(page, () => {
    Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
  });
  await page.getByRole("button", { name: "Speak patient name" }).click();
  await expect(page.getByText(/Speech recognition is unavailable/).first()).toBeVisible();
  await expect(page.getByLabel("Manual correction or response")).toBeVisible();
});
