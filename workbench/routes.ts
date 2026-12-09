import { Schema } from "effect";
import { Route } from "effect/ui";

export const WorkbenchRoute = Route.union(
  {
    Example: Route.make("/:name", { params: { name: Schema.String } }),
    NotFound: Route.make("/*"),
  },
  Route.redirect("/", () => ({
    _tag: "Example",
    params: { name: "request-flow" },
    search: {},
  })),
);
