import type { Html } from "effect/ui/html";

export type H<Msg> = Html.H<Msg>;

const path = <Msg>(h: H<Msg>, d: string) =>
  h.svg.attr("viewBox", "0 0 16 16").children(h.path.attr("d", d));

export const pause = <Msg>(h: H<Msg>) =>
  h.svg
    .class("solid")
    .attr("viewBox", "0 0 16 16")
    .children(
      h.rect
        .attr("x", "4")
        .attr("y", "3")
        .attr("width", "3")
        .attr("height", "10")
        .attr("rx", "1"),
      h.rect
        .attr("x", "9")
        .attr("y", "3")
        .attr("width", "3")
        .attr("height", "10")
        .attr("rx", "1"),
    );

export const play = <Msg>(h: H<Msg>) =>
  h.svg
    .class("solid")
    .attr("viewBox", "0 0 16 16")
    .children(
      h.path.attr(
        "d",
        "M5 3.5v9a.5.5 0 0 0 .77.42l7-4.5a.5.5 0 0 0 0-.84l-7-4.5A.5.5 0 0 0 5 3.5z",
      ),
    );

export const restart = <Msg>(h: H<Msg>) =>
  path(h, "M3 8a5 5 0 1 0 1.5-3.5M3 2.5V5h2.5");

export const close = <Msg>(h: H<Msg>) => path(h, "M4 4l8 8M12 4l-8 8");

export const chevron = <Msg>(h: H<Msg>) => path(h, "M4.5 6.5L8 10l3.5-3.5");

export const up = <Msg>(h: H<Msg>) => path(h, "M4 10l4-4 4 4");

export const down = <Msg>(h: H<Msg>) => path(h, "M4 6l4 4 4-4");
