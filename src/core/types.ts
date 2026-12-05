import type { RawDescription } from "../models/EconItem.js";

export type OfferTarget =
  | { tradeUrl: string; steamId?: never; token?: never }
  | { steamId: string; token?: string; tradeUrl?: never };

export interface TradeItem {
  appid: number;
  contextid: string;
  assetid: string;
  amount?: number;
}

export interface RawAsset {
  appid: number;
  contextid: string;
  assetid: string;
  classid: string;
  instanceid: string;
  amount: string;
  missing?: boolean;
  est_usd?: string;
  [key: string]: unknown;
}

export interface RawCEconTradeOffer {
  tradeofferid: string;
  accountid_other: number;
  message?: string;
  expiration_time: number;
  trade_offer_state: number;
  items_to_give?: RawAsset[];
  items_to_receive?: RawAsset[];
  is_our_offer: boolean;
  time_created: number;
  time_updated: number;
  tradeid?: string;
  from_real_time_trade: boolean;
  escrow_end_date: number;
  confirmation_method: number;
  eresult?: number;
  // Trade-protection (2025) hold; settlement_date (== time_settlement) is 0 until Accepted.
  delay_settlement?: boolean;
  settlement_date?: number;
  [key: string]: unknown;
}

export interface RawGetTradeOffersResponse {
  trade_offers_sent?: RawCEconTradeOffer[];
  trade_offers_received?: RawCEconTradeOffer[];
  descriptions?: RawDescription[];
  next_cursor?: number;
}

// IEconService/GetTradeStatus assets carry where each item LANDED post-trade (new_assetid/contextid).
export interface RawExchangeAsset {
  appid: number;
  contextid: string;
  assetid: string;
  classid: string;
  instanceid: string;
  amount: string;
  new_assetid?: string;
  new_contextid?: string;
  rollback_new_assetid?: string;
  rollback_new_contextid?: string;
  currencyid?: string;
  [key: string]: unknown;
}

export interface RawTradeStatus {
  tradeid: string;
  steamid_other?: string;
  time_init: number;
  time_settlement?: number;
  status: number;
  assets_received?: RawExchangeAsset[];
  assets_given?: RawExchangeAsset[];
  time_mod?: number;
  [key: string]: unknown;
}

export interface RawGetTradeStatusResponse {
  trades?: RawTradeStatus[];
  descriptions?: RawDescription[];
}

// Verdict from /market/eligibilitycheck/, decoded from the `webTradeEligibility` cookie it sets.
// allowed: 1 = can trade now, 0 = blocked. reason is a bitmask; the *_days/*_at_time fields detail
// the active Steam Guard / new-device holds. All times are unix seconds. An allowed account's
// cookie carries no reason / expiration.
export interface WebTradeEligibility {
  allowed: number;
  reason?: number;
  allowed_at_time: number;
  steamguard_required_days: number;
  new_device_cooldown_days: number;
  expiration?: number;
  time_checked: number;
  [key: string]: unknown;
}

// /market/mylistings (norender=1) listing. price = what the seller receives, fee = Steam + publisher
// cut (the buyer pays price + fee); integer cents in the wallet currency. listings_to_confirm entries
// (awaiting mobile confirmation) carry the same listingid/asset fields.
export interface RawMarketListing {
  listingid: string;
  price: number;
  fee: number;
  asset?: RawMarketListingAsset;
  [key: string]: unknown;
}

export interface RawMarketListingAsset {
  appid: number;
  id: string;
  amount: string;
  market_hash_name: string;
  [key: string]: unknown;
}

// price is per unit, in cents of wallet_currency; the counters arrive as strings.
export interface RawMarketBuyOrder {
  buy_orderid: string;
  appid: number;
  hash_name: string;
  wallet_currency: number;
  price: string;
  quantity: string;
  quantity_remaining: string;
  description?: RawDescription;
  [key: string]: unknown;
}

export interface RawMyListingsResponse {
  success?: boolean | number;
  num_active_listings?: number;
  listings?: RawMarketListing[];
  results?: { listings?: RawMarketListing[]; [key: string]: unknown };
  listings_to_confirm?: RawMarketListing[];
  listings_on_hold?: RawMarketListing[];
  buy_orders?: RawMarketBuyOrder[];
  [key: string]: unknown;
}

export interface RawMarketHistoryAsset {
  classid?: string;
  instanceid?: string;
  unowned_contextid?: string;
  unowned_id?: string;
  market_hash_name?: string;
  [key: string]: unknown;
}

// Rendered /market/myhistory: rows as HTML; asset identity rides in the `hovers` JS string plus the
// appid → contextid → assetid `assets` map.
export interface RawMarketHistoryResponse {
  success?: boolean | number;
  total_count?: number;
  results_html?: string;
  hovers?: string;
  assets?: Record<string, Record<string, Record<string, RawMarketHistoryAsset>>>;
  [key: string]: unknown;
}

// The market's RPC endpoint (/market/actions, Steam's market site since Dec 2026): a query is
// GET ?q=<action>&qp=<JSON args>, answered { data, metrics }. Every paged action takes 50 rows at
// start 0 and exactly 25 after (start = 50 + 25k); any other window answers HTTP 400 eResult 8.
export interface RawMarketActionResponse<T> {
  data?: T;
  metrics?: unknown;
  [key: string]: unknown;
}

// QueryMyListings row. Money is cents as strings, in currencyid - 2000 (2001 = USD, 2003 = EUR).
export interface RawMarketActionListingRow {
  listing: {
    listingid: string;
    price: string | number;
    fee: string | number;
    currencyid?: string | number;
    asset?: { appid: number; id: string; amount: string; [key: string]: unknown };
    [key: string]: unknown;
  };
  description?: RawDescription;
  [key: string]: unknown;
}

export interface RawMarketActionListingsPage {
  eResult?: number;
  bMore?: boolean;
  rgListings?: RawMarketActionListingRow[];
  cTotalListings?: number;
  [key: string]: unknown;
}

// QueryMyBuyOrders row: the order (price per unit, a number here) and the item's description.
export interface RawMarketActionBuyOrderRow {
  order: {
    buy_orderid: string;
    appid: number;
    hash_name: string;
    wallet_currency: number;
    price: string | number;
    quantity: string;
    quantity_remaining: string;
    time_created?: number;
    [key: string]: unknown;
  };
  description?: RawDescription;
  [key: string]: unknown;
}

export interface RawMarketActionBuyOrdersPage {
  eResult?: number;
  bMore?: boolean;
  rgBuyOrders?: RawMarketActionBuyOrderRow[];
  cTotalBuyOrders?: number;
  [key: string]: unknown;
}

// QueryMyHistory event. event_type 4 = a purchase (paid_amount + paid_fee + added_tax in
// currencyid - 2000), 3 = a sale (received_amount in received_currencyid - 2000). Times in ms.
export interface RawMarketActionHistoryEvent {
  listing?: {
    listingid?: string;
    asset?: {
      appid?: number;
      contextid?: string;
      id?: string;
      classid?: string;
      instanceid?: string;
      unowned_id?: string;
      unowned_contextid?: string;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  description?: RawDescription;
  purchase?: {
    paid_amount?: string;
    paid_fee?: string;
    added_tax?: string;
    currencyid?: string;
    received_amount?: string;
    received_currencyid?: string;
    [key: string]: unknown;
  };
  event_type?: number;
  time_event?: number;
  time_listing?: number;
  [key: string]: unknown;
}

export interface RawMarketActionHistoryPage {
  eResult?: number;
  bMore?: boolean;
  rgEvents?: RawMarketActionHistoryEvent[];
  [key: string]: unknown;
}

// QueryUserBillingInfo: wallet_info is the old page's g_rgWalletInfo.
export interface RawUserBillingInfo {
  success?: boolean;
  wallet_info?: RawMarketWalletInfo;
  [key: string]: unknown;
}

// /market/orderbook payload. Depth is flat [price, qty, price, qty, …] in integer cents / counts:
// sells ascending (best ask first), buys descending (best bid first). amtMinSellOrder / amtMaxBuyOrder
// are the best ask / bid, null when that side is empty. Prices are in the wallet currency
// (eCurrency) — the endpoint ignores any requested currency.
export interface RawOrderbookData {
  eCurrency: number;
  amtMinSellOrder?: number | null;
  amtMaxBuyOrder?: number | null;
  rgCompactSellOrders?: number[];
  rgCompactBuyOrders?: number[];
  [key: string]: unknown;
}

// /market/pricehistory row: [date, price in major units (float), volume].
export type RawPriceHistoryPoint = [date: string, price: number, volume: string];

export interface RawPriceHistoryResponse {
  success?: boolean | number;
  prices?: RawPriceHistoryPoint[];
  [key: string]: unknown;
}

// /market/search/render (norender=1) result row.
export interface RawMarketSearchResult {
  hash_name: string;
  sell_listings: number;
  asset_description: RawDescription;
  [key: string]: unknown;
}

export interface RawMarketSearchResponse {
  results?: RawMarketSearchResult[];
  [key: string]: unknown;
}

export interface RawSellItemResponse {
  success?: boolean | number;
  message?: string;
  requires_confirmation?: number;
  needs_mobile_confirmation?: boolean;
  needs_email_confirmation?: boolean;
  email_domain?: string;
  [key: string]: unknown;
}

// createbuyorder answers HTTP 406 + confirmation.confirmation_id when a mobile confirmation is
// required, else success + buy_orderid.
export interface RawCreateBuyOrderResponse {
  success?: boolean | number;
  buy_orderid?: string | number;
  message?: string;
  need_confirmation?: boolean;
  confirmation?: { confirmation_id?: string | number; [key: string]: unknown };
  wallet_info?: { success?: number; [key: string]: unknown };
  [key: string]: unknown;
}

export interface RawCancelBuyOrderResponse {
  success?: boolean | number;
  [key: string]: unknown;
}

// g_rgWalletInfo from a market page. Fee percents are numbers or numeric strings depending on the
// page; amounts are integer cents in wallet_currency.
export interface RawMarketWalletInfo {
  wallet_currency?: number;
  wallet_country?: string;
  wallet_state?: string;
  wallet_fee?: number | string;
  wallet_fee_minimum?: number | string;
  wallet_fee_percent?: number | string;
  wallet_publisher_fee_percent_default?: number | string;
  wallet_fee_base?: number | string;
  wallet_balance?: number | string;
  wallet_delayed_balance?: number | string;
  wallet_max_balance?: number | string;
  wallet_trade_max_balance?: number | string;
  success?: number | boolean;
  [key: string]: unknown;
}

// IUserAccountService/GetClientWalletDetails (CUserAccount_GetWalletDetails_Response). Balances are
// int64 cents in the wallet currency (currency_code), which the WebAPI serializes as strings.
export interface RawWalletDetails {
  has_wallet?: boolean;
  user_country_code?: string;
  wallet_country_code?: string;
  wallet_state?: string;
  balance?: string;
  delayed_balance?: string;
  currency_code?: number;
  time_most_recent_txn?: number;
  most_recent_txnid?: string;
  balance_in_usd?: string;
  delayed_balance_in_usd?: string;
  has_wallet_in_other_regions?: boolean;
  other_regions?: number[];
  formatted_balance?: string;
  [key: string]: unknown;
}

// ITwoFactorService/QueryStatus (CTwoFactor_Status_Response).
export interface RawTwoFactorStatus {
  state?: number;
  inactivation_reason?: number;
  authenticator_type?: number;
  authenticator_allowed?: boolean;
  steamguard_scheme?: number;
  token_gid?: string;
  email_validated?: boolean;
  device_identifier?: string;
  time_created?: number;
  revocation_attempts_remaining?: number;
  classified_agent?: string;
  allow_external_authenticator?: boolean;
  time_transferred?: number;
  version?: number;
  last_seen_auth_token_id?: string;
  [key: string]: unknown;
}
