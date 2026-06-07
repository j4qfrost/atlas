# Recording MCP-enabled apps for demos

A practical guide to producing the demo clips that feed the [M3 showcase](milestones/M3-demo-video-showcase.md).
The hard part of demoing an **MCP-enabled** app is that the interesting action — the agent calling
tools — happens *off-screen*. This doc covers how to capture it honestly and repeatably, including
fully **agent-generated** (automated) capture.

## The core problem

An MCP demo has two layers that must be visible together:
1. **The app** doing something (UI changing, terminal output, a file appearing).
2. **The MCP traffic** that drove it — `tools/list`, `tools/call atlas.search_projects(...)`,
   the tool result.

A raw screen recording shows only layer 1. A good demo surfaces layer 2 as well, so the viewer
sees *cause and effect*.

## Capture tracks (by app type)

| App type | Recorder | Why |
|---|---|---|
| **CLI / TUI agent** (Claude Code, an MCP stdio client) | **asciinema** → **agg** (→ gif/mp4) | Tiny, crisp text, re-recordable, embeddable as a player. Captures the agent's tool-call log inline. |
| **Web app** (atlas, mallow web) | **Playwright** `recordVideo` (headless, scriptable) or **CDP screencast** | Deterministic, agent-drivable, no human in the loop → reproducible "agent-generated" demos. |
| **Web app, narrated** | **OBS Studio** (manual) | Highest quality for a hand-narrated walkthrough; pair with a mic + TTS. |
| **Desktop / mixed** (Claude Desktop showing tool calls) | **OBS** window capture | Claude Desktop *already* renders MCP tool calls — recording it surfaces layer 2 for free. |

## Surfacing the MCP tool calls (layer 2)

Pick one (or combine):
- **Use a client that shows tool calls.** Claude Desktop and Claude Code both display
  `tool_use`/`tool_result`. Recording that client *is* the demo for layer 2.
- **Tail the MCP server log → overlay.** Instrument the atlas M2 server (or any MCP server) to log
  each invocation; render a live "tool call" caption pane beside the app (split-screen). For atlas
  specifically, expose an **SSE demo stream** of tool invocations that a small overlay page
  subscribes to — record the app + overlay together.
- **Caption the calls in post.** Script the demo so you know each tool call's timing, then burn in
  captions (`→ atlas.search_projects("rust")`) with ffmpeg/Remotion synced to the action.
- **Split-screen compose.** Left: the app video. Right: the asciinema/term of the agent. Compose
  with ffmpeg `hstack` or Remotion.

## Fully agent-generated pipeline (the repeatable path)

Goal: one command produces a registered clip, no human in the loop.

1. **Script the scenario** as a Playwright test that *also* issues the MCP calls (or drives an
   agent that does). Use a fresh `browserContext({ recordVideo: { dir, size: {1280,720} } })`.
2. **Run with the MCP server instrumented** so each `tools/call` emits a timestamped event
   (stdout/SSE/logfile).
3. **Record**: Playwright writes `video.webm`; the MCP event log is captured in parallel.
4. **Narrate (optional)**: generate VO with a TTS model from a script; or render captions.
5. **Compose** with **ffmpeg** (overlay captions, mux audio, trim, `→ mp4 h264`) or **Remotion**
   (programmatic React video — good for synced tool-call lower-thirds + intro/outro cards).
6. **Poster**: grab a representative frame (`ffmpeg -ss … -vframes 1 poster.png`).
7. **Register**: `scripts/add-clip.mjs` uploads `clip.mp4`/`poster.png`/`captions.vtt` to
   R2/Stream and appends to `data/showcase.json` with `provenance: "agent-playwright"`.

For CLI demos the analogue is: drive Claude Code (or an MCP stdio client) against a seeded repo,
`asciinema rec`, `agg` → mp4, same registration step (`provenance: "asciinema"`).

## Repeatability & honesty

- **Determinism:** seed fixed data, pin a fixed viewport, freeze clocks, stub network latency so
  the same script yields the same clip. The migration tracker / a scratch project make safe demo
  fixtures.
- **No secrets on screen:** run against mock/seeded data; scrub tokens, real domains, costs (the
  share-card rules apply — never show `$` cost or confidential project names).
- **Label provenance** truthfully in the manifest (`agent-playwright` / `asciinema` / `obs-manual`
  / `composed`). "Agent-generated" must mean it.

## Tooling (verify each is active before adopting)

| Tool | Role |
|---|---|
| **Playwright** | Headless browser drive + `recordVideo`; the backbone of agent-generated web demos. |
| **asciinema** + **agg** | Terminal capture → gif/mp4 for CLI/MCP-stdio demos. |
| **ffmpeg** | Trim, caption burn-in, hstack split-screen, poster frames, h264 mux. |
| **Remotion** | Programmatic (React) video — synced tool-call overlays, intro/outro, captions. |
| **OBS Studio** | Manual high-quality narrated capture (incl. Claude Desktop tool-call UI). |
| **Cloudflare Stream / R2** | Hosting + adaptive playback + thumbnails (ties to the CF migration). |

## Where it lands

Each produced clip is registered into the [M3 showcase](milestones/M3-demo-video-showcase.md)
manifest and surfaced at `/showcase/<id>` + on the project page — public-shareable, OG-unfurling.
