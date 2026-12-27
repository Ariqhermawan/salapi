/** The seam between the worker's cold-start page (public/sw.js, BOOT_HTML) and the page that takes its place. That page
 *  leaves the moment it left in `salapi-boot`; the page whose load began at that moment is the one it opened, so an old mark
 *  says nothing to a reload, Back or a later visit. Then globals.css (`html[data-boot]`) lays the same logo over the first
 *  paint and fades it out, its rocking going on from where it stopped (--boot-t, one turn is 3.6 s). Runs in <head> before
 *  the first paint (app/layout.tsx, with the request's CSP nonce). Without it the page simply appears. */
export const COLD_START_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,t=Number(sessionStorage.getItem("salapi-boot"));` +
  `if(!(Math.abs(performance.timeOrigin-t)<1000))return;` +
  `d.style.setProperty("--boot-t",(t-Date.now())%3600+"ms");d.setAttribute("data-boot","");` +
  `requestAnimationFrame(function(){setTimeout(function(){d.removeAttribute("data-boot")},1000)})}catch(e){}})()`;
