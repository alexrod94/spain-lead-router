import CaseCheck from "./case-check";

export const metadata = { title: "Free Spain visa case check" };

// Linked from the quiz result page as /case-check#e=<email>. The email travels after the "#",
// so it is never sent to the server in the URL or written to its logs; the page posts it instead.
export default function CaseCheckPage() {
  return (
    <main className="wrap narrow">
      <div className="auth">
        <CaseCheck />
      </div>
    </main>
  );
}
