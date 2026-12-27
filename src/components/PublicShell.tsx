import Image from "next/image";
import Link from "next/link";

export function PublicShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-sm px-5 py-10">
      <Link href="/" className="inline-flex items-center gap-2 text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
        <Image src="/icons/icon-192.png" alt="" width={28} height={28} />
        MessMate
      </Link>
      <h1 className="mt-6 text-2xl font-extrabold">{title}</h1>
      {subtitle && <p className="muted mt-1">{subtitle}</p>}
      <div className="mt-6">{children}</div>
    </main>
  );
}

/** Only same-site paths are allowed as a place to return to after signing in. */
export function safeNext(next: string | undefined): string {
  return next && /^\/(?![/\\])[\w\-/?=&.%]*$/.test(next) ? next : "/home";
}
