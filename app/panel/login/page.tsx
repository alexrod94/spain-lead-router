import { redirect } from "next/navigation";
import { BRAND } from "@/lib/config";
import { BrandBar } from "../../brand";
import { currentFirm } from "@/lib/firm-auth";
import { requestLink } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: `Entrar · ${BRAND}` };

export default async function FirmLogin(props: { searchParams: Promise<{ enviado?: string; caducado?: string; error?: string }> }) {
  const q = await props.searchParams;
  if (await currentFirm()) redirect("/panel");
  return (
    <main className="wrap narrow">
      <BrandBar href="/panel/login" />
      <div className="auth">
      <h1>Entra en tu panel</h1>
      {q.enviado ? (
        <p className="notice good">
          Si ese email tiene una cuenta, te acabamos de enviar un enlace de acceso. Revisa tu bandeja de entrada (y la de spam). El enlace caduca en 30
          minutos.
        </p>
      ) : null}
      {q.caducado ? <p className="notice">Ese enlace ya se ha usado o ha caducado. Pide uno nuevo.</p> : null}
      {q.error ? <p className="notice">Escribe un email válido.</p> : null}
      <form action={requestLink} className="stack card">
        <label>
          El email con el que recibes los leads
          <input id="email" name="email" type="email" required autoComplete="email" />
        </label>
        <div>
          <button type="submit">Enviarme un enlace de acceso</button>
        </div>
      </form>
      <p className="small muted" style={{ marginTop: 16 }}>
        ¿Aún no tienes cuenta? <a href="/unete">Apúntate</a> y empieza con leads gratis.
      </p>
      </div>
    </main>
  );
}
