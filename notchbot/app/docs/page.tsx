import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DOC_GROUPS, type Block } from "@/components/docs/content";

export const metadata: Metadata = {
  title: "Documentation",
  description: "Everything NotchAI can do and how to use it: install, Luma, the teleprompter, NotchDrop, smart screen recording, the dock, Mailbox, shareable links, privacy and troubleshooting.",
};

function Render({ b }: { b: Block }) {
  switch (b.t) {
    case "p":
      return <p className="mt-3 text-[16px] leading-relaxed text-mute">{b.text}</p>;
    case "h3":
      return <h3 className="mt-7 text-[18px] font-semibold tracking-tight">{b.text}</h3>;
    case "ul":
      return (
        <ul className="mt-3 list-disc space-y-2 pl-5 text-[16px] leading-relaxed text-mute marker:text-volt">
          {b.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-[16px] leading-relaxed text-mute marker:font-semibold marker:text-volt">
          {b.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ol>
      );
    case "note":
      return <p className="mt-4 rounded-2xl border border-volt/20 bg-volt/5 p-4 text-[15px] leading-relaxed text-ink-2">{b.text}</p>;
    case "table":
      return (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-black/10">
          <table className="w-full text-left text-[14.5px]">
            <thead className="bg-black/[.04] text-ink-2">
              <tr>
                {b.head.map((h) => (
                  <th key={h} className="px-4 py-3 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r) => (
                <tr key={r[0]} className="border-t border-black/5 align-top">
                  {r.map((c, i) => (
                    <td key={i} className={`px-4 py-3 leading-relaxed ${i === 0 ? "whitespace-nowrap font-medium text-ink-2" : "text-mute"}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

export default function Docs() {
  return (
    <main className="relative px-5 pb-28 pt-32">
      <div className="dots dots-fade pointer-events-none absolute inset-0 -z-10" />
      <div className="mx-auto max-w-[1180px]">
        <Link href="/" className="chip">
          <ArrowLeft size={14} /> Back to NotchAI
        </Link>
        <p className="eyebrow mt-10">Documentation</p>
        <h1 className="display mt-3 text-[clamp(44px,7vw,84px)]">Everything NotchAI does.</h1>
        <p className="mt-5 max-w-[620px] text-[17px] leading-relaxed text-mute">A complete guide to installing, using and troubleshooting NotchAI on Windows.</p>

        <div className="mt-14 grid gap-12 lg:grid-cols-[250px_1fr]">
          <nav aria-label="Documentation contents" className="lg:sticky lg:top-28 lg:max-h-[calc(100vh-8rem)] lg:self-start lg:overflow-y-auto lg:pr-4">
            {DOC_GROUPS.map((g) => (
              <div key={g.group} className="mb-6">
                <p className="text-[12px] font-semibold uppercase tracking-[.14em] text-mute">{g.group}</p>
                <ul className="mt-2 space-y-1">
                  {g.sections.map((s) => (
                    <li key={s.id}>
                      <a href={`#${s.id}`} className="block rounded-lg px-2 py-1 text-[14.5px] text-ink-2 transition hover:bg-black/5 hover:text-ink">
                        {s.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          <article className="min-w-0 max-w-[780px]">
            {DOC_GROUPS.map((g) =>
              g.sections.map((s) => (
                <section key={s.id} id={s.id} className="scroll-mt-28 border-b border-black/5 pb-12 pt-2 first:pt-0 [&:not(:first-child)]:mt-12">
                  <h2 className="text-[28px] font-semibold tracking-tight">{s.title}</h2>
                  {s.blocks.map((b, i) => (
                    <Render key={i} b={b} />
                  ))}
                </section>
              )),
            )}
          </article>
        </div>
      </div>
    </main>
  );
}
