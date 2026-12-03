import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { browser as frames } from "./frames.ts";
import { load } from "./load.ts";
import { act, copy, live } from "./transport.ts";
import { invalid, playground } from "./ui/app.ts";

const loaded = load(location.search);

const app = () =>
  Layer.suspend(() =>
    loaded.kind === "ready"
      ? BrowserHost.mount(playground(loaded), {}, document.body).pipe(
          Layer.provide(Layer.merge(act, copy).pipe(Layer.provideMerge(Layer.merge(live(loaded.scene), frames)))),
        )
      : BrowserHost.mount(invalid(loaded.title, loaded.diagnostics), {}, document.body),
  );

Layer.launch(app()).pipe(Effect.runFork);
