import { BRAND } from "@/lib/config";
import { BrandBar } from "../../brand";
import { confirmSignIn } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: `Entrar · ${BRAND}` };

// The link in the email lands here. Signing in needs a button press: email security
// scanners open links automatically, and that must not use up the one-time link.
export default async function ConfirmSignIn(props: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await props.searchParams;
  return (
    <main className="wrap narrow">
      <BrandBar href="/panel/login" />
      <div className="auth">
      <h1>Entrar en tu panel</h1>
      {t ? (
        <form action={confirmSignIn} className="card">
          <input type="hidden" name="t" value={t} />
          <p>Pulsa el botón para entrar en tu panel.</p>
          <button className="big" type="submit">Entrar</button>
        </form>
      ) : (
        <p className="notice">
          Falta el código de acceso. <a href="/panel/login">Pide un enlace nuevo</a>.
        </p>
      )}
      </div>
    </main>
  );
}
