import { chromium } from "playwright";
import type { RawLead } from "../types.js";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function jitter(minMs: number, maxMs: number): number {
  return Math.floor(minMs + Math.random() * (maxMs - minMs));
}

export interface MapsDiscoverOptions {
  niche: string;
  city: string;
  country: string;
  limit?: number;
  onProgress?: (msg: string) => void;
}

/**
 * Human-paced local Playwright Chromium Google Maps discovery.
 * Politely handles consent banners, scrolls gently with random jitter,
 * and stops immediately if a CAPTCHA/unusual-traffic gate appears.
 */
export async function discoverLeadsFromMaps(opts: MapsDiscoverOptions): Promise<RawLead[]> {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 40);
  const log = opts.onProgress ?? (() => {});
  const query = `${opts.niche} in ${opts.city}, ${opts.country}`;
  const searchUrl = `https://www.google.com/maps/search/${encodeURIComponent(query)}?hl=en`;

  log(`Launching local Chromium for "${query}" (target: up to ${limit} listings)...`);
  const browser = await chromium.launch({
    headless: true,
    args: ["--lang=en-US"],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 860 },
      locale: "en-US",
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });
    const page = await context.newPage();

    await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
    await sleep(jitter(1800, 2800));

    // Dismiss Google EU consent screen if shown
    const consentBtn = page.locator('button:has-text("Accept all"), button:has-text("Reject all")').first();
    if (await consentBtn.isVisible().catch(() => false)) {
      log("Dismissing Google consent prompt...");
      await consentBtn.click().catch(() => {});
      await sleep(jitter(1500, 2500));
    }

    // Check for CAPTCHA / block
    const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 1000) || "");
    if (/unusual traffic|detected unusual|recaptcha|verify you are human/i.test(bodyText)) {
      throw new Error("Google Maps presented an anti-bot/CAPTCHA gate. Stopping immediately (respecting anti-goals).");
    }

    // Gently scroll the results feed to load up to `limit` cards
    const feed = page.locator('div[role="feed"]').first();
    if (!(await feed.isVisible({ timeout: 10000 }).catch(() => false))) {
      log("Results feed not visible; trying to read visible place links...");
    } else {
      let prevCount = 0;
      for (let scrollStep = 0; scrollStep < 10; scrollStep++) {
        const count = await page.locator('div[role="feed"] a[href*="/maps/place/"]').count();
        log(`Loaded ${count} candidate listings...`);
        if (count >= limit) break;
        if (count === prevCount && scrollStep > 2) break;
        prevCount = count;
        await feed.evaluate((el) => el.scrollBy(0, 700));
        await sleep(jitter(1100, 1900));
      }
    }

    // Collect unique place URLs & names from feed
    const placeLinks = await page.evaluate((maxItems) => {
      const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/maps/place/"]'));
      const seen = new Set<string>();
      const out: Array<{ name: string; url: string }> = [];
      for (const a of anchors) {
        const href = a.href;
        const name = (a.getAttribute("aria-label") || a.textContent || "").trim();
        if (!href || !name || seen.has(href)) continue;
        seen.add(href);
        out.push({ name, url: href });
        if (out.length >= maxItems) break;
      }
      return out;
    }, limit);

    log(`Found ${placeLinks.length} unique place cards. Reading details at human pace...`);
    const results: RawLead[] = [];

    for (let i = 0; i < placeLinks.length; i++) {
      const item = placeLinks[i]!;
      try {
        await page.goto(item.url, { waitUntil: "domcontentloaded", timeout: 18000 });
        await sleep(jitter(1200, 2000));

        const details = await page.evaluate(() => {
          const title = document.querySelector("h1")?.textContent?.trim() || "";
          const address =
            document.querySelector('button[data-item-id="address"]')?.textContent?.trim() ||
            document.querySelector('[aria-label^="Address:"]')?.getAttribute("aria-label")?.replace(/^Address:\s*/i, "") ||
            "";
          const phone =
            document.querySelector('button[data-item-id^="phone:"]')?.textContent?.trim() ||
            document.querySelector('[aria-label^="Phone:"]')?.getAttribute("aria-label")?.replace(/^Phone:\s*/i, "") ||
            "";
          const websiteAnchor = document.querySelector<HTMLAnchorElement>('a[data-item-id="authority"]');
          const website = websiteAnchor?.href || "";

          const ratingEl = document.querySelector('div.F7nice span[aria-hidden="true"]');
          const rating = ratingEl ? parseFloat(ratingEl.textContent || "") : null;

          const reviewsLabel =
            document.querySelector('div.F7nice span[aria-label*="review"]')?.getAttribute("aria-label") || "";
          const reviewsMatch = reviewsLabel.replace(/,/g, "").match(/(\d+)/);
          const reviewCount = reviewsMatch ? parseInt(reviewsMatch[1]!, 10) : null;

          const pageText = document.body?.innerText || "";
          const isClosed = /permanently closed|temporarily closed/i.test(pageText.slice(0, 1500));

          // Extract any visible short review snippet & recency
          const recencyMatch = pageText.match(/\b(\d+\s+(?:days?|weeks?|months?|years?)\s+ago|a\s+(?:day|week|month|year)\s+ago)\b/i);
          const latestReviewDate = recencyMatch ? recencyMatch[1]! : "";

          const quoteEls = Array.from(document.querySelectorAll("span.wiI7pd"))
            .map((el) => (el.textContent || "").trim())
            .filter((t) => t.length >= 25 && t.length <= 220)
            .slice(0, 2);

          return {
            title,
            address: address.replace(/^[^\w\d]+/, "").trim(),
            phone: phone.replace(/^[^\+\d]+/, "").trim(),
            website,
            rating: Number.isFinite(rating) ? rating : null,
            reviewCount,
            isClosed,
            latestReviewDate,
            reviewQuotes: quoteEls,
          };
        });

        results.push({
          business_name: details.title || item.name,
          niche: opts.niche,
          city: opts.city,
          country: opts.country,
          address: details.address,
          phone: details.phone,
          website: details.website,
          rating: details.rating,
          review_count: details.reviewCount,
          latest_review_date: details.latestReviewDate,
          hours: "",
          services: [],
          review_quotes: details.reviewQuotes,
          source_url: item.url,
          maps_rank: i + 1,
          is_closed: details.isClosed,
          email: "",
          email_source: "",
        });
        log(`[${i + 1}/${placeLinks.length}] ${details.title || item.name} (${details.website ? "has site" : "NO SITE"})`);
      } catch {
        log(`[${i + 1}/${placeLinks.length}] Skipped ${item.name} (timeout)`);
      }
    }

    return results;
  } finally {
    await browser.close();
  }
}
