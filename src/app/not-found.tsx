import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <Link
        href="/"
        className="text-sm text-foreground/60 hover:text-foreground transition-colors"
      >
        ← Back to home
      </Link>
      <h1 className="mt-6 text-3xl font-bold">Page not found</h1>
      <p className="mt-4 text-foreground/60">
        The page you&apos;re looking for doesn&apos;t exist. It may have been
        moved, removed, or the URL is misspelled.
      </p>
      <p className="mt-4 text-foreground/60">Here are some places to try:</p>
      <ul className="mt-2 list-disc pl-5 space-y-1 text-foreground/60">
        <li>
          <Link href="/wiki" className="underline hover:text-foreground">
            Browse the wiki
          </Link>
        </li>
        <li>
          <Link href="/query" className="underline hover:text-foreground">
            Ask a question
          </Link>
        </li>
        <li>
          <Link href="/ingest" className="underline hover:text-foreground">
            Ingest a new source
          </Link>
        </li>
      </ul>
    </main>
  );
}
