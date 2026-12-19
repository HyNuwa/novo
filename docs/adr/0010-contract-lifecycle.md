# 0010 · Pin deployment identity instead of silently upgrading agreements

Proposed · 2026-12-18 · [Related specification](../../openspec/specs/security-privacy/spec.md)

Pin network, asset issuer and contract, allowed entry points, deployment identity and reviewed code version per mode. Use versioned deployments for new links. Maintain a monitored recovery path for existing obligations.

## Trade-off

Mutable targets could change terms after authorization. On unexpected code change block new signing, retain read-only status and escalate recovery for active escrows. Never redirect held funds to a replacement contract automatically.
