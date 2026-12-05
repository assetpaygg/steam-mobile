import type {
  RawMarketActionHistoryEvent,
  RawMarketHistoryAsset,
  RawMarketHistoryResponse,
} from "../core/types.js";
import { getPriceValueAsInt } from "./prices.js";

// "-" = sale (item left, we were paid), "+" = purchase (e.g. a buy-order fill), else a listing
// created/cancelled event.
export type MarketHistoryEventType = "sale" | "purchase" | "listing_event";

// One rendered /market/myhistory row; field names as SCM-autoseller (CSFloat's extractHistoryEvents)
// uses them. Asset identity is only resolvable on sales/purchases — listing events have no hover data.
export interface MarketHistoryEvent {
  historyId: string; // history_row_<listingid>_<eventid>
  listingid: string;
  eventid: string;
  itemName: string;
  gameName: string;
  listedOn: string;
  actedOn: string;
  displayPrice: string;
  priceInCents: number;
  type: MarketHistoryEventType;
  marketName: string | null;
  appID: number | null;
  contextID: string | null;
  assetID: string | null;
  classID: string | null;
  instanceID: string | null;
  unOwnedContextID: string | null;
  unOwnedID: string | null;
  // When it happened and when the listing was made, ms since the epoch; null from the rendered page,
  // which only gave a day ("14 Jul").
  timeEvent: number | null;
  timeListing: number | null;
}

export interface MarketSale extends MarketHistoryEvent {
  type: "sale";
  receivedAmount: number;
}

export interface MarketPurchase extends MarketHistoryEvent {
  type: "purchase";
  paidAmount: number;
}

export interface MarketListingEvent extends MarketHistoryEvent {
  type: "listing_event";
}

export type MarketHistoryRow = MarketSale | MarketPurchase | MarketListingEvent;

// A row whose money cannot be trusted (a real price string that parses to 0 cents). It is kept out
// of sales/purchases/events so it can never book free money, and returned so the caller can record
// it and alert instead of the whole page failing on every read while the row stays in view.
export interface MarketHistoryMalformedRow {
  historyId: string;
  displayPrice: string;
  gainOrLoss: string;
  // zero_price: a price string that parses to 0. missing_price: a sale/purchase with no price at all.
  // other_currency: priced in another currency than the wallet's (e.g. rows from before the account's
  // currency changed), or in one whose markers are not recognized.
  reason: "zero_price" | "missing_price" | "other_currency";
}

export interface MarketHistory {
  // Every row in page order (newest first) — the interleaving that sales/purchases alone lose.
  events: MarketHistoryRow[];
  sales: MarketSale[];
  purchases: MarketPurchase[];
  listingEvents: MarketListingEvent[];
  malformed: MarketHistoryMalformedRow[];
  totalCount: number | undefined;
}

// Parse the rendered myhistory response. The norender=1 JSON variant is deliberately not used: it
// duplicates listings and misreports purchase amounts, while the rows carry an unambiguous +/-.
export function parseMarketHistory(body: RawMarketHistoryResponse): MarketHistory {
  const history: MarketHistory = {
    events: [],
    sales: [],
    purchases: [],
    listingEvents: [],
    malformed: [],
    totalCount: body.total_count,
  };
  if (!body.results_html) return history;
  const hovers = body.hovers ?? "";
  const assets = body.assets ?? {};
  const html = body.results_html.replace(/<!--[\s\S]*?-->/g, "");

  for (const row of findByClass(html, "market_listing_row", "market_recent_listing_row")) {
    const dates = findByClass(row.inner, "market_listing_listed_date");
    const itemName = textOf(row.inner, "market_listing_item_name");
    const gameName = textOf(row.inner, "market_listing_game_name");
    const actedOn = dates[0] ? elementText(dates[0]).trim() : "";
    const listedOn = dates[1] ? elementText(dates[1]).trim() : "";
    const displayPrice = textOf(row.inner, "market_listing_price").trim();
    const rowId = attrValue(row.attrs, "id") ?? "";

    const priceInCents = getPriceValueAsInt(displayPrice);
    const gainOrLoss = textOf(row.inner, "market_listing_gainorloss").trim();
    const type: MarketHistoryEventType =
      gainOrLoss === "-" ? "sale" : gainOrLoss === "+" ? "purchase" : "listing_event";

    const idMatch = rowId.match(/^history_row_(\d+)_(\d+)$/);
    if (!idMatch) continue;
    // A real price string parsing to 0, or a sale/purchase carrying no price, would silently book
    // free money — quarantine the row.
    if (priceInCents === 0 && (displayPrice || type !== "listing_event")) {
      history.malformed.push({
        historyId: rowId,
        displayPrice,
        gainOrLoss,
        reason: displayPrice ? "zero_price" : "missing_price",
      });
      continue;
    }
    const event: MarketHistoryEvent = {
      historyId: rowId,
      listingid: idMatch[1]!,
      eventid: idMatch[2]!,
      itemName,
      gameName,
      listedOn,
      actedOn,
      displayPrice,
      priceInCents,
      type,
      marketName: null,
      appID: null,
      contextID: null,
      assetID: null,
      classID: null,
      instanceID: null,
      unOwnedContextID: null,
      unOwnedID: null,
      timeEvent: null,
      timeListing: null,
    };
    if (type !== "listing_event") attachAsset(event, rowId, hovers, assets);

    if (type === "sale") {
      const sale: MarketSale = { ...event, type, receivedAmount: priceInCents };
      history.sales.push(sale);
      history.events.push(sale);
    } else if (type === "purchase") {
      const purchase: MarketPurchase = { ...event, type, paidAmount: priceInCents };
      history.purchases.push(purchase);
      history.events.push(purchase);
    } else {
      const listingEvent: MarketListingEvent = { ...event, type };
      history.listingEvents.push(listingEvent);
      history.events.push(listingEvent);
    }
  }
  return history;
}

const SALE_EVENT = 3;
const PURCHASE_EVENT = 4;
// Money ids are 2000 + the wallet currency (2001 = USD, 2003 = EUR).
const CURRENCYID_BASE = 2000;

// QueryMyHistory events (newest first) in the rendered page's model. Steam gives no event id here,
// so a row is keyed by its listing and the event's time: history_row_<listingid>_<time_event>. A sale
// or purchase whose money is missing, 0, or in another currency than `currency` (null = unchecked)
// goes to malformed, never returned as money. A purchase costs what the buyer paid: amount + fee + tax.
export function parseMarketActionHistory(
  rows: readonly RawMarketActionHistoryEvent[],
  currency: number | null,
): Omit<MarketHistory, "totalCount"> {
  const history: Omit<MarketHistory, "totalCount"> = {
    events: [],
    sales: [],
    purchases: [],
    listingEvents: [],
    malformed: [],
  };
  for (const raw of rows) {
    const listingid = raw.listing?.listingid;
    const time = raw.time_event;
    if (typeof listingid !== "string" || !/^\d+$/.test(listingid)) continue;
    if (typeof time !== "number" || !Number.isSafeInteger(time) || time <= 0) continue;
    const historyId = `history_row_${listingid}_${time}`;
    const type: MarketHistoryEventType =
      raw.event_type === PURCHASE_EVENT
        ? "purchase"
        : raw.event_type === SALE_EVENT
          ? "sale"
          : "listing_event";
    let priceInCents = 0;
    if (type !== "listing_event") {
      const money = eventMoney(raw, type);
      const reason =
        money.cents === null
          ? "missing_price"
          : money.cents === 0
            ? "zero_price"
            : currency !== null && money.currency !== currency
              ? "other_currency"
              : null;
      if (reason) {
        history.malformed.push({
          historyId,
          displayPrice: JSON.stringify(raw.purchase ?? null),
          gainOrLoss: type === "sale" ? "-" : "+",
          reason,
        });
        continue;
      }
      priceInCents = money.cents as number;
    }
    const asset = raw.listing?.asset;
    const timeListing =
      typeof raw.time_listing === "number" && Number.isSafeInteger(raw.time_listing)
        ? raw.time_listing
        : null;
    const event: MarketHistoryEvent = {
      historyId,
      listingid,
      eventid: String(time),
      itemName: raw.description?.name ?? raw.description?.market_name ?? "",
      gameName: "",
      listedOn: timeListing === null ? "" : new Date(timeListing).toISOString(),
      actedOn: new Date(time).toISOString(),
      displayPrice: "",
      priceInCents,
      type,
      marketName: raw.description?.market_hash_name ?? null,
      appID: typeof asset?.appid === "number" ? asset.appid : null,
      contextID: asset?.contextid ?? null,
      assetID: asset?.id ?? null,
      classID: asset?.classid ?? null,
      instanceID: asset?.instanceid ?? null,
      unOwnedContextID: asset?.unowned_contextid ?? null,
      unOwnedID: asset?.unowned_id ?? null,
      timeEvent: time,
      timeListing,
    };
    if (type === "sale") {
      const sale: MarketSale = { ...event, type, receivedAmount: priceInCents };
      history.sales.push(sale);
      history.events.push(sale);
    } else if (type === "purchase") {
      const purchase: MarketPurchase = { ...event, type, paidAmount: priceInCents };
      history.purchases.push(purchase);
      history.events.push(purchase);
    } else {
      const listingEvent: MarketListingEvent = { ...event, type };
      history.listingEvents.push(listingEvent);
      history.events.push(listingEvent);
    }
  }
  return history;
}

function eventMoney(
  raw: RawMarketActionHistoryEvent,
  type: "sale" | "purchase",
): { cents: number | null; currency: number | undefined } {
  const p = raw.purchase;
  if (type === "sale") {
    return {
      cents: wholeCents(p?.received_amount),
      currency: walletCurrencyOf(p?.received_currencyid),
    };
  }
  const parts = [p?.paid_amount, p?.paid_fee, p?.added_tax ?? "0"].map(wholeCents);
  const cents = parts.some((v) => v === null)
    ? null
    : parts.reduce<number>((sum, v) => sum + (v as number), 0);
  return { cents, currency: walletCurrencyOf(p?.currencyid) };
}

function wholeCents(v: unknown): number | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v >= 0 ? v : null;
  if (typeof v === "string" && /^\d+$/.test(v)) {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

function walletCurrencyOf(id: unknown): number | undefined {
  const n = wholeCents(id);
  return n !== null && n > CURRENCYID_BASE ? n - CURRENCYID_BASE : undefined;
}

// hovers carries, per row:
//   CreateItemHoverFromContainer( g_rgAssets, '<rowId>_name', appid, 'ctx', 'assetid', 0 );
// Split exactly like the reference; a malformed hover keeps whatever was parsed before it failed.
function attachAsset(
  event: MarketHistoryEvent,
  rowId: string,
  hovers: string,
  assets: Record<string, Record<string, Record<string, RawMarketHistoryAsset>>>,
): void {
  try {
    const args = hovers.split(`${rowId}_name`)[1]!.split(")")[0]!.split(",");
    event.appID = Number.parseInt(args[1]!, 10);
    event.contextID = args[2]!.split("'")[1] ?? null;
    event.assetID = args[3]!.split("'")[1] ?? null;

    if (event.contextID === null || event.assetID === null) return;
    const asset = assets[String(event.appID)]?.[event.contextID]?.[event.assetID];
    if (asset) {
      event.classID = asset.classid ?? null;
      event.instanceID = asset.instanceid ?? null;
      event.unOwnedContextID = asset.unowned_contextid ?? null;
      event.unOwnedID = asset.unowned_id ?? null;
      event.marketName = asset.market_hash_name ?? null;
    }
  } catch {
    // Asset data unavailable — keep the row's basic data.
  }
}

// Minimal cheerio stand-ins over Steam's machine-generated markup (same regex-scrape approach as
// userDetails.ts): `.cls` selection, `.text()`, `.attr()`.

interface HtmlElement {
  attrs: string;
  inner: string;
}

const TAG = /<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

// Every element whose class list contains all `classes`, in document order (descendants included).
function findByClass(html: string, ...classes: string[]): HtmlElement[] {
  const found: HtmlElement[] = [];
  for (const m of html.matchAll(TAG)) {
    const attrs = m[2] ?? "";
    const tokens = (attrValue(attrs, "class") ?? "").split(/\s+/);
    if (!classes.every((c) => tokens.includes(c))) continue;
    const tag = m[1]!.toLowerCase();
    const start = m.index + m[0].length;
    const empty = VOID_TAGS.has(tag) || attrs.trimEnd().endsWith("/");
    found.push({ attrs, inner: empty ? "" : html.slice(start, closeIndex(html, tag, start)) });
  }
  return found;
}

// Index of the `</tag>` matching an element opened just before `from` (end of input if unclosed).
function closeIndex(html: string, tag: string, from: number): number {
  const re = new RegExp(`<(/?)${tag}\\b((?:"[^"]*"|'[^']*'|[^'">])*)>`, "gi");
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[1]) {
      if (--depth === 0) return m.index;
    } else if (!(m[2] ?? "").trimEnd().endsWith("/")) {
      depth++;
    }
  }
  return html.length;
}

// Walk attributes left to right so a quoted value (title="… id=…") is never mistaken for another
// attribute; the first occurrence wins, as in an HTML parser.
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function attrValue(attrs: string, name: string): string | undefined {
  for (const m of attrs.matchAll(ATTR)) {
    if (m[1]!.toLowerCase() === name) return decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return undefined;
}

// cheerio's .text() over a selection: the concatenated text of every match.
function textOf(html: string, className: string): string {
  return findByClass(html, className).map(elementText).join("");
}

function elementText(el: HtmlElement): string {
  return decodeEntities(el.inner.replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, ""));
}

// Steam escapes row text with htmlspecialchars (&amp; &lt; &gt; &quot; &#039;); a few common extras.
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code =
        ref[1] === "x" || ref[1] === "X"
          ? Number.parseInt(ref.slice(2), 16)
          : Number.parseInt(ref.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[ref.toLowerCase()] ?? whole;
  });
}

// The wallet currency a rendered price string is in, for the two currencies whose formats are pinned
// here: USD "$1.23" (a bare $, not CDN$ / A$ / R$ …) → 1, EUR "1,23€" → 3. undefined = anything else.
export function priceTextCurrency(text: string): number | undefined {
  const t = text.trim();
  if (t.includes("€")) return t.includes("$") ? undefined : 3;
  const dollar = t.indexOf("$");
  if (dollar === -1 || t.indexOf("$", dollar + 1) !== -1) return undefined;
  // A letter right before or after the $ marks another dollar (CDN$, A$, NZ$, HK$, R$, S$, NT$,
  // Mex$, $U).
  if (/[A-Za-z]$/.test(t.slice(0, dollar)) || /^[A-Za-z]/.test(t.slice(dollar + 1))) {
    return undefined;
  }
  return 1;
}
