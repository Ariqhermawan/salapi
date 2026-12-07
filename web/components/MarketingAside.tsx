"use client";

// The desktop introduction stays English; app controls retain their locale.
import Link from "next/link";
import Image from "next/image";
import { Wordmark, MakerLockup, PoweredByStellar } from "@/components/ui/kit";
import { arisanClosed } from "@/lib/arisan-availability";

export default function MarketingAside() {
  return (
    <aside className="sl-marketing hidden lg:flex" lang="en">
      <div className="sl-brand">
        <Wordmark size={30} c="var(--sl-ink)" dot="var(--sl-primary)" />
        <MakerLockup c="var(--sl-sub)" />
      </div>
      <span className="sl-marketing-badge"><span />Built on Stellar Testnet</span>
      <div>
        <h1>
          Money for
          <br />
          everyone.
          <br />
          <span>Technology,
            <br />
            invisible.
          </span>
        </h1>
      </div>
      <div className="sl-marketing-story">
        <p>Community money, with a clearer view of every step.</p>
        <div className="sl-marketing-art"><Image src="/illustrations/giving.png" width="170" height="170" alt="Two people sharing a blue heart" /></div>
        <p>Give with proof, save together, and send by name.</p>
      </div>
      {/* No prefetch: these desktop-only links sit in view on every page, and prefetching their routes on load sent
          requests (each through the session check) that competed with the screen's own reads. Arisan is closed. */}
      <div className="sl-marketing-links">
        <Link href="/causes" prefetch={false}>Give with clarity <span>↗</span></Link>
        {arisanClosed ? null : <Link href="/arisan">Save together <span>↗</span></Link>}
        <Link href="/send" prefetch={false}>Send by @ <span>↗</span></Link>
      </div>
      <footer className="sl-marketing-footer">
        <div className="sl-marketing-powered"><PoweredByStellar c="var(--sl-ink)" /></div>
        <Link href="/docs" prefetch={false}>Public documentation <span aria-hidden="true">↗</span></Link>
        <small>Testnet only. No real-money donations or cash-out.</small>
      </footer>
    </aside>
  );
}
