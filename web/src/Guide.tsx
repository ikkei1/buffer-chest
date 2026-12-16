// The guide: what a host needs, the four steps from a new server to a friend in it, the map, the edge, and what to
// check when someone cannot join.

import { For } from "solid-js";

import { type Key, t } from "./i18n.ts";

const STEPS = [1, 2, 3, 4] as const;

export function Guide() {
  return (
    <article class="guide">
      <h1>{t("guide.title")}</h1>
      <p class="lead">{t("guide.intro")}</p>
      <section class="card">
        <h3>{t("guide.needsTitle")}</h3>
        <ul>
          <li>{t("guide.needs1")}</li>
          <li>{t("guide.needs2")}</li>
          <li>{t("guide.needs3")}</li>
        </ul>
      </section>
      <ol class="steps">
        <For each={STEPS}>
          {(n) => (
            <li class="card">
              <h3>{t(`guide.step${n}Title` as Key)}</h3>
              <p>{t(`guide.step${n}` as Key)}</p>
            </li>
          )}
        </For>
      </ol>
      <section class="card">
        <h3>{t("guide.saveTitle")}</h3>
        <p>{t("guide.save")}</p>
      </section>
      <section class="card">
        <h3>{t("guide.edgeTitle")}</h3>
        <p>{t("guide.edge1")}</p>
        <p>{t("guide.edge2")}</p>
      </section>
      <section class="card">
        <h3>{t("guide.troubleTitle")}</h3>
        <ul>
          <li>{t("guide.trouble1")}</li>
          <li>{t("guide.trouble2")}</li>
          <li>{t("guide.trouble3")}</li>
          <li>{t("guide.trouble4")}</li>
        </ul>
      </section>
    </article>
  );
}
