// Every listed slash command, placed on the page. test/content.test.ts fails when this list and the listed
// commands disagree, so a new or removed command forces an update here.

export const COMMANDS: Record<string, string> = {
  somi: 'Routes anything, the way the agent does with plain words. Everything else is asked for in the chat.',
  'somi-brief': 'Turns a feature or an improvement into a brief before anyone builds it: SoMi reads the code, asks only what the code cannot settle, and saves the brief you approve.',
  'somi-deliver': 'Runs large work as the staged workflow: plan, tests, build, check and review, each on its tier. Only you start it.',
  'somi-review': 'Reviews the current changes, whether or not the diff calls for it.',
  'somi-quality': 'Checks the code against the quality limits and lints it: the branch, one commit, or the whole codebase.',
  'somi-status': 'Shows the open plan or brief, decisions and findings.',
  'somi-pause': 'Stops the work in flight at its next safe point, a staged run after the milestone it is building, and saves where it stands. Only you start it.',
  'somi-resume': 'Picks up paused work the next day: a staged run starts again at its next milestone. Only you start it.',
  'somi-config': 'Shows and changes the model and effort each tier uses, the quality limits and the linters, and checks the setup.',
};
