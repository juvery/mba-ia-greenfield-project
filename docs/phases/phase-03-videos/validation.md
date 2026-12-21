---
kind: phase
name: phase-03-videos
status: clean
issue_count: 0
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-21T19:51:29-03:00"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-21T19:51:28-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-21T19:30:39-03:00"
issues:
  - id: IC-1
    status: resolved
    summary: "Testing guide prescribes local filesystem storage; TD-02/TD-03 need S3"
    resolved_by: phase-03-videos/TD-03
  - id: AMB-1
    status: resolved
    summary: "Accepted video formats are not defined"
    resolved_by: phase-03-videos/TD-05
  - id: AMB-2
    status: resolved
    summary: "Lifetime of an unfinished upload is not defined"
    resolved_by: phase-03-videos/TD-02
  - id: AMB-3
    status: resolved
    summary: "What a link shows while the video is not ready is not defined"
    resolved_by: phase-03-videos/TD-09
  - id: AMB-4
    status: resolved
    summary: "Validity of the part URLs is not defined"
    resolved_by: phase-03-videos/TD-02
  - id: AMB-5
    status: resolved
    summary: "Wait between processing attempts is not defined"
    resolved_by: phase-03-videos/TD-08
  - id: ICC-1
    status: resolved
    summary: "Global 10 req/min throttle blocks uploads and playback"
    resolved_by: phase-03-videos/TD-02
advisories: []
---

# phase-03-videos — Validation

## Findings

### Inconsistencies

_None._

### Ambiguities

_None._

### Missing Decisions

_None._

### Dependency Gaps

_None._

### Inherited Constraint Conflicts

_None._

### Unresolved Open Questions

_None._

### UI Coverage Gaps

_None._

## Resolved Issues

- **IC-1** _(resolved_by phase-03-videos/TD-03, revision of 2026-12-21)_ — Testing guide prescribes local filesystem storage; TD-02/TD-03 need S3. Resolution: tests use the real storage service in Compose and the testing guide is updated in this phase.
- **AMB-1** _(resolved_by phase-03-videos/TD-05, revision of 2026-12-21)_ — Accepted video formats are not defined. Resolution: MP4, MOV and WebM, checked by declared type and by content.
- **AMB-2** _(resolved_by phase-03-videos/TD-02, revision of 2026-12-21)_ — Lifetime of an unfinished upload is not defined. Resolution: 7 days, counted from the start of the upload and enforced by the service.
- **AMB-3** _(resolved_by phase-03-videos/TD-09, revision of 2026-12-21)_ — What a link shows while the video is not ready is not defined. Resolution: title and status are readable in every status; playback and download only when `ready`.
- **AMB-4** _(resolved_by phase-03-videos/TD-02, revision of 2026-12-21)_ — Validity of the part URLs is not defined. Resolution: 1 hour per URL; an expired one can be requested again.
- **AMB-5** _(resolved_by phase-03-videos/TD-08, revision of 2026-12-21)_ — Wait between processing attempts is not defined. Resolution: 5 seconds, then 10 seconds.
- **ICC-1** _(resolved_by phase-03-videos/TD-02, revision of 2026-12-21)_ — Global 10 req/min throttle blocks uploads and playback. Resolution: the videos endpoints use `@SkipThrottle()`, the exemption foreseen in `phase-02-auth/TD-08`.
