import type { Html } from "effect/ui/html";
import { inputsView } from "./inputs.ts";
import type { Context, Model } from "./state.ts";
import type { Message } from "./message.ts";

export const asideView = (h: Html.H<Message>, model: Model, context: Context) =>
  h.aside
    .class("aside")
    .children(
      inputsView(h, model, context),
      h.section.children(
        h.h2.children("Facts"),
        h.dl
          .class("facts")
          .children(
            context.facts.flatMap(([label, value]) => [
              h.dt.children(label),
              h.dd.children(value),
            ]),
          ),
      ),
    );
