"use client";

import { longTitle } from "@/lib/ui/web-title";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { RiArrowLeftSLine } from "@remixicon/react";
import styles from "./WebReader.module.css";

export { styles as webReaderStyles };

export type ReaderSection = { title: string; body: ReactNode };
const sectionId = (name: string, index: number) => `${name}-section-${index}`;

/**
 * A page to read in the web version on a computer (owner, 20 Dec 2026: Learn opened as the 480 px phone column): Docs'
 * shape, with a title row, every section's title in a sticky rail on the left and every section open on the right. The
 * rail lights the section in view and a tap scrolls to it. Learn and the legal pages draw it before their phone screen,
 * which stays mounted out of sight (globals.css [data-web-learn] / [data-web-legal] ~ *); CSS shows it only on a computer.
 */
export default function WebReader({ name, title, backLabel, onBack, railLabel, intro, sections, footer }: {
  name: "learn" | "legal"; title: string; backLabel: string; onBack: () => void; railLabel: string;
  intro?: ReactNode; sections: ReaderSection[]; footer?: ReactNode;
}) {
  const [current, setCurrent] = useState(0);
  const page = useRef<HTMLDivElement>(null);
  const held = useRef(0);
  const id = (index: number) => sectionId(name, index);
  const count = sections.length;
  // The rail marks the last section whose title has passed the top third of the window, and the last one once the page
  // is at its end (it may never reach the top). A tap holds its own section while the smooth scroll runs (as WebDocs).
  useEffect(() => {
    const scroller = page.current?.closest(".sl-main") ?? document.scrollingElement;
    const pick = () => {
      if (Date.now() < held.current || !scroller) return;
      const line = window.innerHeight / 3;
      let at = 0;
      for (let index = 0; index < count; index++) { const node = document.getElementById(sectionId(name, index)); if (node && node.getBoundingClientRect().top <= line) at = index; }
      if (scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) at = count - 1;
      setCurrent(at);
    };
    document.addEventListener("scroll", pick, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", pick, { capture: true });
  }, [name, count]);
  // The app scrolls in .sl-main, so the tap scrolls it itself (scrollIntoView moved only the window in headless Chromium).
  const go = (index: number) => {
    held.current = Date.now() + 900;
    setCurrent(index);
    const node = document.getElementById(id(index)), scroller = page.current?.closest(".sl-main");
    if (!node) return;
    if (!scroller) return node.scrollIntoView({ behavior: "smooth", block: "start" });
    scroller.scrollTo({ top: scroller.scrollTop + node.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 24, behavior: "smooth" });
  };

  return <div ref={page} className={styles.page} data-web-only data-web-wide {...{ [`data-web-${name}`]: "" }}>
    <header className={styles.head}>
      <button type="button" className={styles.back} aria-label={backLabel} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1 data-long={longTitle(title)}>{title}</h1>
    </header>
    <div className={styles.columns}>
      <nav className={styles.rail} aria-label={railLabel}>
        <ol>{sections.map((section, index) => <li key={section.title}>
          <button type="button" aria-current={current === index ? "true" : undefined} onClick={() => go(index)}>{section.title}</button>
        </li>)}</ol>
      </nav>
      <div className={styles.main}>
        {intro}
        {sections.map((section, index) => <section key={section.title} id={id(index)} className={styles.section} aria-labelledby={`${id(index)}-title`}>
          <h2 id={`${id(index)}-title`}>{section.title}</h2>
          {section.body}
        </section>)}
        {footer ? <footer className={styles.foot}>{footer}</footer> : null}
      </div>
    </div>
  </div>;
}
