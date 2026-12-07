import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export function LegalPage({ eyebrow, title, intro, sections }: { eyebrow: string; title: string; intro: string; sections: { h: string; p: string }[] }) {
  return (
    <main className="relative px-5 pb-28 pt-36">
      <div className="dots dots-fade pointer-events-none absolute inset-0 -z-10" />
      <article className="mx-auto max-w-[720px]">
        <Link href="/" className="chip"><ArrowLeft size={14} /> Back to NotchAI</Link>
        <p className="eyebrow mt-10">{eyebrow}</p>
        <h1 className="display mt-3 text-[clamp(44px,7vw,84px)]">{title}</h1>
        <p className="mt-6 rounded-2xl border border-volt/20 bg-volt/5 p-4 text-[15px] leading-relaxed text-ink-2">{intro}</p>
        <div className="mt-12 space-y-10">
          {sections.map((s) => (
            <section key={s.h}>
              <h2 className="text-[22px] font-semibold tracking-tight">{s.h}</h2>
              <p className="mt-3 text-[16px] leading-relaxed text-mute">{s.p}</p>
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}
