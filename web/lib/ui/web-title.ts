/** On the web version the menu sits in the middle of the row every page's 48 px title starts (app/globals.css). A title
 *  longer than this would run under it at some window from 1024 px up, so it reads on two smaller lines
 *  (`h1[data-long]`). Counted in letters, so the server's own HTML is right and nothing moves once the page is live;
 *  e2e/web-top-menu.spec.ts measures every page's title against the menu in four languages. */
const FITS = 10;

export const longTitle = (title: string): "" | undefined => [...title].length > FITS ? "" : undefined;
