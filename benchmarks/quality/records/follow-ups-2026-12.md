# Follow-up gate checks from the 2026-12 code quality research

The research report (`code-quality-2026-12/report.md`, section 5.6) left 25 follow-up checks, F-01 to F-25, with some of the seven candidate fields missing. This record fills in all seven for each one, the way section 5.4 gives them for the gate candidates G-01 to G-34. Where the report left a field open, the value here is the one chosen for 5.5.0, and the entry says so.

Nothing in this record is a measurement. The rates come from the 5.5.0 calibration record, and a check stays advice until that record shows it can fail a change (`scripts/lib/quality/findings.mjs`).

## How each plan calibrates

Every calibration plan below uses the report's shared method (section 5.2) unless it says otherwise:

1. **Unit rate.** At HEAD of each calibration project for the check's languages, the share of its unit that the check flags. These are the 12 JavaScript and TypeScript projects and the 3 C# projects of [calibration-2026-11-12](calibration-2026-11-12.md), and the 8 Python projects of [calibration-2026-11-12-python](calibration-2026-11-12-python.md).
2. **Commit rate.** Over each project's last 30 non-merge commits, the share in which the check would fire.
3. **Catch rate.** A planted case in `inject.mjs`, and how many of them the check catches.
4. **Decision.** A check fails a change only when its rate is at most 5% on every corpus it applies to. Otherwise it is advice, which is always reported and never fails.

A check that needs the repository beyond the changed file reads the repository's files as the gate already does for copies and the import graph (`gate.mjs`, `repoTexts`), up to the same cap.

## The follow-ups

### F-01 `degenerate-override`

- **Definition:** a method a change adds that overrides a base class method of the repository, whose body is empty or only throws, while the base method's body does work.
- **Source:** SOLID LSP-16 (Martin 1996, "no degenerate overrides, and no new exceptions in derivatives"), with LSP-6, LSP-8 and LSP-17. No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript, Python and C#.
- **Computation:** single class plus the base it names. A method is an override when a base found by name (in the same file first, else the one class of that name in the repository's files of the same family) declares a method of the same name; in C# only a method marked `override`. The base chain is followed up to 10 deep. Constructors and static methods are left out. Empty means no statement but `pass`, `...` or a docstring; only throws means one `throw` or `raise` statement. Fires when the override's first line was added. Built in `overrides.mjs`.
- **Calibration plan:** the unit is an override of a repository method in product code. Measure the empty and the throwing forms apart, since a Python base that raises `NotImplementedError` already reads as abstract and is excluded.
- **Expected false positives:** medium. A deliberate no-op subclass (a null object), and a read-only subclass that throws on a write it cannot support.
- **Sits beside:** `empty-catch` and `test-without-assertion`, and `empty-function` (G-03), which exempts overrides and so leaves this case to it.

### F-02 `interface-widened`

- **Definition:** a change adds a member to an interface that existed before it and either adds the member as optional or stubs it in an implementer, with an empty body or one that only throws.
- **Source:** SOLID ISP-3 (Martin 1996, "do not pollute a base interface for the benefit of one subclass"). No analyzer rule key was found.
- **Languages:** TypeScript, Python (an abstract base class) and C#.
- **Computation:** the file's interfaces before and after the change, by name: a TypeScript or C# interface's members, a TypeScript abstract class's abstract members, a Python class's `@abstractmethod` methods. A new member that is optional (`put?()`) fires at once. Otherwise a stub of the same name, added by the change in a class whose base resolves to that interface, fires. Built in `interfaces.mjs`.
- **Calibration plan:** the unit is an interface the commit changed. The stub form is expected to be rare; the optional form is measured apart, since TypeScript uses optional members for growing an interface compatibly.
- **Expected false positives:** low to medium. An optional member added on purpose for backward compatibility.
- **Sits beside:** `interface-members`, which limits how wide an interface is.

### F-03 `speculative-interface`

- **Definition:** a change adds an interface or abstract class that at most one class in the repository implements.
- **Source:** SOLID OCP-8 (closure is strategic; resist premature abstraction), with DIP-5. No analyzer rule key was found.
- **Languages:** TypeScript and Python. C# is left out: an interface with one implementation is the usual unit of dependency injection and mocking there, so the risk is high.
- **Computation:** an interface (with at least one method; one with only properties is a data shape), an abstract class, or a Python class with abstract methods, whose first line the change added. The repository's files that name it are parsed, and a class counts as an implementer when it names it among its bases and that name resolves to the new declaration. Fires at 0 or 1. Built in `interfaces.mjs`.
- **Calibration plan:** the unit is an interface or abstract class at HEAD. Count its implementers in the same project.
- **Expected false positives:** medium. A library's public interface for its users to implement, and an interface added first in a series of changes that add the second implementer later.
- **Sits beside:** `pass-through`, the other check on structure with no behaviour.

### F-04 `contract-changed`

- **Definition:** a change removes a name a module exported while a module the change did not touch still imports it.
- **Source:** SOLID OCP-3 (Meyer's "closed": available for use with a stable interface) and ISP-7 (add a new interface instead of changing one). No analyzer rule key was found. The narrowed-signature form in the report is not built: it needs type information.
- **Languages:** JavaScript and TypeScript, from the import graph `coupling.mjs` builds; Python, from the imports `python-imports.mjs` reads.
- **Computation:** the module's exported names before and after (`export` statements; a Python module's `__all__` or its public top-level names). For each removed name, an importer the change left alone that imports that name by name. A namespace import is not counted, since the name it uses is not known. Built in `contracts.mjs`.
- **Calibration plan:** the unit is a commit that removes an exported name. Known-good commits update their importers, so the rate is expected near zero.
- **Expected false positives:** medium. A name kept alive by a re-export elsewhere, and a deprecation removed on purpose with its importers in another package.
- **Sits beside:** `unused-export`, which reads the same importers.

### F-05 `override-arity`

- **Definition:** an override that drops a parameter the base method takes, or requires a parameter the base does not.
- **Source:** SOLID LSP-4 (contravariance of arguments); Pylint W0221 `arguments-differ`.
- **Languages:** JavaScript and Python, where no compiler checks it. TypeScript and C# compilers already do.
- **Computation:** the override and its base as F-01 finds them. Each parameter list is read as required, optional (a default) and rest (`...args`, `*args`, `**kwargs`); a method's `self` or `cls` is not one. Fires when the override has no rest parameter and fewer parameters than the base, or more required parameters than the base. Built in `overrides.mjs`.
- **Calibration plan:** the unit is an override of a repository method, on the 12 JavaScript and TypeScript projects (JavaScript files only) and the 8 Python projects.
- **Expected false positives:** low to medium. A base whose extra parameter no subclass needs, called only with keyword arguments.
- **Sits beside:** `params`, the parameter count limit.

### F-06 `concrete-override`

- **Definition:** a change overrides a base method of the repository that has a working body, rather than an abstract one.
- **Source:** SOLID DIP-9 (no method overrides an implemented method). No analyzer rule key was found.
- **Languages:** TypeScript, Python and C#.
- **Computation:** the override and its base as F-01 finds them. Fires when the base's body works (not abstract, empty or only throwing). A base from outside the repository (`Error`, `Exception`) is not found and fires nothing. Built in `overrides.mjs` as a gate check, not a review signal.
- **Calibration plan:** the unit is an override at HEAD; and how often known-good commits add one, which the report names as the measure for a signal.
- **Expected false positives:** low as a signal, higher as a rule: a template method's hook is often a concrete default that subclasses override on purpose.
- **Sits beside:** the review triggers in `scripts/lib/signals.mjs`, as the report placed it; it is built in the gate beside F-01.

### F-07 `repeated-type-switch`

- **Definition:** the same type switch, or a branch on the same discriminant, in more than one function of a file.
- **Source:** SOLID OCP-7 and Clean Code G23 and CH3-6 (one switch on a type, hidden behind a factory). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript, Python and C#.
- **Computation:** each switch or chain that `type-switch.mjs` reads as testing a type in at least two branches. Two are the same when they test the same set of types (`instanceof`, `isinstance`, a C# type pattern); when they name no type, when they branch on the same member, with the receiver's name dropped (`s.kind` and `shape.kind` are both `.kind`). Fires on a switch whose first line the change added when another function of the file holds the same one. This settles what the report left open as "what counts as the same switch". Built in `repeated-switch.mjs`.
- **Calibration plan:** the unit is a function holding a type switch at HEAD.
- **Expected false positives:** medium. A serializer and a deserializer that must each branch on every kind.
- **Sits beside:** `type-switch`, which limits the branches of one switch.

### F-08 `module-state` / `shared-mutable-state`

- **Definition:** module-level state that a function writes, added by a change.
- **Source:** SOLID OCP-10 (no global variables) and Clean Code CH13-3 (limit the scope of shared data); Pylint W0603 `global-statement`, Ruff PLW0603.
- **Languages:** Python, JavaScript, TypeScript and C#.
- **Computation:** Python, a `global` statement on an added line. JavaScript and TypeScript, a module-level `let` or `var` assigned or incremented in a function that declares no name of its own for it. C#, a `static` field that is neither `readonly` nor `const`, assigned or incremented in a method. A write is reported once per function, when the change added the write or the state. Reported as `module-state`. Built in `module-state.mjs`.
- **Calibration plan:** the unit is a module (a C# class) at HEAD. Measure the three forms apart: the gate research dropped the Python `global` statement as rare (D-28), which the unit rate will confirm or not.
- **Expected false positives:** medium. A module-level cache or registry that is written on purpose, and a lazily set singleton.
- **Sits beside:** the hasty-code advice in `slop.mjs`.

### F-09 `forbid_imports` for Python and C#

- **Definition:** a new import, in Python or C#, from a folder that `quality.forbid_imports` says may not import another.
- **Source:** SOLID OCP-12 and DIP-11; the gate's own `forbidden-import` (inventory I-16).
- **Languages:** Python and C#.
- **Computation:** Python, the module graph `python-coupling.mjs` builds for cycles, where a new edge from a file under `from` to a file under `to` fails. C#, a using directive the change added, of a namespace that a C# file under `to` declares. Reported as `forbidden-import`, which fails as it does in JavaScript, since a project opts in to it.
- **Calibration plan:** none is needed for the rate, since the check fires only where a project names a rule. The catch rate is tested with a planted import across a declared line.
- **Expected false positives:** low, since it is opt-in. A C# namespace declared in two folders makes an import from the allowed one look forbidden.
- **Sits beside:** `forbidden-import` in `coupling.mjs`.

### F-10 `shared-code-changed`

- **Definition:** a change edits an exported name that product modules in two or more top-level folders import.
- **Source:** SOLID SRP-7 (one actor per module; separate code that different actors depend on). No analyzer rule key was found.
- **Languages:** JavaScript and TypeScript.
- **Computation:** an export statement the change touched whose name was exported before; its importers in the import graph, by name or through a namespace import, with tests and benchmarks left out. A top-level folder is the first part of an importer's path. Fires at two or more folders. Built in `contracts.mjs` as a gate check, not a review signal.
- **Calibration plan:** the unit is an export edited by a commit. Projects with a `shared/` or `lib/` folder are expected to fire often, which the rate will show.
- **Expected false positives:** medium. A utility module is shared by design.
- **Sits beside:** the review triggers in `scripts/lib/signals.mjs`, as the report placed it; it is built in the gate beside `unused-export`.

### F-11 `unused-interface-surface`

- **Definition:** a function a change adds that takes a parameter whose declared type is an interface, and reads only a small share of that interface's members.
- **Source:** SOLID ISP-1 (clients do not depend on what they do not use). No analyzer rule key was found.
- **Languages:** TypeScript and C#.
- **Computation:** the report left this open, since it needs name resolution the gate does not do. The reading chosen: a parameter typed with one simple name is resolved in the same file first, else as the one interface of that name in the repository's files of the same family; an alias, a generic or an imported rename is not followed. The interface must have at least 5 members. The body's reads `param.member` are collected, and a parameter used any other way (passed on, destructured, returned) is left out. Fires when more than `design.surface_unused_percent` (80) of the members go unused. Built in `interfaces.mjs`.
- **Calibration plan:** the unit is a function with a parameter typed by a repository interface of 5 or more members.
- **Expected false positives:** medium. A function that takes the whole options type for a later need; Martin's own 2020 text says the harm is small in dynamic code.
- **Sits beside:** `interface-members`, the interface width limit.

### F-12 `io-import-added`

- **Definition:** a module that imported nothing that does I/O gains such an import. It is the dependency direction check 5.4.0 left out, as a measure of a change rather than of a module.
- **Source:** SOLID DIP-1 (high-level modules do not depend on low-level modules). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript, Python and C#.
- **Computation:** the module's imports before and after the change. I/O is Node's `fs`, `fs/promises`, `net`, `http`, `https`, `http2`, `child_process`, `dgram`, `tls` and `dns` (with or without `node:`); Python's `socket`, `subprocess`, `shutil`, `sqlite3`, `ftplib`, `smtplib`, `http.client`, `urllib.request`, `requests`, `httpx` and `aiohttp`; C#'s `System.IO`, `System.Net` and the SQL clients. A new module does not count, since it did not gain an import. Built in `module-surface.mjs`.
- **Calibration plan:** the unit is a module a commit changed that had no I/O import before. The old module-level measure fired on 8.9% of modules; this one needs its own rate before it can fail.
- **Expected false positives:** unknown, the report's estimate. A module that is meant to do I/O and only now needs it.
- **Sits beside:** `forbidden-import`, the other check on what a module may import.

### F-13 `base-names-derived`

- **Definition:** a base class whose body names one of its own subclasses.
- **Source:** Clean Code G7 (base classes depending on their derivatives). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript, Python and C#.
- **Computation:** single file. For each class, the classes of the same file that name it among their bases; an identifier in its body (a `new`, an `instanceof` or `isinstance`, a static call) that names one of them. Fires when the identifier is on an added line.
- **Calibration plan:** the unit is a base class with a subclass in the same file. Expected to be rare.
- **Expected false positives:** low. A factory method on the base type, and a sealed hierarchy that switches on its subtypes.
- **Sits beside:** `type-switch` in `design.mjs`.

### F-14 `export-growth`

- **Definition:** how many exported or public names a change adds to one module or class.
- **Source:** Clean Code G8 (too much information). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript and Python for a module's exports, C# for a class's public members. The report left the languages open; these are the ones whose exports the gate reads.
- **Computation:** single file. The exported names the change added (`exportsAdded`, Python's public top-level names or `__all__`, C# members marked `public`), counted per module or class. Fires above a limit, starting at 5 names in one change, to be calibrated. The report left the limit open.
- **Calibration plan:** the unit is a module or class a commit changed. The limit is set where at most 5% of commits exceed it.
- **Expected false positives:** medium. Index and barrel files, data classes and framework classes carry many public names by design.
- **Sits beside:** `unused-export`, the nearest check, as the report named it.

### F-15 `double-negative`

- **Definition:** a negated name that is itself negative, or a negated `if` condition that has an `else`.
- **Source:** Clean Code G29 (avoid negative conditionals); ESLint `no-negated-condition` (frozen), Ruff SIM208.
- **Languages:** JavaScript, TypeScript, Python and C#.
- **Computation:** single file. A `!` or `not` applied to a name that contains `not`, `no`, `un` or `disabled`, or an `if` whose condition is a negation and that has an `else`. Guard clauses (a negated `if` with no `else`) are left out. Fires on added lines.
- **Calibration plan:** the unit is an `if` statement at HEAD. Its researcher calls it low value, so it stays advice unless it is rare.
- **Expected false positives:** medium. Names like `unknown` or `notes` that only look negative.
- **Sits beside:** `condition-complexity` (G-17), the other check on how hard a condition is to read. The report left this field open.

### F-16 `env-read`

- **Definition:** an environment variable read outside the modules that configure the program.
- **Source:** Clean Code G35 (keep configurable data at high levels). No analyzer rule key was found.
- **Languages:** JavaScript and TypeScript (`process.env`), Python (`os.environ`, `os.getenv`).
- **Computation:** single file. A `process.env` member read, or an `os.environ` or `os.getenv` use, on an added line, in a product file that is not a designated module. The report left open how a project names them; the designated modules are fixed, not configured, so a project cannot widen them: a file whose name starts with `config`, `settings` or `env`, or an entry point (`index`, `main`, `__main__`, `cli`, `server`).
- **Calibration plan:** the unit is a product module at HEAD that reads the environment.
- **Expected false positives:** medium. A library that reads a debug flag where it is used.
- **Sits beside:** `magic-number` (G-19), the other check on configuration buried in low-level code. The report left this field open.

### F-17 `scoped-short-name`

- **Definition:** a name of one or two letters whose scope spans many lines.
- **Source:** Clean Code N5, CH2-5 and CH2-8 (long names for long scopes). No analyzer rule key was found; ESLint `id-length` is the form without scope.
- **Languages:** JavaScript, TypeScript, Python and C#. The report left the languages open.
- **Computation:** single file. A variable or parameter the change added, of at most 2 characters, whose span from its declaration to the end of its enclosing block is over 15 lines, a start value the report left open. Allowed short names are left out: `i`, `j`, `k`, `n`, `x`, `y`, `z`, `e`, `_`, `id`, `ok`, `db`, `fs`, `io`, `np`, `pd`, `t`.
- **Calibration plan:** the unit is a declaration at HEAD. The line limit and the allow-list are set where at most 5% of declarations fire. The gate research dropped identifier rules as D-15, which the rate will confirm or not.
- **Expected false positives:** medium. Math-heavy code, and names a framework makes conventional (`req`, `res`).
- **Sits beside:** `unused-binding`, the other check on a declared name. The report left this field open.

### F-18 `query-name-writes`

- **Definition:** a function named as a query (`get`, `is`, `has`, `find`) whose body writes state.
- **Source:** Clean Code N7, CH3-15 and CH3-17 (names describe side effects; no hidden side effects). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript, Python and C#. The report left the languages open.
- **Computation:** single file. A function the change added whose name starts with `get`, `is`, `has` or `find` followed by a capital letter or underscore, whose body assigns to `this.x` or `self.x`, assigns a module-level name, uses `delete`, or calls a writer on something it did not create: `save`, `write`, `insert`, `update`, `remove`, `delete`, `push` or `set`. The report left the writer list open; this is it.
- **Calibration plan:** the unit is a query-named function at HEAD.
- **Expected false positives:** medium. Lazy caching in a getter and memoisation are deliberate hidden writes.
- **Sits beside:** `module-state` (F-08), the other check on a function writing state it does not own. The report left this field open.

### F-19 `uncovered-added-lines`

- **Definition:** lines a change added that the project's own coverage report marks as not covered.
- **Source:** Clean Code T2 (use a coverage tool). No analyzer rule key was found.
- **Languages:** any language whose coverage report the project produces: `lcov.info` (JavaScript and TypeScript tools) or Cobertura's `coverage.xml` (coverage.py, coverlet).
- **Computation:** only when `lcov.info` or `coverage.xml` exists in the project; silent otherwise. The report's lines with a hit count of 0, joined with the change's added lines by file. Fires on each added line the report lists as not hit. The gate never runs the tests itself.
- **Calibration plan:** run the calibration projects' own test suites with coverage on, then measure the share of each recent commit's added lines that the report marks uncovered.
- **Expected false positives:** low with a report made from the change itself; a stale report marks new lines uncovered, so the report's age against the change is checked.
- **Sits beside:** `no-test-change` (G-29), the other check on whether a change is tested. The report left this field open.

### F-20 `sleep-in-test`

- **Definition:** a sleep or timer wait with a literal argument inside a test.
- **Source:** Clean Code T9 and CH9-9 (tests should be fast; no reliance on timing). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript (`setTimeout`, `sleep`), Python (`time.sleep`, `asyncio.sleep`) and C# (`Task.Delay`, `Thread.Sleep`).
- **Computation:** single file, test files only. A call to one of those with a number literal as its delay argument, on an added line.
- **Calibration plan:** the unit is a test file at HEAD. Expected to be rare in known-good tests.
- **Expected false positives:** low for sleeps; a test of a timer that uses a fake clock with a literal delay is the one to exclude.
- **Sits beside:** `test-without-assertion`.

### F-21 `numbered-sibling-name`

- **Definition:** a name `name2` or `nameNew` declared beside `name`.
- **Source:** Clean Code CH2-3 (make meaningful distinctions). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript, Python and C#. The report left the languages open.
- **Computation:** single file, product files only. A declaration the change added whose name is another name of the same scope followed by a digit or by `New`, `Copy` or `Tmp`; and parameters of one function that differ only by a trailing digit.
- **Calibration plan:** the unit is a declaration at HEAD. That generated code makes such names is an inference, to be checked on benchmark draws.
- **Expected false positives:** medium. Coordinates (`x1`, `y2`) and versions (`v2`).
- **Sits beside:** `unused-binding`, the other check on a declared name. The report left this field open.

### F-22 `bare-error`, the no-message form

- **Definition:** a throw of a new error with no arguments, or a Python raise of the plain `Exception` class.
- **Source:** Clean Code CH7-4 (provide context with exceptions); Ruff TRY002 for the Python form. No rule key was found for the JavaScript form.
- **Languages:** JavaScript, TypeScript and Python.
- **Computation:** single file. A `throw new X()` whose argument list is empty, or a `raise Exception` or `raise Exception(...)` naming the base class itself, on an added line.
- **Calibration plan:** the unit is a throw or raise statement at HEAD.
- **Expected false positives:** low. A custom error class whose constructor sets its own message.
- **Sits beside:** the catch findings, `throw-literal` (G-07) and `lost-cause` (G-10).

### F-23 `null-collection`

- **Definition:** a function that returns a collection on one path and `null`, `None` or `undefined` on another.
- **Source:** Clean Code CH7-7 (don't return null). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript, Python and C#.
- **Computation:** single file, the narrow form only. A function the change added with one return of an array, list, dict or set literal (or a C# collection creation) and another return of `null`, `None` or `undefined`, or a bare return.
- **Calibration plan:** the unit is a function with two or more returns at HEAD. The general form (any returned null) is not built: null-aware types make it common and checked.
- **Expected false positives:** medium for the narrow form, where null means "not loaded" on purpose.
- **Sits beside:** `unreachable-code` in `flow.mjs`, the other check that reads a function's returns. The report left this field open.

### F-24 `dependency-spread`

- **Definition:** how many files a change makes import one third-party package.
- **Source:** Clean Code CH8-1 and CH8-5 (keep third-party code behind a boundary). No analyzer rule key was found.
- **Languages:** JavaScript and TypeScript (the import graph's specifiers) and Python (the imports `python-imports.mjs` reads). The report left the languages open.
- **Computation:** across the files the change touched. A package is an import that is not a relative path, an alias or a module of the repository, nor a language's own library (`node:` and Node's built-ins; Python's standard library by `sys.stdlib_module_names` at calibration). Fires when the change adds imports of one package to more than 3 files, a start value the report left open.
- **Calibration plan:** the unit is a commit that adds a third-party import. The limit is set where at most 5% of commits exceed it.
- **Expected false positives:** medium. Frameworks and utility libraries are meant to be imported widely.
- **Sits beside:** `import-fan-out`, the other count on a module's imports. The report left this field open.

### F-25 `single-use-indirection`

- **Definition:** a new function, class or interface that is not exported, has one reference in its file, and whose body is one or two statements.
- **Source:** Clean Code CH12-5 (minimal classes and methods). No analyzer rule key was found.
- **Languages:** JavaScript, TypeScript, Python and C#. The report left the languages open.
- **Computation:** single file. A declaration whose first line the change added, not exported (not `export`ed, a Python name with a leading underscore or not in `__all__`, a C# member that is not `public`), whose name appears once more in the file and nowhere else in it, and whose body holds one or two statements.
- **Calibration plan:** the unit is a non-exported function at HEAD.
- **Expected false positives:** medium. A one-use function can still name a step usefully.
- **Sits beside:** `pass-through`, which it extends.

## The checks 5.4.0 left out

5.4.0 measured three design checks and left them out, because they fired too often to fail a change. 5.5.0 builds them again as advice:

- **`class-cohesion`** (`cohesion.mjs`, `design.mjs`): LCOM4. A class whose methods fall into more than `design.class_groups` (1) groups, where two methods are in one group when they use a field in common or one calls the other. Constructors and abstract methods are left out. JavaScript, TypeScript and Python. 5.4.0 measured 47% of known-good classes.
- **`flag-argument`** (`flag-arguments.mjs`): a boolean parameter (annotated `boolean` or `bool`, or defaulting to false) whose every use is the condition of an `if` or a conditional expression. JavaScript, TypeScript and Python. 5.4.0 measured 41% of functions that take a boolean.
- **Dependency direction** is F-12 `io-import-added`. 5.4.0 measured 8.9% of modules with a module-level measure.
