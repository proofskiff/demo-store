#!/usr/bin/env node
// ProofSkiff demo seed. Talks ONLY to documented Medusa v2 HTTP APIs
// (Admin API + Store API + /auth routes). Idempotent: re-running it finds the
// existing records instead of creating duplicates.
//
// Requires an admin user created with the documented CLI:
//   medusa user -e $ADMIN_EMAIL -p $ADMIN_PASSWORD
//
// Writes the publishable API key and IDs to $SEED_OUT (JSON) so the storefront
// build and the tests can use them. No secrets other than the throwaway demo
// publishable key (which is public by design) are written.

const BACKEND = process.env.MEDUSA_BACKEND_URL || "http://localhost:9000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@example.test";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "demo-admin-password";
const CUSTOMER_EMAIL = process.env.SEED_CUSTOMER_EMAIL || "history-buyer@proofskiff.test";
const CUSTOMER_PASSWORD = process.env.SEED_CUSTOMER_PASSWORD || "demo-customer-password";
const SEED_OUT = process.env.SEED_OUT;

const REGION_NAME = "United States (ProofSkiff demo)";
const PRODUCT_HANDLE = "proofskiff-field-notebook";
const PRODUCT_TITLE = "ProofSkiff Field Notebook";
const SHIPPING_NAME = "Free Shipping";
const PROMO_CODE = "SAVE10";

let token = "";

async function api(method, path, body, extraHeaders = {}) {
  const res = await fetch(BACKEND + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

const log = (...a) => console.log("[seed]", ...a);

async function main() {
  ({ token } = await api("POST", "/auth/user/emailpass", {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  }));

  // --- store: make sure USD is a supported currency ------------------------
  const { stores } = await api("GET", "/admin/stores?fields=*supported_currencies,default_sales_channel_id");
  const store = stores[0];
  const currencies = store.supported_currencies.map((c) => c.currency_code);
  if (!currencies.includes("usd")) {
    await api("POST", `/admin/stores/${store.id}`, {
      supported_currencies: [
        ...store.supported_currencies.map((c) => ({ currency_code: c.currency_code, is_default: c.is_default })),
        { currency_code: "usd" },
      ],
    });
    log("added USD to store currencies");
  }
  const salesChannelId = store.default_sales_channel_id;

  // --- region: USD, country US, manual payment only, no tax region ---------
  let { regions } = await api("GET", `/admin/regions?q=${encodeURIComponent("ProofSkiff")}&fields=*countries,*payment_providers`);
  let region = regions.find((r) => r.name === REGION_NAME);
  if (!region) {
    ({ region } = await api("POST", "/admin/regions", {
      name: REGION_NAME,
      currency_code: "usd",
      countries: ["us"],
      payment_providers: ["pp_system_default"],
      automatic_taxes: true,
      is_tax_inclusive: false,
    }));
    log("created region", region.id);
  }
  // Deliberately NO tax region for "us": Medusa then computes tax_total = 0.
  const { tax_regions } = await api("GET", "/admin/tax-regions?country_code=us");
  if (tax_regions.length) {
    throw new Error("A US tax region exists; the demo expects no tax. Remove it or reset the DB.");
  }

  // --- stock location + fulfillment for the US -----------------------------
  let { stock_locations } = await api("GET", "/admin/stock-locations?fields=*fulfillment_sets,*fulfillment_sets.service_zones,*sales_channels,*fulfillment_providers");
  let location = stock_locations.find((s) => s.name === "US Warehouse (ProofSkiff demo)");
  if (!location) {
    ({ stock_location: location } = await api("POST", "/admin/stock-locations", {
      name: "US Warehouse (ProofSkiff demo)",
      address: { address_1: "1 Demo Way", city: "Austin", country_code: "US" },
    }));
    await api("POST", `/admin/stock-locations/${location.id}/sales-channels`, { add: [salesChannelId] });
    await api("POST", `/admin/stock-locations/${location.id}/fulfillment-providers`, { add: ["manual_manual"] });
    await api("POST", `/admin/stock-locations/${location.id}/fulfillment-sets`, {
      name: "US delivery (ProofSkiff demo)",
      type: "shipping",
    });
    log("created stock location", location.id);
    ({ stock_locations } = await api("GET", "/admin/stock-locations?fields=*fulfillment_sets,*fulfillment_sets.service_zones"));
    location = stock_locations.find((s) => s.id === location.id);
  }
  const fset = location.fulfillment_sets[0];
  let zone = fset.service_zones?.[0];
  if (!zone) {
    const { fulfillment_set } = await api("POST", `/admin/fulfillment-sets/${fset.id}/service-zones`, {
      name: "United States",
      geo_zones: [{ type: "country", country_code: "us" }],
    });
    zone = fulfillment_set.service_zones[0];
    log("created service zone", zone.id);
  }

  const { shipping_profiles } = await api("GET", "/admin/shipping-profiles");
  const profile = shipping_profiles.find((p) => p.type === "default") || shipping_profiles[0];

  // --- free shipping option ------------------------------------------------
  const { shipping_options } = await api("GET", `/admin/shipping-options?service_zone_id=${zone.id}`);
  let ship = shipping_options.find((o) => o.name === SHIPPING_NAME);
  if (!ship) {
    ({ shipping_option: ship } = await api("POST", "/admin/shipping-options", {
      name: SHIPPING_NAME,
      service_zone_id: zone.id,
      shipping_profile_id: profile.id,
      provider_id: "manual_manual",
      price_type: "flat",
      type: { label: "Free", description: "Free demo shipping.", code: "free" },
      prices: [
        { currency_code: "usd", amount: 0 },
        { region_id: region.id, amount: 0 },
      ],
      rules: [
        { attribute: "enabled_in_store", value: "true", operator: "eq" },
        { attribute: "is_return", value: "false", operator: "eq" },
      ],
    }));
    log("created shipping option", ship.id);
  }

  // --- product priced exactly $100.00 --------------------------------------
  let { products } = await api("GET", `/admin/products?handle=${PRODUCT_HANDLE}&fields=*variants,*variants.prices`);
  let product = products[0];
  if (!product) {
    ({ product } = await api("POST", "/admin/products", {
      title: PRODUCT_TITLE,
      handle: PRODUCT_HANDLE,
      description: "A single-SKU product used by the ProofSkiff demo test suite. Priced at exactly $100.00.",
      status: "published",
      shipping_profile_id: profile.id,
      sales_channels: [{ id: salesChannelId }],
      options: [{ title: "Edition", values: ["Standard"] }],
      variants: [
        {
          title: "Standard",
          sku: "PS-NOTEBOOK-STD",
          manage_inventory: false,
          options: { Edition: "Standard" },
          prices: [{ currency_code: "usd", amount: 100 }],
        },
      ],
    }));
    log("created product", product.id);
  }

  // --- promotion SAVE10: $10 off the order ---------------------------------
  const { promotions } = await api("GET", `/admin/promotions?code=${PROMO_CODE}`);
  let promo = promotions.find((p) => p.code === PROMO_CODE);
  if (!promo) {
    ({ promotion: promo } = await api("POST", "/admin/promotions", {
      code: PROMO_CODE,
      type: "standard",
      status: "active",
      is_automatic: false,
      application_method: {
        type: "fixed",
        target_type: "order",
        allocation: "across",
        value: 10,
        currency_code: "usd",
      },
    }));
    log("created promotion", promo.id);
  }

  // --- publishable key -----------------------------------------------------
  const { api_keys } = await api("GET", "/admin/api-keys?type=publishable");
  const pk = api_keys.find((k) => !k.revoked_at);
  if (!pk) throw new Error("no publishable API key found (upstream seed should create one)");

  // --- seeded customer (used by the login setup project) -------------------
  const pkHeader = { "x-publishable-api-key": pk.token };
  const saved = token;
  try {
    token = "";
    let custToken;
    try {
      ({ token: custToken } = await api("POST", "/auth/customer/emailpass/register", {
        email: CUSTOMER_EMAIL,
        password: CUSTOMER_PASSWORD,
      }));
      token = custToken;
      await api("POST", "/store/customers", { email: CUSTOMER_EMAIL, first_name: "Hana", last_name: "History" }, pkHeader);
      log("created customer", CUSTOMER_EMAIL);
    } catch (e) {
      if (e.status !== 401) throw e; // 401 "Identity with email already exists"
    }
  } finally {
    token = saved;
  }

  const out = {
    publishableKey: pk.token,
    regionId: region.id,
    productId: product.id,
    productHandle: PRODUCT_HANDLE,
    productTitle: PRODUCT_TITLE,
    shippingOptionId: ship.id,
    promotionId: promo.id,
    promoCode: PROMO_CODE,
  };
  if (SEED_OUT) {
    const fs = await import("node:fs");
    fs.writeFileSync(SEED_OUT, JSON.stringify(out, null, 2) + "\n");
  }
  log("done", JSON.stringify(out));
}

main().catch((e) => {
  console.error("[seed] FAILED:", e.message);
  process.exit(1);
});
