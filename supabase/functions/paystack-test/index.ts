// Birr Bridge: Paystack TEST MODE helper (Supabase Edge Function).
// It keeps the Paystack secret key hidden on the server.
// Safety: it only runs with a TEST key (sk_test_...), only answers Selorm's website,
// and only allows small amounts. No real money can move through it.

const KEY = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
const ALLOWED = [
  "https://mcselorm.github.io",
  "https://growwithselorm.com",
  "https://www.growwithselorm.com",
];
const MAX_GHS = 1000;

function corsFor(origin: string) {
  return {
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

async function paystack(path: string, init: RequestInit = {}) {
  try {
    const r = await fetch("https://api.paystack.co" + path, {
      ...init,
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    });
    return await r.json();
  } catch {
    return { status: false, message: "Could not reach Paystack. Try again." };
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = { ...corsFor(origin), "Content-Type": "application/json" };
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });

  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (!ALLOWED.includes(origin)) {
    return reply({ ok: false, message: "This helper only works from Selorm's website." }, 403);
  }
  if (!KEY.startsWith("sk_test_")) {
    return reply({ ok: false, message: "Safety stop: this helper only runs with a Paystack TEST key." }, 500);
  }
  if (req.method !== "POST") return reply({ ok: false, message: "Use POST." }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ ok: false, message: "Send JSON." }, 400);
  }

  const action = String(body.action ?? "");
  const type = body.type === "mobile_money" ? "mobile_money" : "ghipss";
  const code = String(body.bank_code ?? "");
  const acct = String(body.account_number ?? "").replace(/\s/g, "");
  const okCode = /^[A-Za-z0-9-]{2,20}$/.test(code);
  const okAcct = /^\d{8,16}$/.test(acct);

  // 1. List real Ghana banks (or mobile money networks).
  if (action === "banks") {
    const j = await paystack(`/bank?currency=GHS&type=${type}`);
    if (!j.status) return reply({ ok: false, message: j.message }, 502);
    const banks = (j.data as { name: string; code: string; active?: boolean }[])
      .filter((b) => b.active !== false)
      .map((b) => ({ name: b.name, code: b.code }));
    return reply({ ok: true, banks });
  }

  // 2. Check whose account it is before sending.
  if (action === "resolve") {
    if (!okCode || !okAcct) return reply({ ok: false, message: "Check the bank and account number." }, 400);
    const j = await paystack(
      `/bank/resolve?account_number=${acct}&bank_code=${encodeURIComponent(code)}`,
    );
    return reply(j.status ? { ok: true, account_name: j.data.account_name } : { ok: false, message: j.message });
  }

  // 3. Send a TEST transfer.
  if (action === "send") {
    const name = String(body.name ?? "").trim().slice(0, 60);
    const amount = Number(body.amount);
    if (!okCode || !okAcct || name.length < 2) {
      return reply({ ok: false, message: "Check the name, bank and account number." }, 400);
    }
    if (!(amount >= 1 && amount <= MAX_GHS)) {
      return reply({ ok: false, message: `The amount must be between GHS 1 and GHS ${MAX_GHS}.` }, 400);
    }
    const rec = await paystack("/transferrecipient", {
      method: "POST",
      body: JSON.stringify({ type, name, account_number: acct, bank_code: code, currency: "GHS" }),
    });
    if (!rec.status) return reply({ ok: false, message: rec.message });
    const reference = "bb_" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
    const t = await paystack("/transfer", {
      method: "POST",
      body: JSON.stringify({
        source: "balance",
        amount: Math.round(amount * 100), // pesewas
        currency: "GHS",
        recipient: rec.data.recipient_code,
        reason: "Birr Bridge test transfer",
        reference,
      }),
    });
    if (!t.status) return reply({ ok: false, message: t.message });
    return reply({ ok: true, status: t.data.status, reference });
  }

  // 4. Check how a transfer is going.
  if (action === "check") {
    const ref = String(body.reference ?? "");
    if (!/^bb_[a-f0-9]{20}$/.test(ref)) return reply({ ok: false, message: "Unknown reference." }, 400);
    const j = await paystack(`/transfer/verify/${ref}`);
    return reply(j.status ? { ok: true, status: j.data.status } : { ok: false, message: j.message });
  }

  return reply({ ok: false, message: "Unknown action." }, 400);
});
