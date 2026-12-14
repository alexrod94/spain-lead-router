"use client";

import { useFormStatus } from "react-dom";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button className="ghost small" type="submit" disabled={pending}>
      {pending ? "Quitando…" : "No interesado"}
    </button>
  );
}

export function NotInterested(props: { action: (formData: FormData) => void | Promise<void>; deliveryId: string; gift: boolean }) {
  const question = props.gift
    ? "¿Quitar este lead de tu panel? Era un lead de regalo, así que no se devuelve ningún crédito."
    : "¿Marcar este lead como no interesado? Desaparecerá de tu panel y te devolvemos 1 crédito para el siguiente.";
  return (
    <form
      action={props.action}
      onSubmit={(e) => {
        if (!window.confirm(question)) e.preventDefault();
      }}
    >
      <input type="hidden" name="delivery" value={props.deliveryId} />
      <Submit />
    </form>
  );
}
