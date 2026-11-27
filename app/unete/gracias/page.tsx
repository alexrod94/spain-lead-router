import { BRAND_LINE } from "@/lib/config";
export default function Thanks() {
  return (
    <main className="wrap narrow">
      <p className="kicker">{BRAND_LINE}</p>
      <h1>Solicitud recibida</h1>
      <p>Revisamos cada empresa a mano. Te escribiremos en cuanto tu cuenta esté activa y desde ese momento recibirás los leads por email.</p>
      <p className="muted">¿Dudas? Escríbenos respondiendo al email de confirmación.</p>
    </main>
  );
}
