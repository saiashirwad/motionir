import type { Html } from "effect/ui/html";
import { seconds } from "../proofs.ts";
import { inputsView } from "./inputs.ts";
import type { Context, Model } from "./state.ts";
import type { Message } from "./message.ts";

export const asideView = (h: Html.H<Message>, model: Model, context: Context) =>
  h.aside.class("aside").children(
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
    h.section.children(
      h.h2.children("Events"),
      h.lazy(
        (h, events) =>
          h.ul
            .class("events")
            .children(
              events.length === 0
                ? h.li.class("empty").children("None yet")
                : events
                    .toReversed()
                    .map((event) =>
                      h.li
                        .class("event")
                        .children(
                          h.span.children(seconds(Math.max(0, event.at))),
                          h.span.children(`${event.param} → ${event.value}`),
                        ),
                    ),
            ),
        model.events,
      ),
    ),
  );
