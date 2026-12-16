// A cross-origin isolated page on a host that does not send the headers for it (GitHub Pages): the site's service
// worker (public/coi-sw.js) adds them, once it is installed and the page is loaded again through it. Once a tab: if
// the page is still not isolated after that, it goes on and says what is wrong.

import { BASE } from "./config.ts";

const TRIED = "bufferchest-isolate";

/** Whether the page goes on (false: it is being loaded again). */
export async function isolate(): Promise<boolean> {
  if (crossOriginIsolated) {
    sessionStorage.removeItem(TRIED);
    return true;
  }
  if (!("serviceWorker" in navigator) || !isSecureContext) return true;
  if (sessionStorage.getItem(TRIED)) return true;
  sessionStorage.setItem(TRIED, "1");
  try {
    await navigator.serviceWorker.register(`${BASE}coi-sw.js`, { scope: BASE });
    await navigator.serviceWorker.ready;
  } catch (e) {
    console.warn("the service worker could not be installed", e);
    return true;
  }
  location.reload();
  return false;
}
