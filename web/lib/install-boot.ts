// The boot half of You › Install Salapi (lib/ui/install.ts), kept free of React so the root layout (a Server Component)
// can inline it in <head> with the request's nonce.

export const INSTALL_EVENT = "salapi:install";

/** The browser's own mini-infobar is left as it is (no preventDefault): the event is only kept for the row. */
export const INSTALL_BOOT_SCRIPT = `(function(){try{var w=window;w.__salapiInstall={prompt:null,installed:false};` +
  `w.addEventListener('beforeinstallprompt',function(e){w.__salapiInstall.prompt=e;w.dispatchEvent(new Event('${INSTALL_EVENT}'))});` +
  `w.addEventListener('appinstalled',function(){w.__salapiInstall.prompt=null;w.__salapiInstall.installed=true;w.dispatchEvent(new Event('${INSTALL_EVENT}'))})` +
  `}catch(e){}})()`;
