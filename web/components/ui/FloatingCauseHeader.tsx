"use client";

import { RiArrowLeftSLine } from "@remixicon/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./FloatingCauseHeader.module.css";

export function CausePageTitle({ title, className = "" }: { title: string; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const heading = ref.current;
    if (!heading) return;
    const fit = () => {
      for (const step of ["0", "1", "2"]) {
        heading.dataset.step = step;
        const height = Number.parseFloat(getComputedStyle(heading).lineHeight);
        if (heading.offsetHeight < height * 2.5) break;
      }
    };
    fit();
    let width = heading.clientWidth;
    const observer = new ResizeObserver(() => {
      if (heading.clientWidth === width) return;
      width = heading.clientWidth;
      fit();
    });
    observer.observe(heading);
    document.fonts.addEventListener("loadingdone", fit);
    return () => { observer.disconnect(); document.fonts.removeEventListener("loadingdone", fit); };
  }, [title]);
  return <h1 ref={ref} data-page-title className={`${styles.pageTitle} ${className}`}>{title}</h1>;
}

export default function FloatingCauseHeader({ title, onBack, trailing, overlay = true, backLabel = "Back" }: {
  title: string; onBack: () => void; trailing?: ReactNode; overlay?: boolean; backLabel?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const header = ref.current;
    const line = titleRef.current;
    const scroller = header?.closest<HTMLElement>("#app-content");
    const pageTitle = header?.parentElement?.querySelector<HTMLElement>("[data-page-title]");
    if (!header || !line || !scroller || !pageTitle) return;
    const update = () => {
      const scrolled = scroller.scrollTop > 2;
      const past = scrolled && pageTitle.getBoundingClientRect().top <= line.getBoundingClientRect().top;
      header.toggleAttribute("data-scrolled", scrolled);
      if (header.hasAttribute("data-title-in-bar") !== past) {
        header.toggleAttribute("data-title-in-bar", past);
        pageTitle.toggleAttribute("data-title-in-bar", past);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(pageTitle);
    observer.observe(scroller);
    scroller.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", update);
      pageTitle.removeAttribute("data-title-in-bar");
    };
  }, [title]);

  return <header ref={ref} className={styles.header} data-cause-floating-header data-overlay={overlay || undefined}>
    <button type="button" className={styles.button} aria-label={backLabel} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
    <span ref={titleRef} className={styles.barTitle} data-cause-bar-title aria-hidden="true">{title}</span>
    {trailing && <div className={styles.trailing}>{trailing}</div>}
  </header>;
}
