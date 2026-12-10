import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { extractDomain } from "../config.js";
import { isSocialOrDirectoryDomain } from "../db/repository.js";
import type { AuditCheckResult, LeadGroup } from "../types.js";

async function fetchMobilePageSpeed(url: string): Promise<number | null> {
  try {
    const key = process.env.PAGESPEED_API_KEY?.trim();
    const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
    endpoint.searchParams.set("url", url);
    endpoint.searchParams.set("strategy", "mobile");
    if (key) endpoint.searchParams.set("key", key);

    const res = await fetch(endpoint.toString(), { signal: AbortSignal.timeout(25000) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      lighthouseResult?: { categories?: { performance?: { score?: number } } };
    };
    const rawScore = json.lighthouseResult?.categories?.performance?.score;
    return typeof rawScore === "number" ? Math.round(rawScore * 100) : null;
  } catch {
    return null;
  }
}

export function isNoSiteUrl(website: string): boolean {
  const trimmed = website.trim();
  if (!trimmed) return true;
  const domain = extractDomain(trimmed);
  if (!domain) return true;
  return isSocialOrDirectoryDomain(domain);
}

export async function auditWebsite(
  website: string,
  screenshotDir: string,
  existingBrowser?: Browser
): Promise<{ group: LeadGroup; audit: AuditCheckResult }> {
  if (isNoSiteUrl(website)) {
    return {
      group: "no_site",
      audit: {
        url: website,
        reachable: false,
        httpStatus: null,
        hasHttps: false,
        isMobileFriendly: false,
        hasClickToCall: false,
        hasBookingOrCta: false,
        looksDated: false,
        hasBrokenAssets: false,
        mobilePageSpeed: null,
        loadTimeMs: null,
        failedChecks: ["no_website"],
        topProblems: [
          {
            title: "No dedicated business website",
            plainExplanation: "Customers searching for your business online cannot find a dedicated website with your services, reviews, and contact details.",
            businessCost: "High-intent local searchers click a competitor who has a clear site and phone button.",
          },
        ],
        desktopScreenshotPath: null,
        mobileScreenshotPath: null,
        pageTitle: "",
        copyrightYear: null,
      },
    };
  }

  const normalizedUrl = website.startsWith("http") ? website : `https://${website}`;
  fs.mkdirSync(screenshotDir, { recursive: true });
  const desktopShot = path.join(screenshotDir, "desktop.png");
  const mobileShot = path.join(screenshotDir, "mobile.png");

  const ownsBrowser = !existingBrowser;
  const browser = existingBrowser ?? (await chromium.launch({ headless: true }));

  try {
    // 1. Desktop audit (realistic Chrome User-Agent + HTTP fallback on TLS failure)
    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      ignoreHTTPSErrors: true,
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" },
    });
    const page = await desktopCtx.newPage();
    let httpStatus: number | null = null;
    let reachable = false;
    let loadTimeMs: number | null = null;
    let finalUrl = normalizedUrl;

    const start = Date.now();
    try {
      const response = await page.goto(normalizedUrl, { waitUntil: "domcontentloaded", timeout: 18000 });
      httpStatus = response?.status() ?? null;
      finalUrl = page.url();
      reachable = httpStatus !== null && httpStatus < 400;
      await page.waitForTimeout(1500);
      loadTimeMs = Date.now() - start;
    } catch {
      // Retry once over plain HTTP if HTTPS handshake failed
      if (normalizedUrl.startsWith("https://")) {
        try {
          const httpUrl = normalizedUrl.replace(/^https:\/\//i, "http://");
          const response = await page.goto(httpUrl, { waitUntil: "commit", timeout: 14000 });
          httpStatus = response?.status() ?? null;
          finalUrl = page.url();
          reachable = httpStatus !== null && httpStatus < 400;
          await page.waitForTimeout(1500);
          loadTimeMs = Date.now() - start;
        } catch {
          reachable = false;
          loadTimeMs = Date.now() - start;
        }
      } else {
        reachable = false;
        loadTimeMs = Date.now() - start;
      }
    }

    const hasHttps = finalUrl.startsWith("https://");
    let pageTitle = "";
    let hasClickToCall = false;
    let hasBookingOrCta = false;
    let looksDated = false;
    let hasBrokenAssets = false;
    let copyrightYear: number | null = null;

    if (reachable) {
      await page.screenshot({ path: desktopShot, fullPage: false });
      const domSignals = await page.evaluate(() => {
        const title = document.title || "";
        const telLinks = document.querySelectorAll('a[href^="tel:"]').length;
        const buttonsAndLinks = Array.from(document.querySelectorAll("a, button"));
        const ctaPattern = /(book|quote|estimate|schedule|appointment|call now|free quote|get a quote|request)/i;
        const hasCta = buttonsAndLinks.some((el) => ctaPattern.test((el.textContent || "").trim()));

        const imgs = Array.from(document.querySelectorAll("img"));
        const brokenImgs = imgs.filter((img) => img.complete && img.naturalWidth === 0).length;
        const brokenRatio = imgs.length > 0 ? brokenImgs / imgs.length : 0;

        const bodyText = document.body?.innerText || "";
        const yearMatches = Array.from(bodyText.matchAll(/(?:©|copyright)\s*(?:20\d{2}\s*[-–]\s*)?(20\d{2})/gi));
        const years = yearMatches.map((m) => Number(m[1])).filter((y) => y >= 2000 && y <= 2030);
        const latestYear = years.length > 0 ? Math.max(...years) : null;

        const hasTableLayout = document.querySelectorAll("table").length >= 3 && !document.querySelector("meta[name='viewport']");
        const hasDeprecatedTags = document.querySelectorAll("font, center, marquee").length > 0;

        return {
          title,
          hasClickToCall: telLinks > 0,
          hasCta,
          brokenRatio,
          latestYear,
          looksDated: hasTableLayout || hasDeprecatedTags || (latestYear !== null && latestYear <= 2021),
        };
      });

      pageTitle = domSignals.title;
      hasClickToCall = domSignals.hasClickToCall;
      hasBookingOrCta = domSignals.hasCta;
      looksDated = domSignals.looksDated;
      hasBrokenAssets = domSignals.brokenRatio >= 0.25;
      copyrightYear = domSignals.latestYear;
    }
    await desktopCtx.close();

    // 2. Mobile audit
    let isMobileFriendly = false;
    if (reachable) {
      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        ignoreHTTPSErrors: true,
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1",
        extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" },
      });
      const mPage = await mobileCtx.newPage();
      try {
        await mPage.goto(finalUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
        await mPage.waitForTimeout(1200);
        await mPage.screenshot({ path: mobileShot, fullPage: false });
        isMobileFriendly = await mPage.evaluate(() => {
          const hasViewport = Boolean(document.querySelector('meta[name="viewport"]'));
          const overflow = document.documentElement.scrollWidth > window.innerWidth + 12;
          return hasViewport && !overflow;
        });
      } catch {
        isMobileFriendly = false;
      }
      await mobileCtx.close();
    }

    // 3. Mobile PageSpeed score (public API, graceful null fallback)
    const mobilePageSpeed = reachable ? await fetchMobilePageSpeed(finalUrl) : null;

    // 4. Evaluate the 6 weak-site checks from Section 5
    const failedChecks: string[] = [];
    const topProblems: AuditCheckResult["topProblems"] = [];

    if (!reachable) {
      failedChecks.push("broken_site");
      topProblems.push({
        title: "Website failed to load cleanly",
        plainExplanation: `Your site returned ${httpStatus ? `HTTP ${httpStatus}` : "a connection error"} when tested.`,
        businessCost: "Potential customers leave immediately and call the next listing on Google Maps.",
      });
    }
    if (!hasHttps) {
      failedChecks.push("no_https");
      topProblems.push({
        title: "No HTTPS security certificate",
        plainExplanation: "Browsers show a 'Not Secure' warning next to your web address.",
        businessCost: "First-time visitors hesitate to share their phone number or request a quote.",
      });
    }
    if (mobilePageSpeed !== null && mobilePageSpeed < 50) {
      failedChecks.push("slow_mobile_pagespeed");
      topProblems.push({
        title: `Slow mobile speed (${mobilePageSpeed}/100)`,
        plainExplanation: `Google PageSpeed scores the mobile site at ${mobilePageSpeed}/100.`,
        businessCost: "Most local visitors are on phones and bounce before the page finishes loading.",
      });
    } else if (mobilePageSpeed === null && loadTimeMs !== null && loadTimeMs > 6000) {
      failedChecks.push("slow_mobile_pagespeed");
      topProblems.push({
        title: `Slow page load (${(loadTimeMs / 1000).toFixed(1)}s)`,
        plainExplanation: "The site took over 6 seconds to become ready during testing.",
        businessCost: "Visitors on mobile data abandon slow pages and pick a faster competitor.",
      });
    }
    if (reachable && !isMobileFriendly) {
      failedChecks.push("not_mobile_friendly");
      topProblems.push({
        title: "Not optimized for phone screens",
        plainExplanation: "The layout overflows or lacks proper mobile scaling on a 390px phone screen.",
        businessCost: "Phone visitors have to pinch and zoom just to read your services.",
      });
    }
    if (reachable && !hasClickToCall && !hasBookingOrCta) {
      failedChecks.push("no_call_or_booking_cta");
      topProblems.push({
        title: "No tap-to-call or booking button",
        plainExplanation: "There is no clickable phone link or clear quote/booking button visible on the page.",
        businessCost: "Visitors on phones can't tap to call you in one step when they need help.",
      });
    }
    if (reachable && looksDated) {
      failedChecks.push("dated_design");
      topProblems.push({
        title: "Outdated website presentation",
        plainExplanation: copyrightYear
          ? `The site still shows a ${copyrightYear} copyright and older layout patterns.`
          : "The layout uses older web patterns compared to top-ranking local competitors.",
        businessCost: "Customers often judge the quality of the business by how current its website looks.",
      });
    }
    if (reachable && hasBrokenAssets) {
      failedChecks.push("broken_pages_or_images");
      topProblems.push({
        title: "Broken images or page elements",
        plainExplanation: "Multiple images failed to load properly during the audit.",
        businessCost: "Broken visuals reduce trust right when a visitor is deciding whether to call.",
      });
    }

    const group: LeadGroup = !reachable || failedChecks.length >= 2 ? "weak_site" : "decent_site";

    return {
      group,
      audit: {
        url: finalUrl,
        reachable,
        httpStatus,
        hasHttps,
        isMobileFriendly,
        hasClickToCall,
        hasBookingOrCta,
        looksDated,
        hasBrokenAssets,
        mobilePageSpeed,
        loadTimeMs,
        failedChecks,
        topProblems: topProblems.slice(0, 3),
        desktopScreenshotPath: fs.existsSync(desktopShot) ? desktopShot : null,
        mobileScreenshotPath: fs.existsSync(mobileShot) ? mobileShot : null,
        pageTitle,
        copyrightYear,
      },
    };
  } finally {
    if (ownsBrowser) {
      await browser.close();
    }
  }
}
