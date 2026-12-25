// The waves behind every screen and on Home's balance card (globals.css `.sl-app-frame::before`): 150 KB of drawing that a
// first visit downloaded beside the app's code and the first photo. Their rules wait for `data-waves` on <html>.

export const WAVES_KEY = "salapi.waves";
/** How long a phone still has the pictures after it last asked for them (next.config.ts: a day, then shown for seven). */
export const WAVES_KEPT_MS = 604_800_000;

/** Runs in <head> before the first paint (app/layout.tsx, with the request's CSP nonce). A phone that has the pictures
 *  draws them from the first paint, as before. Any other asks for the page's one after the page has loaded, and it fades
 *  in when it is there. Without the script there is only the plain page colour, never a solid block of blue. */
export const WAVES_BOOT_SCRIPT = `(function(){var r=document.documentElement,k='${WAVES_KEY}',kept=false;` +
  `try{kept=Date.now()-localStorage.getItem(k)<${WAVES_KEPT_MS}}catch(e){}` +
  `if(kept)return r.setAttribute('data-waves','');` +
  `addEventListener('load',function(){var i=new Image;i.onload=function(){r.setAttribute('data-waves','in');` +
  `try{localStorage.setItem(k,Date.now())}catch(e){}};` +
  `i.src='/illustrations/page-pattern-'+(r.getAttribute('data-theme')==='dark'?'dark':'light')+'.webp'},{once:true})})()`;
