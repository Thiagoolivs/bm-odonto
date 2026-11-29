import { TECNICAS } from "../content";

export function Tecnicas() {
  return (
    <section id="lentes" className="relative bg-[#070606] px-5 pb-24 pt-10 text-bone md:px-10 md:pb-36" aria-label="Técnicas">
      <div className="mx-auto grid max-w-[1440px] gap-y-10 lg:grid-cols-12 lg:gap-x-16">
        <p className="t-eyebrow text-bone/50 lg:col-span-3" data-reveal>
          Técnicas
        </p>
        <div className="lg:col-span-9">
          <h2 className="t-title text-[clamp(2.4rem,8vw,6rem)]" data-lines>
            <span className="line-mask">
              <span data-line>Três técnicas,</span>
            </span>
            <span className="line-mask">
              <span data-line className="text-bone/45">um mesmo cuidado.</span>
            </span>
          </h2>
          <ol className="mt-14 grid gap-10 md:mt-20 md:grid-cols-3 md:gap-8">
            {TECNICAS.map((t, i) => (
              <li key={t.title} className="border-t border-bone/15 pt-6" data-reveal>
                <span className="text-[0.85rem] tabular-nums text-bone/45">0{i + 1}</span>
                <h3 className="t-title mt-3 text-[1.9rem] md:text-[2.2rem]">{t.title}</h3>
                <p className="mt-3 max-w-[22rem] text-[0.98rem] leading-relaxed text-bone/60">{t.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
