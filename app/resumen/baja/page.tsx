import { redirect } from "next/navigation";
import { env } from "@/lib/config";
import { db } from "@/lib/db";
import { verifyDigestOptOut } from "@/lib/signing";
import { BrandBar } from "../../brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Darse de baja · Lead Router" };

async function optOut(formData: FormData) {
  "use server";
  const f = String(formData.get("f") ?? "");
  const s = String(formData.get("s") ?? "");
  if (!verifyDigestOptOut(f, s, env("AUTH_SECRET"))) redirect("/resumen/baja?error=1");
  const sql = await db();
  await sql`update firms set daily_digest = false where id = ${f}`;
  redirect("/resumen/baja?ok=1");
}

// The email link lands here; unsubscribing needs a button press, because email scanners open
// links automatically and must not unsubscribe anyone.
export default async function DigestOptOut(props: { searchParams: Promise<{ f?: string; s?: string; ok?: string; error?: string }> }) {
  const q = await props.searchParams;
  return (
    <main className="wrap narrow">
      <BrandBar href="/panel" />
      <div className="auth">
        <h1>Emails de seguimiento y resumen</h1>
        {q.ok ? (
          <p className="notice good">Hecho. Ya no recibirás el resumen diario ni emails de seguimiento. Seguirás recibiendo los leads que te lleguen y los avisos de tu cuenta.</p>
        ) : q.error || !q.f || !q.s ? (
          <p className="notice">Este enlace no es válido. Si quieres dejar de recibir el resumen, responde a cualquiera de nuestros emails.</p>
        ) : (
          <form action={optOut} className="card stack">
            <input type="hidden" name="f" value={q.f} />
            <input type="hidden" name="s" value={q.s} />
            <p>¿Quieres dejar de recibir el resumen diario de leads y los emails de seguimiento?</p>
            <div>
              <button type="submit">Darme de baja</button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
