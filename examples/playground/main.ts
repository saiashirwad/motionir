import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { browser as frames } from "./frames.ts";
import { load } from "./load.ts";
import { act, copy, live } from "./transport.ts";
import { playground } from "./ui/app.ts";

const loaded = load(location.search);

const app = () =>
  BrowserHost.mount(playground(loaded), {}, document.body).pipe(
    Layer.provide(
      Layer.merge(act, copy).pipe(
        Layer.provideMerge(Layer.merge(live(loaded.scene), frames)),
      ),
    ),
  );

Layer.launch(app()).pipe(Effect.runFork);
