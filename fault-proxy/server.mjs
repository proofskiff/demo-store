#!/usr/bin/env node
// ProofSkiff demo fault proxy. Dependency-free (node: built-ins only).
//
// DEMO FIXTURE ONLY. It sits between the Next.js storefront server and the
// Medusa backend of a disposable local demo stack. See README.md.
//
//   storefront (server + browser) --> :9100 proxy --> :9000 Medusa backend
//   tests --> :9101 control API (POST/GET/DELETE /faults)
//
// Every request passes through unchanged unless a registered fault matches
// the response. A fault is always scoped to ONE cart, order or customer id so
// parallel tests cannot affect each other.

import http from "node:http";
import { randomUUID } from "node:crypto";

const UPSTREAM = new URL(process.env.FAULT_PROXY_UPSTREAM || "http://127.0.0.1:9000");
const HOST = process.env.FAULT_PROXY_HOST || "127.0.0.1";
const PORT = Number(process.env.FAULT_PROXY_PORT || 9100);
const CONTROL_PORT = Number(process.env.FAULT_PROXY_CONTROL_PORT || 9101);

/** @type {Map<string, any>} */
const faults = new Map();
let requestSeq = 0;

// ---------------------------------------------------------------------------
// JSON path helpers. Paths are dot-separated, e.g. "cart.total",
// "cart.items.0.total", "orders".
// ---------------------------------------------------------------------------
function splitPath(p) {
  return String(p).split(".").filter(Boolean);
}
function getAt(obj, parts) {
  return parts.reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setAt(obj, parts, value) {
  const parent = getAt(obj, parts.slice(0, -1));
  const last = parts[parts.length - 1];
  if (parent == null || !(last in parent)) return { ok: false };
  const before = parent[last];
  parent[last] = value;
  return { ok: true, before, after: value };
}
function removeWhere(obj, parts, where) {
  const arr = getAt(obj, parts);
  if (!Array.isArray(arr)) return { ok: false };
  const keep = arr.filter((el) => !Object.entries(where).every(([k, v]) => el && el[k] === v));
  if (keep.length === arr.length) return { ok: false };
  const removed = arr.length - keep.length;
  const parent = parts.length > 1 ? getAt(obj, parts.slice(0, -1)) : obj;
  parent[parts[parts.length - 1]] = keep;
  // keep list metadata consistent with what was removed
  if (typeof obj.count === "number") obj.count -= removed;
  return { ok: true, before: `${arr.length} element(s)`, after: `${keep.length} element(s)` };
}

// Customer scope: read actor_id from the bearer JWT payload. The signature is
// NOT verified (the backend does that); this is only used to pick the fault.
function actorFromAuth(header) {
  const m = /^Bearer\s+([^.]+)\.([^.]+)\./i.exec(header || "");
  if (!m) return null;
  try {
    const payload = JSON.parse(Buffer.from(m[2], "base64url").toString("utf8"));
    return payload.actor_id || null;
  } catch {
    return null;
  }
}

function faultMatches(f, body, req) {
  if (f.cartId) return body?.cart?.id === f.cartId;
  if (f.orderId) return body?.order?.id === f.orderId;
  if (f.customerId) return actorFromAuth(req.headers.authorization) === f.customerId;
  if (f.customerEmail) return typeof body?.customer?.email === "string" && body.customer.email.toLowerCase() === f.customerEmail.toLowerCase();
  return false;
}

function applyFaults(body, req, reqInfo) {
  let changed = false;
  for (const f of faults.values()) {
    if (f.method && f.method !== req.method) continue;
    if (f.urlIncludes && !req.url.includes(f.urlIncludes)) continue;
    if (!faultMatches(f, body, req)) continue;
    const parts = splitPath(f.path);
    const r = f.removeWhere ? removeWhere(body, parts, f.removeWhere) : setAt(body, parts, f.value);
    if (!r.ok) continue;
    changed = true;
    const record = { request: reqInfo.seq, method: req.method, url: reqInfo.pathOnly, at: new Date().toISOString(), before: r.before, after: r.after };
    f.served.push(record);
    if (f.served.length > 50) f.served.shift();
    f.servedCount += 1;
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Data proxy
// ---------------------------------------------------------------------------
const proxy = http.createServer((req, res) => {
  const seq = ++requestSeq;
  const pathOnly = req.url.split("?")[0];
  const headers = { ...req.headers, host: UPSTREAM.host, "accept-encoding": "identity" };
  const upstreamReq = http.request(
    { hostname: UPSTREAM.hostname, port: UPSTREAM.port, method: req.method, path: req.url, headers },
    (up) => {
      const isJson = /application\/json/i.test(up.headers["content-type"] || "");
      if (!isJson || faults.size === 0) {
        res.writeHead(up.statusCode, up.rawHeaders.length ? rawToObj(up.rawHeaders) : up.headers);
        up.pipe(res);
        return;
      }
      const chunks = [];
      up.on("data", (c) => chunks.push(c));
      up.on("end", () => {
        let buf = Buffer.concat(chunks);
        try {
          const body = JSON.parse(buf.toString("utf8"));
          if (applyFaults(body, req, { seq, pathOnly })) buf = Buffer.from(JSON.stringify(body));
        } catch {
          /* not parseable: pass through untouched */
        }
        const outHeaders = rawToObj(up.rawHeaders);
        delete outHeaders["content-length"];
        delete outHeaders["transfer-encoding"];
        outHeaders["content-length"] = String(buf.length);
        res.writeHead(up.statusCode, outHeaders);
        res.end(buf);
      });
    }
  );
  upstreamReq.on("error", (e) => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ message: `fault-proxy upstream error: ${e.message}` }));
  });
  req.pipe(upstreamReq);
});

// Preserve repeated headers (e.g. set-cookie) while lower-casing names.
function rawToObj(raw) {
  const out = {};
  for (let i = 0; i < raw.length; i += 2) {
    const k = raw[i].toLowerCase();
    const v = raw[i + 1];
    if (k === "set-cookie") (out[k] ||= []).push(v);
    else if (out[k] !== undefined) out[k] += ", " + v;
    else out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Control API
// ---------------------------------------------------------------------------
function send(res, status, obj) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(obj, null, 2));
}

const control = http.createServer((req, res) => {
  const url = new URL(req.url, "http://control");
  if (url.pathname === "/health") return send(res, 200, { ok: true, faults: faults.size, upstream: UPSTREAM.href });

  if (url.pathname === "/faults" && req.method === "POST") {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let spec;
      try {
        spec = JSON.parse(raw || "{}");
      } catch {
        return send(res, 400, { error: "body must be JSON" });
      }
      const scopes = ["cartId", "orderId", "customerId", "customerEmail"].filter((k) => typeof spec[k] === "string" && spec[k]);
      if (scopes.length !== 1) return send(res, 400, { error: "exactly one of cartId, orderId, customerId, customerEmail is required" });
      if (typeof spec.path !== "string" || !spec.path) return send(res, 400, { error: "path is required, e.g. \"cart.total\"" });
      const hasValue = Object.prototype.hasOwnProperty.call(spec, "value");
      const hasRemove = spec.removeWhere && typeof spec.removeWhere === "object";
      if (hasValue === !!hasRemove) return send(res, 400, { error: "give exactly one of value or removeWhere" });
      const id = randomUUID();
      const fault = {
        id,
        [scopes[0]]: spec[scopes[0]],
        path: spec.path,
        ...(hasValue ? { value: spec.value } : { removeWhere: spec.removeWhere }),
        method: spec.method,
        urlIncludes: spec.urlIncludes,
        note: spec.note,
        createdAt: new Date().toISOString(),
        servedCount: 0,
        served: [],
      };
      faults.set(id, fault);
      return send(res, 201, fault);
    });
    return;
  }

  if (url.pathname === "/faults/served" && req.method === "GET") {
    const f = faults.get(url.searchParams.get("id") || "");
    if (!f) return send(res, 404, { error: "unknown fault id" });
    return send(res, 200, {
      id: f.id,
      served: f.servedCount > 0,
      servedCount: f.servedCount,
      firstServed: f.served[0] || null,
      lastServed: f.served[f.served.length - 1] || null,
      requests: f.served,
    });
  }

  if (url.pathname === "/faults" && req.method === "GET") return send(res, 200, { faults: [...faults.values()] });

  if (url.pathname === "/faults" && req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (id) {
      const existed = faults.delete(id);
      return send(res, existed ? 200 : 404, { deleted: existed ? 1 : 0 });
    }
    const n = faults.size;
    faults.clear();
    return send(res, 200, { deleted: n });
  }

  send(res, 404, { error: "not found" });
});

proxy.listen(PORT, HOST, () => console.log(`[fault-proxy] data ${HOST}:${PORT} -> ${UPSTREAM.href}`));
control.listen(CONTROL_PORT, HOST, () => console.log(`[fault-proxy] control ${HOST}:${CONTROL_PORT}`));
