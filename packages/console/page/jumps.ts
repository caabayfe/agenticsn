// Jumps within the page, in the browser: a sheet's list of places to go to (ADR-0073, ADR-0075).

// A link to a place in the page scrolls there and leaves the address alone: the address names
// the workspace the page serves, and a reload must find it again.
export function jumpWithinPage(): void {
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    event.preventDefault();
    const place = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    if (place === null) return;
    place.scrollIntoView();
    // The keyboard goes on from where the person jumped to.
    place.querySelector<HTMLElement>("[tabindex]")?.focus({ preventScroll: true });
  });
}

// The page's header stays on screen. What stays under it, and where a jump stops, follow its
// height, which changes with the window's width.
export function measureHeader(): void {
  const header = document.getElementById("head");
  if (header === null) return;
  document.documentElement.style.setProperty("--head", `${header.offsetHeight}px`);
}
