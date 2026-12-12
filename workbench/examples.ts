import { Context, Effect, Layer, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Query } from "effect/ui";
import { Loaded } from "./load.ts";

export class ExampleNotFound extends Schema.TaggedError<ExampleNotFound>()(
  "ExampleNotFound",
  { name: Schema.String },
) {}

export class ExampleLoadError extends Schema.TaggedError<ExampleLoadError>()(
  "ExampleLoadError",
  { name: Schema.String, reason: Schema.String },
) {}

export class ExampleListError extends Schema.TaggedError<ExampleListError>()(
  "ExampleListError",
  { reason: Schema.String },
) {}

export class Examples extends Context.Service<
  Examples,
  {
    readonly list: Effect.Effect<ReadonlyArray<string>, ExampleListError>;
    get(
      name: string,
    ): Effect.Effect<Loaded, ExampleNotFound | ExampleLoadError>;
  }
>()("motionir/Examples") {
  static readonly layerHttp = Layer.effect(
    Examples,
    Effect.gen(function* () {
      const api = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequestInput(HttpClientRequest.prependUrl("/api")),
      );
      const list = HttpClient.filterStatusOk(api)
        .get("/examples")
        .pipe(
          Effect.flatMap(
            HttpClientResponse.schemaBodyJson(Schema.Array(Schema.String)),
          ),
          Effect.mapError(
            (error) => new ExampleListError({ reason: error.message }),
          ),
        );
      const get = Effect.fnUntraced(function* (name: string) {
        const failed = (error: { readonly message: string }) =>
          new ExampleLoadError({ name, reason: error.message });
        const response = yield* api
          .get(`/examples/${encodeURIComponent(name)}`)
          .pipe(Effect.mapError(failed));
        if (response.status === 404)
          return yield* new ExampleNotFound({ name });
        return yield* HttpClientResponse.filterStatusOk(response).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(Loaded)),
          Effect.mapError(failed),
        );
      });
      return Examples.of({ list, get });
    }),
  );
}

export class ListExamples extends Query.Service<ListExamples>()(
  "motionir/ListExamples",
  {
    success: Schema.Array(Schema.String),
    error: ExampleListError,
    staleTime: "5 seconds",
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(Examples, (examples) => () => examples.list),
  );
}

export class GetExample extends Query.Service<GetExample>()(
  "motionir/GetExample",
  {
    args: { name: Schema.String },
    success: Loaded,
    error: Schema.Union([ExampleNotFound, ExampleLoadError]),
    staleTime: "5 seconds",
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Examples,
      (examples) =>
        ({ name }) =>
          examples.get(name),
    ),
  );
}
