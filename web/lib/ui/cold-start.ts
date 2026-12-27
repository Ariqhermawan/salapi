/** The app opened from the phone's icon: one waiting picture, from the first thing a page of ours can draw until Home is
 *  really there (owner, 27 Dec 2026: "belum ada animasi menunggu nya"). Android's worker answers with that picture at once
 *  (public/sw.js, BOOT_HTML); here the same picture lies over the real page (app/layout.tsx, `.sl-boot` in globals.css) and
 *  goes on from where it was. An iPhone, which has no such worker page, gets it from the real page's own first paint.
 *
 *  `html[data-boot]` shows it, `html[data-boot="out"]` lets it go (240 ms). It can never stay: the style sheet itself ends it
 *  1.5 s after the first paint, whatever the scripts do. */

/** The picture: Salapi's boat on moving water inside its disc, and a light that runs round it. The worker's page has the same
 *  one to the letter, and so has its style, between "boot picture" and "end of boot picture" in globals.css
 *  (scripts/pwa-service-worker.test.mts). */
export const COLD_START_PICTURE = `<div class="sl-boot-pic"><i class="sl-boot-ring"></i><i class="sl-boot-arc"></i><div class="sl-boot-disc">` +
  `<svg class="sl-boot-sea" viewBox="0 0 420 100"><path d="M0 10q26-14 52.5 0t52.5 0 52.5 0 52.5 0 52.5 0 52.5 0 52.5 0 52.5 0V100H0z"/></svg>` +
  `<svg class="sl-boot-boat" viewBox="29 29 454 454"><g transform="translate(138.25 138.25) scale(3.68)" fill="none" stroke="#ffffff" stroke-linecap="round" stroke-linejoin="round"><path d="M 6 46 Q 32 60 58 46" stroke-width="5"/><path d="M 41 18 A 10 10 0 1 0 32 27 A 10 10 0 1 1 23 36" stroke-width="7"/></g></svg>` +
  `<svg class="sl-boot-sea sl-boot-near" viewBox="0 0 420 100"><path d="M0 10q26-14 52.5 0t52.5 0 52.5 0 52.5 0 52.5 0 52.5 0 52.5 0 52.5 0V100H0z"/></svg>` +
  `</div></div>`;

/** Runs in <head> before the first paint (app/layout.tsx, with the request's CSP nonce). Two starts are a cold one:
 *  - the page the worker's start page opened: that page leaves the moment it left in `salapi-boot`, and the load that began at
 *    that moment is the one it opened, so an old mark says nothing to a reload, Back or a later visit;
 *  - the installed app's own first page on a phone (an iPhone, or an Android whose worker did not answer): /app, opened by
 *    nothing of ours, with nothing before it in the window. A guest's Home is whole in this HTML, so there it is not shown.
 *  A signed-in person's Home waits for its own figures under the picture (`coldStartDone`); a guest's comes out at once.
 *  --boot-t is how far the picture had got when the old page stopped drawing, which is when this one's answer came. */
export const COLD_START_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,p=performance,t=Number(sessionStorage.getItem("salapi-boot")),` +
  `n=p.getEntriesByType("navigation")[0]||{},from=Math.abs(p.timeOrigin-t)<1000,mine=/(?:^|;\\s*)sb-[^=;]*-auth-token(?:\\.0)?=[^;]/.test(document.cookie);` +
  `if(!from&&!(mine&&location.pathname==="/app"&&n.type==="navigate"&&history.length<2&&!document.referrer&&/Android|iPhone|iPad/.test(navigator.userAgent)` +
  `&&(navigator.standalone===true||matchMedia("(display-mode: standalone)").matches)))return;` +
  `if(from)d.style.setProperty("--boot-t",Math.round(t-p.timeOrigin-(n.responseStart||0))+"ms");d.setAttribute("data-boot",mine?"":"out");` +
  `requestAnimationFrame(function(){setTimeout(function(){d.removeAttribute("data-boot")},2000)})}catch(e){}})()`;

/** Home has what it opens with (app/page.tsx): the picture goes once the photos in view are drawn too. Nothing to do when
 *  there is no picture, or the style sheet has already begun to end it. */
export function coldStartDone(): void {
  const root = document.documentElement;
  if (root.getAttribute("data-boot") !== "") return;
  const photos = [...document.querySelectorAll<HTMLImageElement>("#app-content img")].filter(photo => {
    const { top, bottom, left, right } = photo.getBoundingClientRect();
    return !photo.complete && bottom > 0 && right > 0 && top < window.innerHeight && left < window.innerWidth;
  });
  void Promise.allSettled(photos.map(photo => photo.decode())).then(() => requestAnimationFrame(() => {
    const cover = document.querySelector(".sl-boot");
    if (cover && root.getAttribute("data-boot") === "" && getComputedStyle(cover).opacity === "1") root.setAttribute("data-boot", "out");
  }));
}
