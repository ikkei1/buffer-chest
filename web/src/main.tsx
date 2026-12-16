import { render } from "@solidjs/web";

import { boot } from "./App.tsx";
import { isolate } from "./isolate.ts";
import "./styles.css";

// (on a host without the isolation headers, the page is loaded again through its service worker first)
if (await isolate()) void boot(document.getElementById("app")!, (app, root) => render(app as () => never, root));
