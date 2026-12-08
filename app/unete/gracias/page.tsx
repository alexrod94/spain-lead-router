import { BrandBar } from "../../brand";
export default async function Thanks(props: { searchParams: Promise<{ revision?: string }> }) {
  const { revision } = await props.searchParams;
  if (revision) {
    return (
      <main className="wrap narrow">
        <BrandBar href="/unete" />
        <div className="auth">
          <h1>Datos actualizados</h1>
          <p>Hemos guardado tus datos. Tu cuenta está en revisión; te escribiremos en cuanto puedas volver a recibir leads.</p>
        </div>
      </main>
    );
  }
  return (
    <main className="wrap narrow">
      <BrandBar href="/unete" />
      <div className="auth">
      <h1>¡Tu cuenta está activa!</h1>
      <p>Tienes tus créditos gratis y empezarás a recibir leads por email en cuanto lleguen. Te hemos enviado un email con los detalles.</p>
      <p>
        <a className="btn" href="/panel/login">Entrar en mi panel</a>
      </p>
      <p className="muted small">¿Dudas? Responde al email de bienvenida.</p>
      </div>
    </main>
  );
}
