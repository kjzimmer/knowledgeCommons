# L2: events

How the parts of the app tell each other that something happened, and how nothing is lost (decision 0006, accepted
2026-11-28 as revised after Karl's review; findings F10). Ids `SYS-EVT-NNN`. Every handler the app has, now and
later, follows these standards.

### SYS-EVT-001 · Same transaction

```yaml
statement: The system shall write an event in the same database transaction as the change that causes it.
rationale: A post and its "post added" event are saved together or not at all.
parents: [P-09]
phase: now
status: built
```

### SYS-EVT-002 · Leases and retries

```yaml
statement: The system shall handle each event under a time-limited claim, and shall claim it again when the claim runs out without a result.
rationale: If the app stops while a handler runs, the event is picked up after the restart.
parents: [P-09, P-11]
verification: [T-EVT-001, T-EVT-002]
phase: now
status: built
```

### SYS-EVT-003 · Failed events

```yaml
statement: If an event fails its set number of attempts, then the system shall mark it failed, report it on the Operations page and let a steward retry it.
rationale: A failure is never silent; the monitor reports failed events.
parents: [P-02, P-11]
verification: [T-EVT-002, T-EVT-003]
phase: now
status: built
```

### SYS-EVT-004 · Safe to run twice

```yaml
statement: The system shall make every event handler produce one result however many times it runs for the same event.
rationale: Retries mean an event can be handled twice; handlers record results against the event's id and check for them first.
parents: [P-09, P-11]
phase: now
status: built
```

### SYS-EVT-005 · Waiting as data

```yaml
statement: The system shall work out pauses and combining windows from stored times, not from timers held in memory.
rationale: A restart must not erase "revise after an hour without posts".
parents: [P-09]
phase: now
status: built
```

### SYS-EVT-006 · Order per subject

```yaml
statement: The system shall not start handling an event while an earlier event on the same subject is unfinished.
rationale: A revision must never overtake the post that prompted it.
parents: [P-09]
phase: now
status: built
```

### SYS-EVT-007 · History

```yaml
statement: The system shall keep every event with its attempts, its result and what it triggered.
rationale: The event table is the queue and the history (decision 0006); a question's events show on its history.
parents: [P-02, P-09]
phase: now
status: built
```

### SYS-EVT-008 · Workers can be many

```yaml
statement: The system shall claim events so that two workers never handle the same event at once.
rationale: Moving the worker to its own service, or running several, is then a deployment change, not a code change (decision 0006, scaling path).
parents: [P-09, P-11]
phase: now
status: built
```
