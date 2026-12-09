import {
  add,
  easing,
  format,
  keyframes,
  scene,
  time,
  type ColorInput,
  type Scope,
  type Value,
} from "motionir";
import {
  apart,
  bottom,
  centerX,
  gap,
  inside,
  is,
  left,
  now,
  right,
  says,
  shown,
  speedLimit,
  top,
} from "motionir/expr";
import { inter, notoSansJP } from "motionir/fonts";
import { check, defaultChecks } from "motionir/prove";

export const webhookRetries = scene(
  { size: [960, 540], duration: 13, fonts: [...inter, ...notoSansJP] },
  (s) => {
    const theme = s.choice("theme", ["dark", "light"], { initial: "dark" });
    const locale = s.choice("locale", ["en", "ja"], { initial: "en" });
    const scenario = s.choice("scenario", ["recovers", "keeps-failing"], {
      initial: "recovers",
    });
    const backoffMode = s.choice("backoff", ["exponential", "fixed"], {
      initial: "exponential",
    });

    const say = (en: string, ja: string) => locale.match({ en, ja });

    const intro = s.span("intro", { duration: 0.7 });
    const code = s.stagger("code", {
      after: intro,
      count: 4,
      step: 0.3,
      duration: 0.4,
    });
    const send1 = s.span("send1", { start: 2, duration: 1 });
    const fail1 = s.span("fail1", { start: 3, duration: 0.8 });
    const back1 = s.span("back1", { start: 3.8, duration: 1 });
    const send2 = s.span("send2", { start: 4.8, duration: 1 });
    const fail2 = s.span("fail2", { start: 5.8, duration: 0.8 });
    const back2 = s.span("back2", { start: 6.6, duration: 2 });
    const send3 = s.span("send3", { start: 8.6, duration: 1 });
    const done = s.span("done", { start: 9.6, duration: 1.2 });
    const cursor = s.loop("cursor", { period: 1.6 });

    const ink = theme.match({ dark: "#f1f5f9", light: "#0f172a" });
    const muted = theme.match({ dark: "#94a3b8", light: "#5b6b82" });
    const hairline = theme.match({ dark: "#273449", light: "#cbd5e1" });
    const accent = theme.match({ dark: "#38bdf8", light: "#0369a1" });
    const down = theme.match({ dark: "#f08a76", light: "#b23a26" });
    const up = theme.match({ dark: "#6fce9f", light: "#177245" });
    const downTint = theme.match({ dark: "#3b2226", light: "#f7e3dc" });
    const upTint = theme.match({ dark: "#1c3328", light: "#dcf0e4" });
    const chipFill = theme.match({ dark: "#16213a", light: "#ffffff" });

    const window570 = (from: number, to: number) =>
      keyframes(
        time,
        [0, false],
        [from, false],
        [from + 0.01, true],
        [to, true],
        [to + 0.01, false],
        [13, false],
      );

    const backdrop = s.rect("backdrop", {
      size: [960, 540],
      offset: [480, 270],
      fill: theme.match({ dark: "#0b1220", light: "#f6f8fb" }),
    });

    const kicker = s.text("kicker", {
      content: say("WEBHOOKS, VISUALLY", "WEBHOOKS 入門"),
      offset: [64, 42],
      anchor: "start",
      fontSize: 12,
      weight: 700,
      fill: accent,
    });

    const title = s.text("title", {
      content: say("How webhook retries work", "Webhookのリトライの仕組み"),
      offset: keyframes(intro, [0, [64, 84], easing.out], [0.7, [64, 80]]),
      anchor: "start",
      fontSize: 30,
      weight: 600,
      fill: ink,
    });

    const subtitle = s.text("subtitle", {
      content: say(
        "Your endpoint was down for two minutes. The event still arrived.",
        "エンドポイントが2分間ダウンしても、イベントは届きます。",
      ),
      offset: keyframes(intro, [0, [64, 124], easing.out], [0.7, [64, 120]]),
      anchor: "start",
      fontSize: 14,
      fill: muted,
    });

    const tag = s.text("tag", {
      content: say("Docs animation · 13s", "ドキュメントアニメ · 13秒"),
      offset: [896, 46],
      anchor: "end",
      fontSize: 12,
      fill: muted,
    });

    const footer = s.text("footer", {
      content: backoffMode.match({
        exponential: say(
          "Exponential backoff — 1s, then 2s, then 4s (with jitter in production)",
          "指数バックオフ — 1秒、2秒、4秒 (本番ではジッター付き)",
        ),
        fixed: say(
          "Fixed backoff — 1s between every attempt (with jitter in production)",
          "固定バックオフ — 試行間隔は常に1秒 (本番ではジッター付き)",
        ),
      }),
      offset: [64, 524],
      anchor: "start",
      fontSize: 12,
      fill: muted,
    });

    const lineOffset = (
      base: readonly [number, number],
      clock: (typeof code)[number],
    ) => add(base, keyframes(clock, [0, [0, 4], easing.out], [0.4, [0, 0]]));

    const appPanel = s.group("app", {}, (g) => {
      const heading = g.text("heading", {
        content: say("Your app", "あなたのアプリ"),
        offset: [64, 148],
        anchor: "start",
        fontSize: 15,
        weight: 600,
        fill: ink,
      });
      const clock = g.text("clock", {
        content: format(time, (v) => `T+${v.toFixed(1)}s`, {
          step: 0.5,
          to: 13,
        }),
        offset: [360, 148],
        anchor: "end",
        fontSize: 12,
        fill: muted,
      });
      const codeBlock = g.group("code", { offset: [212, 240] }, (c) => {
        const bg = c.rect("bg", {
          size: [296, 128],
          visible: code[0]!.started,
          radius: 12,
          fill: "#0f172a",
          stroke: { width: 1, color: "#334155" },
        });
        const lines = [
          'type: "order.shipped",',
          'order_id: "ord_4821",',
          "total: 59.00,",
          "}",
        ];
        const made = lines.map((content, i) =>
          c.text(`line${i}`, {
            content,
            offset: lineOffset([-124, -39 + i * 26], code[i]!),
            anchor: "start",
            fontSize: 13,
            fill: "#dfe3e8",
            visible: code[i]!.started,
          }),
        );
        const caret = c.rect("caret", {
          size: [7, 15],
          offset: [-106, 39],
          fill: "#38bdf8",
          visible: keyframes(
            time,
            [0, false, easing.step],
            [1.6, true, easing.step],
            [9.6, false],
          ),
          opacity: keyframes(
            cursor,
            [0, 1, easing.linear],
            [0.8, 1, easing.linear],
            [0.9, 0, easing.linear],
            [1.6, 0],
          ),
        });
        return {
          bg,
          line0: made[0]!,
          line1: made[1]!,
          line2: made[2]!,
          line3: made[3]!,
          caret,
        };
      });
      const footnote = g.text("footnote", {
        content: say(
          "one event, delivered at least once",
          "1つのイベントを少なくとも1回届ける",
        ),
        offset: [64, 322],
        anchor: "start",
        fontSize: 12,
        fill: muted,
      });
      return { heading, clock, code: codeBlock, footnote };
    });

    const endpointPanel = s.group("endpoint", {}, (g) => {
      const heading = g.text("heading", {
        content: say("Customer endpoint", "顧客のエンドポイント"),
        offset: [600, 148],
        anchor: "start",
        fontSize: 15,
        weight: 600,
        fill: ink,
      });
      const sub = g.text("sub", {
        content: "api.example.com/webhooks",
        offset: [600, 170],
        anchor: "start",
        fontSize: 12,
        fill: muted,
      });
      const dot = g.ellipse("dot", {
        size: [9, 9],
        offset: [891.5, 152],
        fill: scenario.match({
          recovers: keyframes(
            time,
            [0, "#e07856"],
            [9.59, "#e07856"],
            [9.6, "#4caf82"],
            [13, "#4caf82"],
          ),
          "keeps-failing": "#e07856",
        }),
      });
      const waiting = g.text("waiting", {
        content: say("waiting for events…", "イベント待機中…"),
        offset: [748, 236],
        fontSize: 14,
        fill: muted,
        visible: keyframes(
          time,
          [0, true],
          [2.99, true],
          [3, false],
          [13, false],
        ),
      });
      const numeral = (
        id: string,
        content: string,
        fill: Value<ColorInput>,
        visible: Value<boolean>,
        clock: typeof fail1,
      ) =>
        g.text(id, {
          content,
          offset: [748, 236],
          fontSize: 56,
          weight: 600,
          fill,
          visible,
          scale: keyframes(clock, [0, [0.94, 0.94], easing.out], [0.8, [1, 1]]),
        });
      const num500a = numeral(
        "num500a",
        "500",
        down,
        window570(3, 5.79),
        fail1,
      );
      const num500b = numeral(
        "num500b",
        "500",
        down,
        window570(5.8, 9.59),
        fail2,
      );
      const num200 = numeral(
        "num200",
        "200",
        up,
        scenario.match(
          {
            recovers: keyframes(
              time,
              [0, false],
              [9.6, false],
              [9.61, true],
              [13, true],
            ),
          },
          { default: false },
        ),
        done,
      );
      const num500c = numeral(
        "num500c",
        "500",
        down,
        scenario.match(
          {
            "keeps-failing": keyframes(
              time,
              [0, false],
              [9.6, false],
              [9.61, true],
              [13, true],
            ),
          },
          { default: false },
        ),
        done,
      );
      const caption = (
        id: string,
        content: Value<string>,
        visible: Value<boolean>,
      ) =>
        g.text(id, {
          content,
          offset: [748, 288],
          fontSize: 13,
          fill: muted,
          visible,
        });
      const capDown = caption(
        "capDown",
        say("server down · will retry", "サーバー停止中 · 再試行します"),
        window570(3, 9.59),
      );
      const capUp = caption(
        "capUp",
        say("up · delivered", "復旧 · 配信完了"),
        scenario.match(
          {
            recovers: keyframes(
              time,
              [0, false],
              [9.6, false],
              [9.61, true],
              [13, true],
            ),
          },
          { default: false },
        ),
      );
      const capDownFinal = caption(
        "capDownFinal",
        say(
          "still down · queued for review",
          "まだ停止中 · レビュー用にキュー済み",
        ),
        scenario.match(
          {
            "keeps-failing": keyframes(
              time,
              [0, false],
              [9.6, false],
              [9.61, true],
              [13, true],
            ),
          },
          { default: false },
        ),
      );
      const processed = g.group(
        "processed",
        {
          offset: [748, 322],
          visible: scenario.match(
            { recovers: done.started },
            { default: false },
          ),
          scale: keyframes(done, [0, [0.85, 0.85], easing.back], [1.2, [1, 1]]),
        },
        (p) => ({
          ring: p.ellipse("ring", {
            size: [30, 30],
            offset: [0, 0],
            fill: upTint,
          }),
          checkmark: p.path("checkmark", {
            points: [
              [-8, 0],
              [-2, 7],
              [9, -7],
            ],
            offset: [0, 0],
            fill: "#00000000",
            stroke: {
              width: 3,
              color: up,
              cap: "round",
              join: "round",
              trim: keyframes(done, [0, [0, 0]], [1.2, [0, 1]]),
            },
          }),
          label: p.text("label", {
            content: say(
              "Processed exactly once",
              "ちょうど1回だけ処理されました",
            ),
            offset: [0, 32],
            fontSize: 15,
            weight: 600,
            fill: ink,
          }),
        }),
      );
      const gaveUp = g.group(
        "gaveUp",
        {
          offset: [748, 322],
          visible: scenario.match(
            { "keeps-failing": done.started },
            { default: false },
          ),
          scale: keyframes(done, [0, [0.85, 0.85], easing.back], [1.2, [1, 1]]),
        },
        (p) => ({
          ring: p.ellipse("ring", {
            size: [30, 30],
            offset: [0, 0],
            fill: downTint,
          }),
          bang: p.text("bang", {
            content: "!",
            offset: [0, 0],
            fontSize: 15,
            weight: 700,
            fill: down,
          }),
          label: p.text("label", {
            content: say(
              "Queued for manual review",
              "手動レビュー用にキュー済み",
            ),
            offset: [0, 32],
            fontSize: 15,
            weight: 600,
            fill: ink,
          }),
        }),
      );
      return {
        heading,
        sub,
        dot,
        waiting,
        num500a,
        num500b,
        num200,
        num500c,
        capDown,
        capUp,
        capDownFinal,
        processed,
        gaveUp,
      };
    });

    const lane = s.path("lane", {
      points: [
        [360, 196],
        [600, 196],
      ],
      fill: "#00000000",
      stroke: { width: 1.5, color: hairline, dash: [2, 6], cap: "round" },
    });

    const laneLabel = s.text("laneLabel", {
      content: "POST /webhooks",
      offset: [480, 166],
      fontSize: 12,
      fill: muted,
    });

    const packet = (
      id: string,
      label: Value<string>,
      fill: Value<ColorInput>,
      labelFill: Value<ColorInput>,
      at: number,
      from: readonly [number, number],
      to: readonly [number, number],
      visible: Value<boolean>,
    ) =>
      s.badge(id, {
        label,
        padding: [10, 5],
        offset: keyframes(time, [at, from], [at + 1, to]),
        visible,
        fill,
        labelFill,
        stroke: { width: 1, color: hairline },
        fontSize: 12,
        weight: 600,
      });

    const post1 = packet(
      "post1",
      "POST",
      chipFill,
      ink,
      2,
      [388, 196],
      [588, 196],
      send1.active,
    );
    const resp1 = packet(
      "resp1",
      "500",
      downTint,
      down,
      3,
      [588, 196],
      [388, 196],
      fail1.active,
    );
    const post2 = packet(
      "post2",
      "POST",
      chipFill,
      ink,
      4.8,
      [388, 196],
      [588, 196],
      send2.active,
    );
    const resp2 = packet(
      "resp2",
      "500",
      downTint,
      down,
      5.8,
      [588, 196],
      [388, 196],
      fail2.active,
    );
    const post3 = packet(
      "post3",
      "POST",
      chipFill,
      ink,
      8.6,
      [388, 196],
      [588, 196],
      backoffMode.match({ exponential: send3.active }, { default: false }),
    );
    const post3Fixed = s.badge("post3Fixed", {
      label: "POST",
      padding: [10, 5],
      offset: keyframes(
        time,
        [7.6, [388, 196]],
        [8.6, [488, 196]],
        [9.6, [588, 196]],
      ),
      visible: backoffMode.match(
        {
          fixed: keyframes(
            time,
            [0, false, easing.step],
            [7.6, true, easing.step],
            [9.6, false],
          ),
        },
        { default: false },
      ),
      fill: chipFill,
      labelFill: ink,
      stroke: { width: 1, color: hairline },
      fontSize: 12,
      weight: 600,
    });
    const resp3 = packet(
      "resp3",
      scenario.match({ recovers: "200", "keeps-failing": "500" }),
      scenario.match({ recovers: upTint, "keeps-failing": downTint }),
      scenario.match({ recovers: up, "keeps-failing": down }),
      9.6,
      [588, 196],
      [388, 196],
      done.active,
    );

    const backoff = (
      id: string,
      label: Value<string>,
      y: number,
      clock: typeof back1,
      fillSize: Value<readonly [number, number]>,
      fillOffset: Value<readonly [number, number]>,
    ) =>
      s.group(id, { offset: [480, y], visible: clock.started }, (g) => {
        const labelText = g.text("label", {
          content: label,
          offset: [0, -16],
          fontSize: 12,
          fill: muted,
        });
        const track = g.rect("track", {
          size: [160, 3],
          radius: 2,
          fill: hairline,
        });
        const fill = g.rect("fill", {
          size: fillSize,
          offset: fillOffset,
          radius: 2,
          fill: accent,
        });
        return { label: labelText, track, fill };
      });

    const backoff1 = backoff(
      "backoff1",
      backoffMode.match({
        exponential: say("backoff 1s", "バックオフ 1秒"),
        fixed: say("backoff 1s · first", "バックオフ 1秒 · 1回目"),
      }),
      246,
      back1,
      keyframes(back1, [0, [0, 3]], [1, [160, 3]]),
      keyframes(back1, [0, [-80, 0]], [1, [0, 0]]),
    );
    const backoff2 = backoff(
      "backoff2",
      backoffMode.match({
        exponential: say("backoff 2s", "バックオフ 2秒"),
        fixed: say("backoff 1s · second", "バックオフ 1秒 · 2回目"),
      }),
      284,
      back2,
      backoffMode.match({
        exponential: keyframes(back2, [0, [0, 3]], [2, [160, 3]]),
        fixed: keyframes(back2, [0, [0, 3]], [1, [160, 3]]),
      }),
      backoffMode.match({
        exponential: keyframes(back2, [0, [-80, 0]], [2, [0, 0]]),
        fixed: keyframes(back2, [0, [-80, 0]], [1, [0, 0]]),
      }),
    );

    const countdownText = (clock: typeof back1, total: number) =>
      locale.match({
        en: format(clock, (v) => `retry in ${(total - v).toFixed(1)}s`, {
          step: 0.2,
        }),
        ja: format(clock, (v) => `次の試行まで ${(total - v).toFixed(1)}秒`, {
          step: 0.2,
        }),
      });

    const attemptsHeading = s.text("attemptsHeading", {
      content: say("DELIVERY ATTEMPTS", "配信試行"),
      offset: [64, 384],
      anchor: "start",
      fontSize: 12,
      weight: 700,
      fill: muted,
    });

    const countdown1 = s.text("countdown1", {
      content: countdownText(back1, 1),
      offset: [896, 384],
      anchor: "end",
      fontSize: 12,
      weight: 600,
      fill: ink,
      visible: back1.active,
    });

    const countdown2 = s.text("countdown2", {
      content: backoffMode.match({
        exponential: countdownText(back2, 2),
        fixed: locale.match({
          en: format(
            back2,
            (v) => (v < 1 ? `retry in ${(1 - v).toFixed(1)}s` : "sending…"),
            { step: 0.2 },
          ),
          ja: format(
            back2,
            (v) => (v < 1 ? `次の試行まで ${(1 - v).toFixed(1)}秒` : "送信中…"),
            { step: 0.2 },
          ),
        }),
      }),
      offset: [896, 384],
      anchor: "end",
      fontSize: 12,
      weight: 600,
      fill: ink,
      visible: back2.active,
    });

    const rules = s.group("rules", { visible: fail1.started }, (g) => ({
      top: g.rect("top", {
        size: [832, 1],
        offset: [480, 400],
        fill: hairline,
      }),
      middle1: g.rect("middle1", {
        size: [832, 1],
        offset: [480, 436],
        fill: hairline,
      }),
      middle2: g.rect("middle2", {
        size: [832, 1],
        offset: [480, 470],
        fill: hairline,
      }),
      bottom: g.rect("bottom", {
        size: [832, 1],
        offset: [480, 506],
        fill: hairline,
      }),
    }));

    const row = (
      g: Scope,
      id: string,
      clock: typeof fail1,
      title: Value<string>,
      at: string,
      status: Value<string>,
      statusFill: Value<ColorInput>,
    ) =>
      g.group(
        id,
        {
          offset: keyframes(clock, [0, [0, 3], easing.out], [0.8, [0, 0]]),
          visible: clock.started,
        },
        (r) => ({
          title: r.text("title", {
            content: title,
            offset: [-416, 0],
            anchor: "start",
            fontSize: 13,
            weight: 500,
            fill: ink,
          }),
          at: r.text("at", {
            content: at,
            offset: [80, 0],
            anchor: "end",
            fontSize: 13,
            fill: muted,
          }),
          status: r.text("status", {
            content: status,
            offset: [416, 0],
            anchor: "end",
            fontSize: 13,
            weight: 600,
            fill: statusFill,
          }),
        }),
      );

    const rows = s.stack(
      "rows",
      { direction: "col", gap: 18, offset: [480, 452] },
      (grid) => ({
        attempt1: row(
          grid,
          "attempt1",
          fail1,
          say("Attempt 1 — POST /webhooks", "試行1 — POST /webhooks"),
          "+3.0s",
          "500",
          down,
        ),
        attempt2: row(
          grid,
          "attempt2",
          fail2,
          say("Attempt 2 — POST /webhooks", "試行2 — POST /webhooks"),
          "+5.8s",
          "500",
          down,
        ),
        attempt3: row(
          grid,
          "attempt3",
          done,
          say("Attempt 3 — POST /webhooks", "試行3 — POST /webhooks"),
          "+9.6s",
          scenario.match({ recovers: "200 OK", "keeps-failing": "500" }),
          scenario.match({ recovers: up, "keeps-failing": down }),
        ),
      }),
    );

    return {
      theme,
      locale,
      scenario,
      backoffMode,
      backdrop,
      kicker,
      title,
      subtitle,
      tag,
      footer,
      appPanel,
      endpointPanel,
      lane,
      laneLabel,
      post1,
      resp1,
      post2,
      resp2,
      post3,
      post3Fixed,
      resp3,
      backoff1,
      backoff2,
      attemptsHeading,
      countdown1,
      countdown2,
      rules,
      rows,
    };
  },
  (refs, s) => [
    ...defaultChecks(s),
    check(
      "Attempt rows stay apart",
      apart(refs.rows.attempt1, refs.rows.attempt2, refs.rows.attempt3),
    ),
    check(
      "Backoff fills stay inside their tracks",
      inside(refs.backoff1.fill, refs.backoff1.track).and(
        inside(refs.backoff2.fill, refs.backoff2.track),
      ),
    ),
    check("Packets keep a gentle pace", speedLimit(refs.post1, { max: 300 })),
    check(
      "Processed and manual-queue states never coincide",
      apart(refs.endpointPanel.processed, refs.endpointPanel.gaveUp),
    ),
    check(
      "Processed only appears after the final attempt",
      shown(refs.endpointPanel.processed).implies(now.ge(9.6)),
    ),
    check(
      "Manual queue only in the keeps-failing scenario",
      shown(refs.endpointPanel.gaveUp).implies(
        is(refs.scenario, "keeps-failing"),
      ),
    ),
    check(
      "App heading clears the code panel",
      gap(refs.appPanel.heading, refs.appPanel.code.bg).ge(6),
    ),
    check(
      "Clock clears the code panel",
      apart(refs.appPanel.clock, refs.appPanel.code.bg),
    ),
    check(
      "Footnote clears the code panel",
      apart(refs.appPanel.footnote, refs.appPanel.code.bg),
    ),
    check(
      "Backoff labels clear their tracks",
      apart(refs.backoff1.label, refs.backoff1.track).and(
        apart(refs.backoff2.label, refs.backoff2.track),
      ),
    ),
    check(
      "Lane label clears the packets",
      shown(refs.post1).implies(gap(refs.laneLabel, refs.post1).ge(8)),
    ),
    check(
      "Attempt 3 status matches the scenario",
      is(refs.scenario, "keeps-failing")
        .implies(says(refs.rows.attempt3.status, "500"))
        .and(
          is(refs.scenario, "recovers").implies(
            says(refs.rows.attempt3.status, "200 OK"),
          ),
        ),
    ),
    check(
      "Backoff bars only appear once their wait starts",
      shown(refs.backoff1).implies(now.ge(3.8)),
    ),
    check(
      "Second backoff only appears once its wait starts",
      shown(refs.backoff2).implies(now.ge(6.6)),
    ),
    check(
      "Footer clears the bottom rule",
      shown(refs.rules.bottom).implies(
        gap(refs.footer, refs.rules.bottom).ge(6),
      ),
    ),
    check(
      "Attempts heading clears the top rule",
      gap(refs.attemptsHeading, refs.rules.top).ge(6),
    ),
    check(
      "Header lines clear each other",
      gap(refs.kicker, refs.title)
        .ge(4)
        .and(gap(refs.title, refs.subtitle).ge(4)),
    ),
    check(
      "Endpoint dot ends flush with the right margin",
      right(refs.endpointPanel.dot)
        .ge(right(refs.tag), 1)
        .and(right(refs.endpointPanel.dot).le(right(refs.tag), 1)),
    ),
    check(
      "First attempt row sits between its rules",
      shown(refs.rows.attempt1.title).implies(
        top(refs.rows.attempt1)
          .sub(bottom(refs.rules.top))
          .ge(4)
          .and(top(refs.rules.middle1).sub(bottom(refs.rows.attempt1)).ge(4)),
      ),
    ),
    check(
      "Captions sit centered under their numerals",
      shown(refs.endpointPanel.capDown).implies(
        centerX(refs.endpointPanel.capDown)
          .ge(centerX(refs.endpointPanel.num500a), 1)
          .and(
            centerX(refs.endpointPanel.capDown).le(
              centerX(refs.endpointPanel.num500a),
              1,
            ),
          ),
      ),
    ),
    check(
      "Clock ends flush with the code panel",
      shown(refs.appPanel.code.bg).implies(
        right(refs.appPanel.clock)
          .ge(right(refs.appPanel.code.bg), 1)
          .and(right(refs.appPanel.clock).le(right(refs.appPanel.code.bg), 1)),
      ),
    ),
    check(
      "Caret stays inside the code panel",
      inside(refs.appPanel.code.caret, refs.appPanel.code.bg),
    ),
    check(
      "Caret stops after the final attempt",
      shown(refs.appPanel.code.caret).implies(now.lt(9.6)),
    ),
    check(
      "Lane is flush with both panels",
      shown(refs.appPanel.code.bg).implies(
        left(refs.lane)
          .ge(right(refs.appPanel.code.bg), 1)
          .and(left(refs.lane).le(right(refs.appPanel.code.bg), 1))
          .and(
            right(refs.lane)
              .ge(left(refs.endpointPanel.heading), 1)
              .and(right(refs.lane).le(left(refs.endpointPanel.heading), 1)),
          ),
      ),
    ),
    check(
      "Backoff labels are centered on their tracks",
      shown(refs.backoff1.label).implies(
        centerX(refs.backoff1.label)
          .ge(centerX(refs.backoff1.track), 1)
          .and(
            centerX(refs.backoff1.label).le(centerX(refs.backoff1.track), 1),
          ),
      ),
    ),
    check(
      "Fixed-mode second label says second",
      is(refs.backoffMode, "fixed")
        .and(is(refs.locale, "en"))
        .implies(says(refs.backoff2.label, "backoff 1s · second")),
    ),
  ],
);
