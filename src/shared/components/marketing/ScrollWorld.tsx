"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SCROLL_WORLD_STOPS } from "@/shared/components/marketing/scrollWorldStops";

const clamp = (v: number): number => Math.min(1, Math.max(0, v));

/** Linear interpolation of `x` over the (xs, ys) breakpoints; holds at both ends. */
function piecewise(x: number, xs: number[], ys: number[]): number {
  const last = xs.length - 1;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[last]) return ys[last];
  for (let i = 0; i < last; i++) {
    if (x <= xs[i + 1]) {
      const span = xs[i + 1] - xs[i];
      return span <= 0 ? ys[i + 1] : ys[i] + ((x - xs[i]) / span) * (ys[i + 1] - ys[i]);
    }
  }
  return ys[last];
}

export default function ScrollWorld() {
  const t = useTranslations("ScrollWorld");
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection?.saveData;
    if (reduce || saveData) {
      section.dataset.mode = "static";
      return;
    }

    gsap.registerPlugin(ScrollTrigger);

    const stage = section.querySelector<HTMLElement>("[data-stage]");
    const frames = Array.from(section.querySelectorAll<HTMLElement>("[data-frame]"));
    const articles = Array.from(section.querySelectorAll<HTMLElement>("[data-stop]"));
    const links = Array.from(section.querySelectorAll<HTMLAnchorElement>("[data-rail] a"));
    if (!stage) return;

    const indexes = SCROLL_WORLD_STOPS.map((_, i) => i);
    const focusXs = articles.map((a) => Number(a.dataset.focus ?? 50));
    let marks: number[] = [];
    let current = -1;

    const render = (scroll: number) => {
      if (document.documentElement.hasAttribute("data-modal-open")) return;
      const w = piecewise(scroll, marks, indexes);
      frames.forEach((frame, i) => {
        frame.style.opacity = String(clamp(1 - Math.abs(w - i)));
        frame.style.transform = `scale(${1 + 0.04 * clamp(w - i)})`;
      });
      stage.style.setProperty("--focus-x", `${piecewise(w, indexes, focusXs)}%`);
      const next = Math.round(w);
      if (next !== current) {
        current = next;
        links.forEach((link, i) => {
          link.classList.toggle("is-current", i === next);
          if (i === next) link.setAttribute("aria-current", "step");
          else link.removeAttribute("aria-current");
        });
      }
    };

    const ctx = gsap.context(() => {
      const articleTriggers = articles.map((article) =>
        ScrollTrigger.create({ trigger: article, start: "top top" }),
      );
      const readMarks = () => {
        marks = articleTriggers.map((tr) => tr.start);
      };
      ScrollTrigger.create({
        trigger: section,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => render(self.scroll()),
        onRefresh: (self) => {
          readMarks();
          render(self.scroll());
        },
      });
    }, section);

    return () => {
      ctx.revert();
    };
  }, []);

  return (
    <section
      id="recorrido"
      ref={sectionRef}
      data-world
      data-spy="#recorrido"
      aria-label={t("railLabel")}
      className="group/world relative"
    >
      <div
        data-stage
        className="sticky top-0 h-lvh overflow-hidden bg-foreground group-data-[mode=static]/world:relative group-data-[mode=static]/world:h-[60lvh]"
      >
        {SCROLL_WORLD_STOPS.map((stop, i) => (
          <div
            key={stop.id}
            data-frame
            className="absolute inset-0 will-change-[opacity,transform]"
            style={{ opacity: i === 0 ? 1 : 0 }}
          >
            <Image
              src={stop.poster}
              alt=""
              fill
              sizes="100vw"
              priority={i === 0}
              className="object-cover"
              style={{ objectPosition: "var(--focus-x, 50%) 50%" }}
            />
          </div>
        ))}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-foreground/70 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-foreground/85 via-foreground/40 to-transparent lg:h-1/3 lg:from-foreground/50 lg:via-foreground/15"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden lg:block lg:bg-gradient-to-r lg:from-foreground/85 lg:via-foreground/35 lg:via-35% lg:to-transparent lg:to-65%"
        />

        <nav
          data-rail
          aria-label={t("railLabel")}
          className="absolute right-3 top-1/2 z-20 -translate-y-1/2 group-data-[mode=static]/world:hidden lg:right-6"
        >
          <ul className="flex flex-col items-end gap-3">
            {SCROLL_WORLD_STOPS.map((stop) => (
              <li key={stop.id}>
                <a
                  href={`#parada-${stop.id}`}
                  className="group/dot flex items-center gap-3 py-1 text-white"
                >
                  <span className="hidden font-body text-xs uppercase tracking-widest opacity-0 transition-opacity group-hover/dot:opacity-100 group-focus-visible/dot:opacity-100 group-[.is-current]/dot:opacity-100 lg:block">
                    {t(`stops.${stop.key}.eyebrow`)}
                  </span>
                  <span className="block size-2.5 rounded-full border border-white/80 bg-white/20 transition-all group-hover/dot:bg-white group-[.is-current]/dot:scale-125 group-[.is-current]/dot:border-primary group-[.is-current]/dot:bg-primary" />
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <p
          aria-hidden="true"
          className="absolute bottom-6 left-1/2 z-20 hidden -translate-x-1/2 animate-bounce font-body text-xs uppercase tracking-widest text-white/80 motion-reduce:animate-none group-data-[mode=static]/world:hidden lg:block"
        >
          {t("hint")}
        </p>
      </div>

      <div className="relative z-10 -mt-[100lvh] group-data-[mode=static]/world:mt-0">
        {SCROLL_WORLD_STOPS.map((stop, i) => {
          const Title = i === 0 ? "h1" : "h2";
          return (
            <article
              key={stop.id}
              id={`parada-${stop.id}`}
              data-stop
              data-focus={stop.focusX}
              className="flex min-h-lvh items-end px-6 pb-32 text-white group-data-[mode=static]/world:min-h-0 group-data-[mode=static]/world:bg-background group-data-[mode=static]/world:py-12 group-data-[mode=static]/world:text-foreground lg:px-16 lg:pb-24"
            >
              <div className="max-w-xl pr-8">
                <p className="mb-3 font-body text-xs uppercase tracking-widest text-white/80 group-data-[mode=static]/world:text-primary">
                  {t(`stops.${stop.key}.eyebrow`)}
                </p>
                <Title className="mb-4 font-display text-4xl font-bold leading-tight lg:text-6xl">
                  {t(`stops.${stop.key}.title`)}
                </Title>
                <p className="font-body text-base text-white/90 group-data-[mode=static]/world:text-text-muted lg:text-lg">
                  {t(`stops.${stop.key}.body`)}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
