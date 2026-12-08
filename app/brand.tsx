import type { ReactNode } from "react";
import { BRAND, COMPANY } from "@/lib/config";

// The Lead Router mark: one lead coming in from the left, routed to up to three firms.
export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <rect width="34" height="34" rx="9" fill="var(--accent)" />
      <g stroke="#fff" strokeWidth="2.2" strokeLinecap="round" fill="none">
        <path d="M8 17h6" />
        <path d="M14 17c4 0 5-7 10-7" />
        <path d="M14 17h10" />
        <path d="M14 17c4 0 5 7 10 7" />
      </g>
      <circle cx="8" cy="17" r="2.6" fill="#fff" />
      <g fill="var(--sand)">
        <circle cx="25.5" cy="10" r="2.3" />
        <circle cx="25.5" cy="17" r="2.3" />
        <circle cx="25.5" cy="24" r="2.3" />
      </g>
    </svg>
  );
}

export function Brand({ href = "/unete" }: { href?: string }) {
  return (
    <a className="brand" href={href}>
      <BrandMark />
      <span className="brand-name">
        <b>{BRAND}</b>
        <span>by {COMPANY}</span>
      </span>
    </a>
  );
}

// Top bar for the firm-facing pages; `right` holds things like the firm's name and Salir.
export function BrandBar({ href, right }: { href?: string; right?: ReactNode }) {
  return (
    <header className="brandbar">
      <Brand href={href} />
      <span className="spacer" />
      {right}
    </header>
  );
}
