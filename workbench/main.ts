import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { browser as frames } from "./frames.ts";
import { WorkbenchRoute } from "./routes.ts";
import { App } from "./ui/app.ts";

const Main = BrowserHost.mount(
  App,
  Router.props(WorkbenchRoute),
  document.body,
).pipe(
  Layer.provide([
    BrowserRouter.layer({ routes: WorkbenchRoute }),
    FetchHttpClient.layer,
    frames,
  ]),
);

Effect.promise(() =>
  Promise.all([...document.fonts].map((face) => face.load())),
).pipe(Effect.andThen(Layer.launch(Main)), Effect.runFork);
