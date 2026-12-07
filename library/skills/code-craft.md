# Code craft

Use when writing, changing or judging code, so the result is code a maintainer would keep and not code that only looks finished.

The quality gate checks what a parser can see. These rules cover what it cannot. Each comes from the December 2026 code quality research on SOLID and Clean Code, and the IDs in brackets name the research entries it rests on, each checked against its sources. SoMi's rules come first: where one of these pulls toward more code, the smaller change wins.

## Tests and errors

- For each error path you add, add a test that forces it. (CH7-2)
- A test that fails once and passes on rerun is a defect to explain, not a pass. (CH13-11)
- No test depends on another: each sets up what it needs. (CH9-10)
- One test, one behaviour, named for that behaviour. (CH9-8)
- After fixing a bug, test the same function's neighbouring cases, not only the one that failed. (T6)
- When several tests fail, read the pattern before fixing the first one. (T7)
- Pin a library behaviour you depend on with a test, so an upgrade that changes it fails. (CH8-3)

## Abstraction

- Question a new interface, factory or base class that has one implementation and no second in sight. (OCP-8, DIP-5)
- Do not add a function, class or interface that has one use and hides nothing. (CH12-5)
- Keep one function at one level: orchestrate, or do the detail, not both. (G34, CH3-4)
- New types expected: use polymorphism. New operations expected: use plain data and functions. (CH6-2)
- Model a closed set of values as an enum or literal union, not loose integers. (J3)
- Where a rule matters, make the wrong thing impossible instead of documenting it. (G27)
- If calls must happen in order, make each return what the next one needs. (G31)

## Shared code, interfaces and subtypes

- If the change widens a shared interface, check that every implementer can honour the new member. (ISP-3)
- If the change edits code that unrelated parts of the system share, check that each of them wants the new behaviour. (SRP-7)
- Where the change adds a subclass, an override or another implementation of a shared interface, check that code written against the base still works with it: it accepts the same inputs, returns and throws what callers expect, and undoes nothing the base promises. (LSP-1, LSP-3, LSP-6, LSP-7, LSP-8, LSP-9, LSP-14, LSP-15, LSP-17)
- Do not assume a fact another module owns: ask it or import it. (G22)

## State, wiring and boundaries

- Add no module-level mutable state; keep it in one owner and pass it. Deliberate caches and counters are the exceptions. (CH13-3, CH13-4, CH13-5)
- Make check-then-act on shared state one atomic operation. (CH13-8)
- If you start a background task, timer or listener, write how it stops. (CH13-10)
- Build and wire objects at startup; code that runs afterwards receives them. (CH11-1, CH11-2, CH11-4)
- Read configuration in one place near the entry point and pass it down. (G35)
- Keep a third-party type behind one module of yours; do not pass it across your own interfaces. (CH8-1, CH7-5, CH8-5)

## Functions and names

- A function does everything its name promises, including the obvious edge cases. (G2)
- Return results; do not write them into an argument unless its name says so. (F2, CH3-16)
- A name states every effect: a function called get or is changes nothing. A lazy cache is the exception. (N7, CH3-15, CH3-17)
- Name things for what they mean in the domain; rename when the meaning changes. Report a name only when it misleads, not as a style preference. (N1, G20, N4, CH2-1, CH2-2, CH2-13, CH3-7, CH12-4)

## Comments

- When you change code, fix or delete every comment and doc the change makes untrue. (C2, CH4-14, CH4-25)
- A comment describes the code as it is, not the change that made it or who made it. (C1, CH4-16, CH4-22, CH4-26)
- Document what a new public function promises: inputs, result, errors; not how it works. (CH4-11)
