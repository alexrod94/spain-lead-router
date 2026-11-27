import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { appUrl, env } from "./config";
import { db, type Firm } from "./db";
import { loginLinkEmail, sendMail } from "./email";
import { signFirmSession, verifyFirmSession } from "./signing";

const COOKIE = "lr_firm";
const LINK_MINUTES = 30;
const MAX_LINKS_PER_HOUR = 5;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function currentFirm(): Promise<Firm | null> {
  const firmId = verifyFirmSession((await cookies()).get(COOKIE)?.value, env("AUTH_SECRET"));
  if (!firmId) return null;
  const sql = await db();
  const [firm] = await sql<Firm[]>`select * from firms where id = ${firmId} and status <> 'rejected'`;
  return firm ?? null;
}

export async function requireFirm(): Promise<Firm> {
  const firm = await currentFirm();
  if (!firm) redirect("/panel/login");
  return firm;
}

// Emails a one-time sign-in link if the address belongs to a firm. Says nothing either way,
// so the form can't be used to find out which firms are signed up.
export async function sendLoginLink(email: string): Promise<void> {
  const sql = await db();
  const [firm] = await sql<Firm[]>`select * from firms where email = ${email.trim().toLowerCase()} and status <> 'rejected'`;
  if (!firm) return;
  const [{ recent }] = await sql<{ recent: number }[]>`
    select count(*)::int as recent from firm_login_tokens
    where firm_id = ${firm.id} and created_at > now() - interval '1 hour'`;
  if (recent >= MAX_LINKS_PER_HOUR) return;

  const token = randomBytes(32).toString("base64url");
  await sql`
    insert into firm_login_tokens (token_hash, firm_id, expires_at)
    values (${hash(token)}, ${firm.id}, ${new Date(Date.now() + LINK_MINUTES * 60 * 1000)})`;
  try {
    await sendMail({ to: firm.email, ...loginLinkEmail(firm, `${appUrl()}/panel/entrar?t=${encodeURIComponent(token)}`, LINK_MINUTES) });
  } catch (e) {
    console.error("login link email failed", e);
  }
}

// Called from the button on /panel/entrar (a POST), not when the link is opened, because
// email security scanners open links automatically and would use up the token.
export async function signInWithToken(token: string): Promise<boolean> {
  if (!token) return false;
  const sql = await db();
  const [row] = await sql<{ firm_id: string }[]>`
    update firm_login_tokens t set used_at = now()
    from firms f
    where t.token_hash = ${hash(token)} and t.used_at is null and t.expires_at > now()
      and f.id = t.firm_id and f.status <> 'rejected'
    returning t.firm_id`;
  if (!row) return false;
  (await cookies()).set(COOKIE, signFirmSession(row.firm_id, env("AUTH_SECRET")), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return true;
}

export async function signOutFirm(): Promise<void> {
  (await cookies()).delete(COOKIE);
}
