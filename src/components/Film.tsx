import { Component, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { CHAPTERS, HERO, HERO_FOOTAGE, SHADES, SHAPES, SIMULATOR_NOTE, whatsappLink } from "../content";
import { gsap, onAnchorClick, onFrame, ScrollTrigger } from "../lib/scroll";
import { markHeroReady, whenEntered } from "../lib/app";
import { isSmallScreen, prefersReducedMotion, webglTier } from "../lib/env";
import { film, type ShapeKey } from "../three/filmState";
import { ArrowRight } from "./Icons";

const FilmScene = lazy(() => import("../three/FilmScene"));

class Boundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const fade = (p: number, a: number, b: number, w = 0.035) => Math.max(0, Math.min(1, (p - a) / w, (b - p) / w));

/** mistura a cor da escala com branco: tom da lente no filme */
function tint(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const m = (c: number) => Math.round(255 + (c - 255) * k);
  return `#${((1 << 24) | (m(r) << 16) | (m(g) << 8) | m(b)).toString(16).slice(1)}`;
}

/**
 * Abertura + filme guiado pela rolagem: um único canvas fixo (sticky) enquanto
 * o texto de cada capítulo entra e sai. A abertura pode ser trocada por vídeo real (HERO_FOOTAGE).
 */
export function Film() {
  const wrap = useRef<HTMLDivElement>(null);
  const heroCopy = useRef<HTMLDivElement>(null);
  const chapterEls = useRef<(HTMLDivElement | null)[]>([]);
  const railEls = useRef<(HTMLLIElement | null)[]>([]);
  const bar = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const footage = useRef<HTMLVideoElement>(null);
  const posters = useRef<(HTMLImageElement | null)[]>([]);
  const [gpu] = useState(() => webglTier() === "gpu");
  const [failed, setFailed] = useState(!gpu);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(true);
  const [shade, setShade] = useState<(typeof SHADES)[number]["key"]>("BL2");
  const [shape, setShape] = useState<ShapeKey>("oval");
  const small = isSmallScreen();

  useEffect(() => {
    film.reduced = prefersReducedMotion();
    const wideMq = window.matchMedia("(min-width: 1024px)");
    const setWide = () => (film.wide = wideMq.matches ? 1 : 0);
    setWide();
    wideMq.addEventListener("change", setWide);
    if (!gpu) markHeroReady();
    const t = window.setTimeout(markHeroReady, 5000);

    const io = new IntersectionObserver(([e]) => setActive(e.isIntersecting), { rootMargin: "20% 0px" });
    io.observe(wrap.current!);
    const move = (e: PointerEvent) => {
      film.mx = (e.clientX / innerWidth) * 2 - 1;
      film.my = (e.clientY / innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", move, { passive: true });
    const st = ScrollTrigger.create({
      trigger: wrap.current,
      start: "top top",
      end: "bottom bottom",
      onUpdate: (self) => (film.progress = self.progress),
    });
    const stop = whenEntered(() => {
      film.introAt = gsap.ticker.time + 0.1;
      footage.current?.play().catch(() => {});
    });

    // textos e trilho de capítulos acompanham o progresso
    const off = onFrame(() => {
      const p = film.progress;
      const h = heroCopy.current;
      if (h) {
        const o = 1 - Math.min(1, Math.max(0, (p - 0.015) / 0.06));
        h.style.opacity = String(o);
        h.style.transform = `translate3d(0, ${-(1 - o) * 60}px, 0)`;
        h.style.visibility = o > 0.01 ? "visible" : "hidden";
      }
      CHAPTERS.forEach((c, i) => {
        const el = chapterEls.current[i];
        if (!el) return;
        const o = fade(p, c.at[0], c.at[1]);
        el.style.opacity = String(o);
        el.style.transform = `translate3d(0, ${(1 - o) * (p < c.at[0] + 0.05 ? 40 : -40)}px, 0)`;
        el.style.visibility = o > 0.01 ? "visible" : "hidden";
        el.style.pointerEvents = o > 0.6 ? "auto" : "none";
        const r = railEls.current[i];
        if (r) r.dataset.on = p >= c.at[0] - 0.02 && p < (CHAPTERS[i + 1]?.at[0] ?? 1.1) - 0.02 ? "1" : "0";
      });
      if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0, (p - 0.1) / 0.85)})`;
      if (rail.current) rail.current.style.opacity = String(Math.min(1, Math.max(0, (p - 0.07) / 0.04)));
      if (footage.current) footage.current.style.opacity = String(1 - Math.min(1, Math.max(0, (p - 0.03) / 0.07)));
      // sem GPU: pôsteres por capítulo
      const idx = p < 0.12 ? 0 : p < 0.37 ? 1 : p < 0.64 ? 2 : 3;
      posters.current.forEach((img, i) => img && (img.style.opacity = i === idx ? "1" : "0"));
    });

    return () => {
      clearTimeout(t);
      wideMq.removeEventListener("change", setWide);
      io.disconnect();
      window.removeEventListener("pointermove", move);
      st.kill();
      stop();
      off();
    };
  }, [gpu]);

  useEffect(() => {
    const s = SHADES.find((x) => x.key === shade)!;
    film.shade = { lens: tint(s.swatch, 0.75), tooth: tint(s.swatch, 1) };
  }, [shade]);
  useEffect(() => {
    film.shape = shape;
  }, [shape]);

  // entrada do texto da abertura
  useEffect(() => {
    const reduced = prefersReducedMotion();
    let unsub = () => {};
    const ctx = gsap.context(() => {
      gsap.set("[data-h-line]", { yPercent: reduced ? 0 : 110 });
      gsap.set("[data-h-fade]", { opacity: reduced ? 1 : 0, y: reduced ? 0 : 16 });
      unsub = whenEntered(() =>
        ctx.add(() => {
          gsap
            .timeline({ delay: reduced ? 0 : 1.1 })
            .to("[data-h-line]", { yPercent: 0, duration: 1.6, ease: "expo.out", stagger: 0.09 })
            .to("[data-h-fade]", { opacity: 1, y: 0, duration: 1.2, ease: "expo.out", stagger: 0.06 }, 0.5);
        }),
      );
    }, wrap);
    return () => {
      unsub();
      ctx.revert();
    };
  }, []);

  return (
    <div id="inicio" ref={wrap} className="relative h-[640svh] bg-[#070606] text-bone">
      <div className="sticky top-0 h-svh overflow-hidden">
        {/* palco 3D */}
        {!failed && (
          <div className="absolute inset-0 transition-opacity duration-[1600ms]" style={{ opacity: ready ? 1 : 0 }}>
            <Boundary onError={() => setFailed(true)}>
              <Suspense fallback={null}>
                <FilmScene
                  active={active}
                  maxDpr={small ? 1.4 : 2}
                  effects={!small}
                  onReady={() => {
                    setReady(true);
                    markHeroReady();
                  }}
                />
              </Suspense>
            </Boundary>
          </div>
        )}
        {failed &&
          [0, 1, 2, 3].map((i) => (
            <img
              key={i}
              ref={(el) => {
                posters.current[i] = el;
              }}
              src={`/media/film-${i}${small ? "-m" : ""}.webp`}
              alt=""
              aria-hidden
              loading={i === 0 ? "eager" : "lazy"}
              className="absolute inset-0 h-full w-full object-cover transition-opacity duration-700"
              style={{ opacity: i === 0 ? 1 : 0 }}
            />
          ))}
        {HERO_FOOTAGE && (
          <video
            ref={footage}
            src={HERO_FOOTAGE.src}
            poster={HERO_FOOTAGE.poster}
            muted
            loop
            playsInline
            autoPlay
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[48%] bg-gradient-to-t from-[#070606] via-[#070606]/60 to-transparent lg:h-[38%]" />

        {/* abertura */}
        <div ref={heroCopy} className="absolute inset-0 z-10 flex flex-col justify-end px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-24 md:px-10 md:pb-10">
          <p data-h-fade className="t-eyebrow mb-5 max-w-[16rem] text-bone/60 lg:absolute lg:left-10 lg:top-[7.5rem] lg:mb-0">
            {HERO.eyebrow}
          </p>
          <h1 className="t-display text-[clamp(3.15rem,14.2vw,9.6rem)] lg:max-w-[60vw] lg:text-[clamp(4rem,8.2vw,9.6rem)]">
            {HERO.title.map((l) => (
              <span key={l} className="line-mask">
                <span data-h-line>{l}</span>
              </span>
            ))}
          </h1>
          <div className="mt-7 flex flex-col gap-7 lg:mt-10 lg:flex-row lg:items-end lg:justify-between">
            <div data-h-fade className="flex flex-wrap items-center gap-x-5 gap-y-3 whitespace-nowrap">
              <a href={whatsappLink()} target="_blank" rel="noopener" className="btn btn-light" data-cursor="Agendar">
                {HERO.cta}
                <span className="btn-arrow">
                  <ArrowRight size={14} strokeWidth={1.8} />
                </span>
              </a>
              <a href="#resultados" onClick={onAnchorClick} className="u-link text-[0.95rem] font-medium text-bone/80">
                Ver resultados
              </a>
            </div>
            <ul className="grid grid-cols-3 gap-4 border-t border-bone/15 pt-4 lg:w-[min(46vw,640px)] lg:gap-8">
              {HERO.seals.map((s) => (
                <li data-h-fade key={s.title} className="text-[0.8rem] leading-snug md:text-[0.9rem]">
                  <span className="block font-medium">{s.title}</span>
                  <span className="block text-bone/55">{s.note}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* capítulos */}
        {CHAPTERS.map((c, i) => (
          <div
            key={c.n}
            ref={(el) => {
              chapterEls.current[i] = el;
            }}
            className="absolute inset-x-5 bottom-[max(5.5rem,calc(env(safe-area-inset-bottom)+5rem))] z-10 opacity-0 md:inset-x-10 lg:bottom-auto lg:left-10 lg:right-auto lg:top-[24%] lg:w-[38vw]"
            style={{ visibility: "hidden" }}
          >
            <p className="t-eyebrow text-bone/55">
              ({c.n}) {c.name}
            </p>
            <h2 className="t-title mt-4 text-[clamp(2.3rem,9vw,5.2rem)]">
              {c.title.map((l, k) => (
                <span key={l} className={`block ${k === 1 ? "text-bone/50" : ""}`}>
                  {l}
                </span>
              ))}
            </h2>
            <p className="mt-5 max-w-[26rem] text-[1rem] leading-relaxed text-bone/65">{c.text}</p>

            {i === 1 && (
              <div className="mt-6" data-no-drag>
                <div className="flex items-center gap-2" role="radiogroup" aria-label="Tonalidade">
                  {SHADES.map((s) => {
                    const on = s.key === shade;
                    return (
                      <button
                        key={s.key}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={`Tonalidade ${s.key}`}
                        onClick={() => setShade(s.key)}
                        className="group flex flex-col items-center gap-1.5"
                      >
                        <span
                          className={`h-8 w-8 rounded-full transition-all duration-500 ${on ? "ring-1 ring-bone ring-offset-4 ring-offset-[#070606]" : "opacity-70 group-hover:opacity-100"}`}
                          style={{ background: s.swatch }}
                        />
                        <span className={`text-[0.7rem] tabular-nums transition-colors ${on ? "text-bone" : "text-bone/45"}`}>{s.key}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-5 flex gap-5 text-[0.9rem]" role="radiogroup" aria-label="Formato">
                  {SHAPES.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      role="radio"
                      aria-checked={shape === s.key}
                      onClick={() => setShape(s.key)}
                      className={`border-b pb-1 transition-colors duration-500 ${shape === s.key ? "border-bone text-bone" : "border-transparent text-bone/45 hover:text-bone/80"}`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <p className="mt-5 text-[0.78rem] text-bone/45">{SIMULATOR_NOTE}</p>
              </div>
            )}
          </div>
        ))}

        {/* trilho de capítulos */}
        <div
          ref={rail}
          className="pointer-events-none absolute inset-x-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-10 opacity-0 md:inset-x-10 md:bottom-8"
        >
          <ol className="hidden justify-end gap-8 text-[0.8rem] lg:flex">
            {CHAPTERS.map((c, i) => (
              <li
                key={c.n}
                ref={(el) => {
                  railEls.current[i] = el;
                }}
                data-on="0"
                className="text-bone/35 transition-colors duration-500 data-[on='1']:text-bone"
              >
                {c.n} {c.name}
              </li>
            ))}
          </ol>
          <div className="mt-3 h-px w-full bg-bone/12">
            <div ref={bar} className="h-full origin-left bg-bone/80" style={{ transform: "scaleX(0)" }} />
          </div>
        </div>
      </div>
    </div>
  );
}
