# ModelPicker UI Plan

## Purpose
Show the selected model/provider for future patch proposals. It should make model choice visible without implying that model calls are functional yet.

## Phase 1: Static UI
- Render a compact provider/model selector with a mock selected model.
- Include provider status text or icon, such as configured, missing key, or unavailable.
- Keep the control small enough for the status bar or prompt panel.

## Phase 2: State-Ready UI
- Accept props for providers, selected provider, selected model, availability, missing-key state, and testing state.
- Support disabled state until provider settings are configured.
- Show unavailable models without allowing selection.

## Phase 3: Functional Integration Later
- Populate providers and models from the backend registry.
- Test provider availability through backend API.
- Persist the selected model in backend or settings storage.

## Acceptance Criteria
- The selected model is visible and concise.
- Missing-key and unavailable states are clear.
- The picker does not expose or request raw secrets.
- No model registry integration is required in the static phase.
