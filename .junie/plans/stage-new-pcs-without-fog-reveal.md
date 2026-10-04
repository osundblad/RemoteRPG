---
sessionId: session-261004-175717-vboo
---

# Requirements

### Goal
Prevent newly added PC tokens from accidentally revealing or permanently exploring their initial placement area.

### Behavior
- Every newly created PC—GM-added, player-added, or copied from another map—starts with dormant vision (`0` squares).
- Existing PC tokens retain their stored vision radius.
- A GM can position the new PC safely, then activate its normal `6`-square vision from the selected-token panel.
- Activating vision follows existing map rules:
  - With `Auto Update FoW` enabled, fog updates immediately.
  - With automatic updates disabled, exploration waits for the GM's existing `Update FoW` action.
- The existing numeric vision control remains available for custom radii, including `0` to deactivate vision again.

### Scope
- No separate staging-area geometry or temporary map-wide exploration switch.
- No clearing of already explored areas; prevention applies before the new PC reveals anything.
- Walled starting areas remain an optional map-design technique, but are no longer required for safe token placement.

# Technical Design

### Current Implementation
- `Token.java` and `V5__fog_of_war.sql` default `visionRadius` to `6`.
- `BoardService.addToken(...)` persists a PC and invokes `FogService.autoRecalculate(...)`.
- `FogService.recalculate(...)` uses every PC with positive vision and permanently merges visible cells into explored cells.
- `board-page.ts` copies tokens by recreating them through the same add-token path, so one creation default covers direct and copied PCs.
- `SelectedTokenPanel` already emits `visionChange`, and `BoardService.setVision(...)` already triggers the correct automatic/manual fog behavior.

### Proposed Changes
- Change the new-token vision default from `6` to `0` in `src/main/java/se/eris/rrpg/remoterpg/domain/Token.java`.
- Add `V20__new_tokens_start_without_vision.sql` to set the database column default to `0` without updating existing rows.
- In `frontend/src/app/board/panels/selected-token-panel.ts`, explain that `0` means vision is inactive and show a GM-only `Activate vision (6 squares)` action for dormant PCs.
- Reuse the existing `visionChange` output and `BoardStore.setVision` flow; no new endpoint, DTO, fog state, or WebSocket event is needed.

### Data Flow
```mermaid
graph LR
  A[Add or copy PC] --> B[visionRadius = 0]
  B --> C[GM positions PC]
  C --> D[Activate vision = 6]
  D --> E[Existing setVision API]
  E --> F[Auto update or manual Update FoW]
```

### Risks
- Fog tests currently assume newly created PCs see `6` squares; their setup must explicitly activate vision where sight is part of the scenario.
- A dormant PC remains visible as a PC token under existing player-visibility rules, but it contributes no visible/explored area until activated.

# Testing

### Backend Coverage
- Extend `FogOfWarTests.java` to prove adding a PC on an auto-update map does not reveal or explore its placement area.
- Verify setting that PC's vision to `6` intentionally reveals the area in auto mode.
- Verify activation in manual mode still waits for `recalculateFog(...)`.
- Update existing fog test setup to explicitly assign the `6`-square vision it depends on.
- Confirm newly created PCs report radius `0`, while existing persisted values are not migrated.

### Frontend Coverage
- Extend `selected-token-panel.spec.ts` to verify the dormant-state hint and activation action appear only for GM-selected PCs with zero vision.
- Verify activation emits the existing `{ tokenId, visionRadius: 6 }` contract and that the numeric field still supports custom radii and deactivation.
- Run focused backend fog tests and focused Angular panel tests, followed by project compilation/build.

# Delivery Steps

### ✓ Step 1: Make newly created PCs non-revealing by default
New PC tokens persist with zero vision while existing token vision remains unchanged.

- Change the creation default in `Token.java` from `6` to `0`.
- Add a forward database migration changing the `token.vision_radius` default to `0` without rewriting existing rows.
- Keep `BoardService.addToken(...)` and copied-token creation on the shared path so GM, player, and copied PCs behave consistently.
- Add backend assertions for the new default.

### ✓ Step 2: Add explicit GM vision activation
A GM can intentionally activate the standard six-square vision after safely positioning a dormant PC.

- Update `SelectedTokenPanel` to clarify that zero vision is inactive.
- Show an `Activate vision (6 squares)` action for GM-selected dormant PCs.
- Emit through the existing `visionChange` contract so `BoardStore` and `BoardService.setVision(...)` retain current automatic/manual fog semantics.
- Extend `selected-token-panel.spec.ts` for visibility, permissions, and emitted radius.

### ✓ Step 3: Protect fog behavior with regression coverage
Automated tests prove safe placement does not explore terrain and activation reveals only according to map settings.

- Add `FogOfWarTests` scenarios for adding dormant PCs with auto-update enabled.
- Cover activation under both automatic and manual recalculation.
- Explicitly activate vision in existing tests whose setup depends on the former six-square default.
- Run focused frontend/backend tests and compile/build the affected application layers.