// HOP-47: the price read off a product page (supabase/functions/hopper-api/price.ts). Pure, no network.
// Run: node --experimental-strip-types tests/price_check.mjs
import { readPrice } from "../supabase/functions/hopper-api/price.ts";

let failed = 0;
const check = (ok, what, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(got)}`}`); if (!ok) failed++; };
const ld = (o) => `<html><head><script type="application/ld+json">${JSON.stringify(o)}</script></head></html>`;

let p = readPrice(ld({ "@context": "https://schema.org", "@type": "Product", name: "Mug", offers: { "@type": "Offer", price: "24.00", priceCurrency: "GBP" } }));
check(p?.amount === 24 && p.currency === "GBP" && p.source === "json-ld" && !p.from, "JSON-LD offer", p);
p = readPrice(ld({ "@graph": [{ "@type": "WebPage" }, { "@type": ["Product"], offers: [{ price: 30, priceCurrency: "usd" }, { price: 18.5, priceCurrency: "usd" }] }] }));
check(p?.amount === 18.5 && p.currency === "USD" && p.from === true, "several offers give the lowest, marked from", p);
p = readPrice(ld({ "@type": "Product", offers: { "@type": "AggregateOffer", lowPrice: "1.299,00", highPrice: "1.599,00", priceCurrency: "EUR" } }));
check(p?.amount === 1299 && p.from === true, "price range with European separators", p);
p = readPrice(ld({ "@type": "ProductGroup", hasVariant: [{ "@type": "Product", offers: { price: "12", priceCurrency: "GBP" } }] }));
check(p?.amount === 12, "product group variants", p);
p = readPrice(`<script type="application/ld+json">{ broken</script><meta property="product:price:amount" content="45.99"><meta property="product:price:currency" content="GBP">`);
check(p?.amount === 45.99 && p.currency === "GBP" && p.source === "meta", "meta tags after broken JSON-LD", p);
p = readPrice(`<meta content="9.5" property="og:price:amount">`);
check(p?.amount === 9.5 && p.currency === null, "og:price with content first, no currency", p);
p = readPrice(`<span><meta itemprop="price" content="1,250.00"><meta itemprop="priceCurrency" content="GBP"></span>`);
check(p?.amount === 1250 && p.source === "microdata", "microdata", p);
check(readPrice(ld({ "@type": "Article", headline: "Price of tea" })) === null, "an article has no price", null);
check(readPrice(ld({ "@type": "Product", offers: { price: "0", priceCurrency: "GBP" } })) === null, "a zero price is no price", null);

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
