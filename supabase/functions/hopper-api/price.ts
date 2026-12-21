// HOP-47: the price on a product page, read from the page's own markup when Hopper fetches it. No model, no extra
// request. In order: schema.org Product JSON-LD (offers.price, or lowPrice for a range), then product:price / og:price
// meta tags, then itemprop="price" microdata. A price is a snapshot of the day it was read, so it keeps that date.
// Pure: tests/price_check.mjs runs it under Node.

export type Price = { amount: number; currency: string | null; from?: boolean; source: "json-ld" | "meta" | "microdata" };

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== "string") return null;
  // "1,299.00", "1.299,00", "£24", "24.5"
  let s = v.replace(/[^\d.,]/g, "");
  if (!s) return null;
  if (/,\d{1,2}$/.test(s) && !/\.\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const cur = (v: unknown) => typeof v === "string" && /^[A-Za-z]{3}$/.test(v.trim()) ? v.trim().toUpperCase() : null;

function fromOffer(o: any): Price | null {
  if (!o || typeof o !== "object") return null;
  if (Array.isArray(o)) {
    const all = o.map(fromOffer).filter(Boolean) as Price[];
    if (!all.length) return null;
    const low = all.reduce((a, b) => (b.amount < a.amount ? b : a));
    return all.length > 1 && all.some((p) => p.amount !== low.amount) ? { ...low, from: true } : low;
  }
  const spec = Array.isArray(o.priceSpecification) ? o.priceSpecification[0] : o.priceSpecification;
  const amount = num(o.price) ?? num(spec?.price);
  const currency = cur(o.priceCurrency) ?? cur(spec?.priceCurrency);
  if (amount != null) return { amount, currency, source: "json-ld" };
  const low = num(o.lowPrice);
  if (low != null) return { amount: low, currency, from: num(o.highPrice) !== low, source: "json-ld" };
  if (o.offers) return fromOffer(o.offers);
  return null;
}

function products(x: any, out: any[] = []): any[] {
  if (!x || typeof x !== "object") return out;
  if (Array.isArray(x)) { for (const y of x) products(y, out); return out; }
  const t = x["@type"];
  if ((Array.isArray(t) ? t : [t]).some((v) => v === "Product" || v === "ProductGroup")) out.push(x);
  if (x["@graph"]) products(x["@graph"], out);
  return out;
}

export function readPrice(html: string): Price | null {
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: any;
    try { data = JSON.parse(m[1].trim()); } catch (_) { continue; }
    for (const p of products(data)) {
      const got = fromOffer(p.offers) ?? (p.hasVariant ? fromOffer((Array.isArray(p.hasVariant) ? p.hasVariant : [p.hasVariant]).map((v: any) => v.offers).flat()) : null);
      if (got) return got;
    }
  }
  const meta = (k: string) => {
    const m = html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${k}["'][^>]*content=["']([^"']*)["']`, "i"))
      ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name|itemprop)=["']${k}["']`, "i"));
    return m ? m[1] : undefined;
  };
  for (const k of ["product:price:amount", "og:price:amount"]) {
    const amount = num(meta(k));
    if (amount != null) return { amount, currency: cur(meta(k.replace("amount", "currency"))), source: "meta" };
  }
  const ip = num(meta("price"));
  if (ip != null) return { amount: ip, currency: cur(meta("priceCurrency")), source: "microdata" };
  return null;
}
