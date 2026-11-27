import { NextResponse } from "next/server";
import { closePurchase, fulfillPurchase } from "@/lib/purchases";
import { verifyStripeSignature } from "@/lib/signing";

export const dynamic = "force-dynamic";

type Session = {
  id: string;
  payment_status: string;
  payment_intent: string | null;
  metadata?: { purchase_id?: string };
};

// Stripe → app. Events to send (Stripe → Developers → Webhooks):
// checkout.session.completed, checkout.session.async_payment_succeeded,
// checkout.session.async_payment_failed, checkout.session.expired
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "STRIPE_WEBHOOK_SECRET not set" }, { status: 500 });
  const payload = await req.text();
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), secret)) {
    return NextResponse.json({ error: "bad signature" }, { status: 400 });
  }

  const event = JSON.parse(payload) as { type: string; data: { object: Session } };
  const s = event.data.object;
  const purchaseId = s.metadata?.purchase_id;
  if (!purchaseId) return NextResponse.json({ ok: true, ignored: "no purchase_id" });

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        // Card payments are "paid" at completion; bank payments (e.g. SEPA) arrive later
        // as async_payment_succeeded.
        if (s.payment_status === "paid") await fulfillPurchase(purchaseId, s.id, s.payment_intent ?? "");
        break;
      case "checkout.session.async_payment_failed":
        await closePurchase(purchaseId, s.id, "failed");
        break;
      case "checkout.session.expired":
        await closePurchase(purchaseId, s.id, "expired");
        break;
    }
  } catch (e) {
    console.error("stripe webhook failed", e);
    return NextResponse.json({ error: "processing failed" }, { status: 500 }); // Stripe retries
  }
  return NextResponse.json({ ok: true });
}
