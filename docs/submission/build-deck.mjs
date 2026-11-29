// Renders pitch-deck.html to pitch-deck.pdf: node docs/submission/build-deck.mjs
import { chromium } from "@playwright/test";

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(new URL("pitch-deck.html", import.meta.url).href);

// A slide whose content runs past its edge would be cut off silently.
const overflowing = await page.$$eval("section", (slides) =>
  slides.flatMap((slide, i) => {
    const { bottom, right } = slide.getBoundingClientRect();
    const cut = [...slide.querySelectorAll("*:not(.source):not(.page)")].some((el) => {
      const box = el.getBoundingClientRect();
      return box.bottom > bottom - 44 || box.right > right;
    });
    return cut ? [i + 1] : [];
  }),
);

await page.pdf({
  path: new URL("pitch-deck.pdf", import.meta.url).pathname,
  printBackground: true,
  preferCSSPageSize: true,
});
await browser.close();
if (overflowing.length) throw new Error(`Slides too full: ${overflowing.join(", ")}`);
console.log("Wrote docs/submission/pitch-deck.pdf");
