# Notifications Specification

## Purpose

Tell participants when they need to act without treating a message as payment evidence. See [MVP scope](../../../docs/scope.md).

## Requirements

### Requirement: Notify the right participant
Novo SHALL deliver private in-app notices for confirmed funding, each submission for review, change requests, approval, release, dispute, resolution and direct payment to affected workspace participants only.

#### Scenario: Changes requested
- **WHEN** the client requests a revision
- **THEN** the creator receives one private action notice showing the remaining rounds and a link to the feedback, without copying the evidence

#### Scenario: Work submitted
- **WHEN** the funded milestone enters review
- **THEN** the approver receives one action notice without embedding evidence or private notes

#### Scenario: Duplicate event
- **WHEN** a worker receives the same release twice
- **THEN** each intended participant sees only one notice for that release

### Requirement: Remind without moving funds
Novo SHALL automatically send one private in-app reminder to the approver and one escalation notice to the creator per overdue submission, suppressing duplicate and obsolete reminders.

#### Scenario: No response
- **WHEN** the review deadline passes without approval
- **THEN** the approver sees the outstanding review, the creator sees how to request arbitration and no money moves

#### Scenario: Resubmission supersedes a scheduled reminder
- **WHEN** a worker processes the old deadline after the creator submits a corrected version
- **THEN** neither party receives an overdue notice for the old version and the new deadline remains in effect

#### Scenario: Late worker
- **WHEN** the milestone was already disputed when the reminder runs
- **THEN** the review reminder is suppressed
