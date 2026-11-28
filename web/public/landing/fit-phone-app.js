(() => {
  const screen = document.querySelector(".mock-screen");
  const frame = screen?.querySelector("iframe.live-app");
  if (!screen || !frame) return;

  const fit = () => {
    const scale = Math.min(screen.clientWidth / 390, screen.clientHeight / 844);
    screen.style.setProperty("--phone-fit-scale", String(scale));
  };

  fit();
  new ResizeObserver(fit).observe(screen);
})();
