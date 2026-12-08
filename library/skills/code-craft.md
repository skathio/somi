# Code craft

Use when writing, changing or judging code, so the result is code a maintainer would keep and not code that only looks finished.

The quality gate checks what a parser can see. These rules cover what it cannot. Each comes from the December 2026 code quality research on SOLID and Clean Code, and the IDs in brackets name the research entries it rests on, each checked against its sources. SoMi's rules come first, the security floor above all. These rules shape how the code is written, never whether a defence is written: a defence at a trust boundary stays even when the task does not ask for it, and no check is left out to keep the change small.

## Tests and errors

- For each error path you add, add a test that forces it. (CH7-2)
- A test that fails once and passes on rerun is a defect to explain, not a pass. (CH13-11)
- No test depends on another: each sets up what it needs. (CH9-10)
- One test, one behaviour, named for that behaviour. (CH9-8)
- After fixing a bug, test the same function's neighbouring cases, not only the one that failed. (T6)
- When several tests fail, read the pattern before fixing the first one. (T7)
- Pin a library behaviour you depend on with a test, so an upgrade that changes it fails. (CH8-3)

## Abstraction

- Keep one function at one level: orchestrate, or do the detail, not both. (G34, CH3-4)
- Model a closed set of values as an enum or literal union, not loose integers. (J3)
- If calls must happen in order, make each return what the next one needs. (G31)

## Shared code, interfaces and subtypes

- If the change widens a shared interface, check that every implementer can honour the new member. (ISP-3)
- Where the change adds a subclass, an override or another implementation of a shared interface, check that code written against the base still works with it: it accepts the same inputs, returns and throws what callers expect, and undoes nothing the base promises. (LSP-1, LSP-3, LSP-6, LSP-7, LSP-8, LSP-9, LSP-14, LSP-15, LSP-17)

## State, wiring and boundaries

- Add no module-level mutable state; keep it in one owner and pass it. Deliberate caches and counters are the exceptions. (CH13-3, CH13-4, CH13-5)
- Make check-then-act on shared state one atomic operation. (CH13-8)
- If you start a background task, timer or listener, write how it stops. (CH13-10)
- Read configuration in one place near the entry point and pass it down. (G35)

## Functions and names

- A function does everything its name promises, including the obvious edge cases. (G2)
- Return results; do not write them into an argument unless its name says so. (F2, CH3-16)
- A name states every effect: a function called get or is changes nothing. A lazy cache is the exception. (N7, CH3-15, CH3-17)

## Comments

- When you change code, fix or delete every comment and doc the change makes untrue. (C2, CH4-14, CH4-25)
- A comment describes the code as it is, not the change that made it or who made it. (C1, CH4-16, CH4-22, CH4-26)
- Document what a new public function promises: inputs, result, errors; not how it works. (CH4-11)
