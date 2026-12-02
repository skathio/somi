---
disable-model-invocation: true
description: "Pause the work in flight at its next safe point, and save where it stands, so /somi-resume picks it up later."
argument-hint: ""
---

The user typed this command to pause the work in flight. Call `somi_route` with hint `pause` and `request` set to this, plus anything from the conversation it depends on:

$ARGUMENTS

Then follow what it returns. Start no new work while the pause is asked.
