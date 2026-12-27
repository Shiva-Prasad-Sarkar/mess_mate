import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon, type IconName } from "@/components/Icon";
import { getUser } from "@/server/session";

export const dynamic = "force-dynamic";

const FEATURES: [IconName, string, string][] = [
  ["utensils", "Daily meals", "Switch breakfast, lunch and dinner on or off, for one day or many."],
  ["cart", "Market duty", "Whoever shops today sees exactly how many plates to cook."],
  ["wallet", "Fair accounts", "Meal rate, common costs and who pays whom, worked out for you."],
  ["bell", "Instant notice", "Maid not coming, menu changes, guests and requests."],
];

export default async function Landing() {
  if (await getUser()) redirect("/home");
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <Image src="/icons/icon-192.png" alt="" width={64} height={64} priority />
      <h1 className="mt-4 text-4xl font-extrabold tracking-tight">MessMate</h1>
      <p className="muted mt-2 text-base">The meal system for your mess, without the khata and the arguments.</p>
      <ul className="mt-8 space-y-3">
        {FEATURES.map(([icon, title, text]) => (
          <li key={title} className="card flex gap-3">
            <Icon name={icon} className="mt-0.5 size-6 text-emerald-700 dark:text-emerald-400" />
            <span>
              <span className="block font-bold">{title}</span>
              <span className="muted">{text}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-8 grid gap-3">
        <Link href="/signup" className="btn btn-primary py-3 text-base">
          Create an account
        </Link>
        <Link href="/login" className="btn btn-soft py-3 text-base">
          Log in
        </Link>
      </div>
    </main>
  );
}
