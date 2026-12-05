// The window's width and height as plain numbers (CSS px) on <html>, as `--vw-n` / `--vh-n`, set before the first
// paint and kept current on resize. From 640 px wide the app is drawn inside a phone frame scaled to fit the window
// (app/globals.css, `.sl-shell-preview { --device-s }`); that scale is worked out from these numbers.
//
// It used to be `tan(atan2(100dvh - 48px, 868px))`, the CSS trick for turning a length into a number. iPad Safari
// (owner's report, 2026-12-06, an 820 x 1090 window) read the angle atan2() gives in degrees as radians, so tan() came
// out small and negative: the phone was drawn tiny and upside down. Plain arithmetic on numbers has no such risk.
export const VIEWPORT_BOOT_SCRIPT =
  `(function(){try{var d=document.documentElement,f=function(){` +
  `d.style.setProperty("--vw-n",String(d.clientWidth||innerWidth));` +
  `d.style.setProperty("--vh-n",String(d.clientHeight||innerHeight))};` +
  `f();addEventListener("resize",f);addEventListener("orientationchange",f)}catch(e){}})()`;
