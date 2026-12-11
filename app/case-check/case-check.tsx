"use client";

import { useEffect, useState } from "react";

function emailFromHash(): string {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return (params.get("e") ?? "").trim();
}

export default function CaseCheck() {
  const [email, setEmail] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");

  useEffect(() => {
    const e = emailFromHash();
    setEmail(e.includes("@") ? e : "");
    // Take the email out of the address bar once read.
    if (window.location.hash) history.replaceState(null, "", window.location.pathname);
  }, []);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setState("sending");
    try {
      const res = await fetch("/api/case-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, phone }),
      });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  if (email === null) return null;

  if (state === "done") {
    return (
      <div className="card stack">
        <h1>Done. A specialist will be in touch</h1>
        <p>Up to three relocation firms that handle your visa route will contact you by email or phone, usually within a couple of working days. There is no obligation to hire any of them.</p>
      </div>
    );
  }

  if (!email) {
    return (
      <div className="card stack">
        <h1>Free Spain visa case check</h1>
        <p>This link has expired. Go back to your result and press the button again, or reply to the email with your result.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card stack">
      <h1>Get your case checked for free</h1>
      <p>A Spanish visa specialist will look at your result and tell you what to prepare, so your application doesn&apos;t get stuck on a small detail. It costs you nothing and there is no obligation.</p>
      <p className="muted">We&apos;ll use <strong>{email}</strong>, the email from your visa check.</p>
      <label>
        Best number to reach you (optional)
        <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+44 7700 900000" maxLength={30} />
      </label>
      <div>
        <button type="submit" disabled={state === "sending"}>{state === "sending" ? "Sending…" : "Yes, check my case for free"}</button>
      </div>
      {state === "error" && <p className="notice">Something went wrong. Please try again in a moment.</p>}
      <p className="muted small">
        By pressing the button you agree that up to three relocation firms that handle your visa route may contact you. We never share your details with anyone else. Withdraw any time by writing to contact@hispanicnomad.com.
      </p>
    </form>
  );
}
