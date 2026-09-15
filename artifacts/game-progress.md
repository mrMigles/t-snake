# Snake Battle / Neon Circuit

## Intent
Rewrite Phaser rendering in Three.js; retain authoritative multiplayer and signed Telegram Games integration. Desktop and mobile playable. Premium stylized industrial arena with teal armor, coral rivals, amber energy cells; fixed cardinal camera.

## Design brief
Pilot an armored snake through a competitive circuit. Collect energy to lengthen your body, cut off rivals, and survive. Every few seconds choose a safe route or contest food; growing bodies consume space. Sudden death raises speed and stops food replacement. Best of three online; fast one-round practice with immediate retry. Skill means reading next-head collisions, preserving escape space, and making deliberate two-turn cuts.

## Core loop contract
Steer with arrows/WASD, swipes, or directional buttons to gather energy and outlast opponents while walls, bodies, and accelerating rounds create risk. Energy grows the snake and score; collisions cause elimination, with a clear reason and retry. Online server owns all outcomes. Practice uses the same engine locally and can pause.

## Arena plan
28 by 38 grid, full-board overhead elevated camera. Perimeter pylons and panel strips establish the boundary. Initial spawns have safe straightaways; food gives first routing decision. Rival bodies are moving obstacles. Sudden death at 45 seconds, bounded round duration. End-of-round recovery, then fresh spawn. No real rigid-body simulation: simultaneous deterministic grid collision is the appropriate physics model.

## Work ownership
- Lead: UI, practice, inputs, audio, integration and consolidated verification.
- Renderer worker: Three.js scene, models, materials, VFX and diagnostics.
- Bots worker: deterministic bot steering, rooms/protocol integration, Telegram score filtering and server tests.

## Assets
Windows credential lookup (process/user/machine): TRIPO_API_KEY=MISSING, GEMINI_API_KEY=MISSING, ELEVENLABS_API_KEY=MISSING. Authored procedural models/materials and synthesized event audio are the local fallback. No paid asset jobs submitted.

## Verification planned
Build, strict types, lint, engine/auth/WebSocket tests; actual keyboard/touch progression, collision/retry, pause/audio/settings, two-browser multiplayer, production preview, desktop/phone/landscape screenshots, canvas pixel inspection, renderer budgets, motion sequence, independent defect review and calibrated scorecard.

## Status
Implementation active. Existing user .vscode files remain untouched. No release/publish requested.
