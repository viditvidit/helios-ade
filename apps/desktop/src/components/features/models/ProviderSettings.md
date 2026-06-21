# ProviderSettings UI Plan

## Purpose
Render the model provider configuration surface while protecting secrets. For static UI, it should show intended settings without accepting real credentials.

## Phase 1: Static UI
- Show provider name, API key status, base URL, and disabled test button.
- Use masked placeholder text for secret-related fields.
- Include a short status row indicating that provider calls are not wired yet.

## Phase 2: State-Ready UI
- Accept props for provider metadata, configured state, validation state, test status, and safe display values.
- Support missing key, configured, invalid, testing, and success states.
- Never hold or display raw API keys in renderer state.

## Phase 3: Functional Integration Later
- Send provider test requests to backend only.
- Store secrets through backend-controlled storage.
- Reflect provider registry capability and model list after validation.

## Acceptance Criteria
- Secret handling is visibly safe.
- Users can understand whether a provider is configured.
- Test and validation states have clear feedback.
- No real credential entry or provider testing is implemented in the static phase.
