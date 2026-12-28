# Review

`npm run review` repeats by itself what four reviewers did by hand before. It looks for faults in the product. It fixes
nothing.

## How to run it

```bash
npm run review                          # everything, in a few minutes
npm run review -- real-use              # a single check
npm run review -- private together      # two
npm run review -- hostile --seed 7      # with other invented files
npm run review -- --long                # more cases; takes much longer
npm run review -- old-files --accept    # the drawing of the old files changed on purpose
```

Before that, install once: `npm ci`, `npm ci --prefix web` and `npx playwright install chromium`.

| Check | What it looks at |
| --- | --- |
| `hostile` | Odd, broken and limit-size files, and all the commands: read, write, draw and undo. |
| `old-files` | Format 1 and 2 files are read, written, drawn and moved the same as before. |
| `private` | No private data comes out in what is exported, and no text runs as code. |
| `together` | Two or three people change the same file at the same time and nothing is lost. |
| `real-use` | A person uses the editor and the exported page, with a mouse and with a finger. |
| `assistant` | A person uses the assistant with a fake model: asks, stops, applies, and what happens when the service fails. |

- The seed (`--seed`) is the number the invented cases come from. Same seed, same cases.
- At the end there is a table and the file `out/review/report.md`. The command ends with `0` if all is well and with
  `1` if there is a fault.
- Everything stays inside `out/review`. Each check deletes its folder when it starts: copy what you want to keep.
- A `NOTE` line is not a fault, but read it. If it says "the time ended after…", some cases were not run.
- Run only one review at a time: they use the same folder, and the second one does not start.
- `real-use` and `assistant` build the editor when the code changed. That time it takes about 15 seconds more.

## How to repeat a fault

Each fault says what happened, the smallest file that shows it, what was expected, what came out and the command that
repeats it:

```text
FAULT real-use: Escape does not close the player
  input:    out/review/real-use/04-escape-does-not-close-the-player.json
  expected: the player closes
  got:      it stays open
  repeat:   npm run review -- real-use --seed 1 --case 06-tap:0
```

1. Copy the `repeat` command and run it. It runs only that case.
2. In `real-use`, if the person could not go on, look at `out/review/real-use/<case>.png` (the screen) and
   `<case>.txt` (what was on it). The files it made are in `files/`.
3. Fix the product and run the same command again. Then run the whole review.

Do not change the check to make it pass. Change it only if the check is wrong, and explain why.

## How to add a case

When a fault is fixed, its small file stays forever as a case.

| Check | Where it goes |
| --- | --- |
| `hostile` | `scripts/review/cases/hostile/`: a `.oak` or a `.json`. |
| `old-files` | `scripts/review/cases/old-files/`: a format 1 or 2 file. |
| `private` | `scripts/review/cases/private/`: a `.oak` with the data that must not come out. |
| `together` | `scripts/review/cases/together/`: a `.json` with `about`, `base` and `versions`, and `want` if needed. |
| `real-use` | An object in `IDEAS` (`scripts/review/real-use/ideas.ts`) or in `EXPORTED` (`exported.ts`). |
| `assistant` | An object in `STORIES` (`scripts/review/assistant/stories.ts`): what the model answers and what the person does. |

Before you add one, look at those already in that folder and follow their shape. The name says what it shows:
`cell-like-a-title.oak`.

A `real-use` case is written the way a person would act:

```ts
{
  name: '21-boxes',
  async make(person) {
    await shop(person);                                  // empty file and three boxes
    await person.pressDrawn('Motor');                    // touches the drawing
    await person.side();                                 // opens the properties
    await person.reads('the arrow', (text) => /kiosko -> motor/.test(text)); // looks at the file
    await person.sees('Motor');                          // looks at the drawing
  },
  play: (person) => watchScene(person, 'Motor'),         // plays and pauses
}
```

- Find things by their role (button, tab) and by their name on screen. Never by CSS classes.
- The names come from `person.words`, so the case works in Spanish and in English.
- Undo, redo, page errors, cut-off texts, focus and the size of what you touch are checked by themselves.

A new check is a file `scripts/review/<name>.ts` that exports `check`, and its name in `CHECKS` of `run.ts`. The rules
are: no randomness outside the seed, about a minute, free ports, and nothing written outside `out/review`.

## Guide for the reviewing agent

The machine already looks at what can be measured. You look at what needs judgment.

1. Run `npm run review`. Do not repeat by hand what it already found.
2. Pick one lens and stay with it. With several agents, one per lens.
3. Work on a copy: files in your temporary folder, a free port, and no git.
4. Before you report something, repeat it from zero. If it does not repeat, it is not a finding.
5. Do not fix the product and do not change the check.

### Truth: does it lie?

- Does the drawing say the same as the file? Compare numbers, units, order and direction of the arrows.
- Does a chart, a gauge or a heatmap make you believe something false? Look at the scale, the zero and the colors.
- Is missing data noticeable, or does it look like a zero?
- Does the technical case teach what really happens? A retry, a queue and an outage must be correct.
- Does it say it saved, copied or exported when it did not?
- Can private data be guessed from the length, the order or a sum?

### Language: is it understood when reading and writing?

- Can someone new read a `.oak` and tell what it does?
- Are there two ways to say the same thing, or one word with two meanings?
- Does the error message say where the problem is and how to fix it?
- Are the Spanish and English texts simple, and do they sound natural? Does one thing have one name on the whole screen?
- Do `docs/DSL.md` and the examples say what the program does today?

### Scenes: is it understood, and is it pleasant in motion?

- Watch the whole scene without pausing. Did you understand the story the first time?
- Is there enough time to read each text?
- Does the view go to what matters, or does it move for no reason?
- Do too many things happen together? Does something cover what you have to look at?
- Does the end make the result clear?
- Does it look good in light, in dark, on a phone, with reduced motion and in the GIF or the video?

### Use: is it easy to find?

- Start from an empty file with a goal ("show a payment that fails") and without reading the guide. Where did you look
  first? Was it there?
- Count the steps. Is any one extra?
- Does each button do what its name promises?
- Does the screen say what to do when it is empty and when something goes wrong?
- Can you go back without fear?
- Does it look tidy? Look at spacing, alignment and what stands out first.
- Do the same with only the keyboard and then with a finger.

### How to write a finding

A finding is a single thing. Write it like this:

```json
{
  "lens": "truth | language | scenes | use",
  "title": "What happens, in one sentence",
  "severity": "high | medium | low",
  "file": "path of the file where it starts, if you know it",
  "reproduce": "The complete .oak and the steps, or the exact command",
  "expected": "What should have happened",
  "got": "What happened",
  "evidence": "Path of the image or the exact text that was seen",
  "machine": "How npm run review could see it, or why it cannot"
}
```

- `high`: it lies, loses work, shows private data or does not let you finish.
- `medium`: you can finish, but it confuses or takes effort.
- `low`: a detail.
- If it is an opinion, say so: "I think", and give the reason. Do not mix it with a fault.
- If you found nothing, say what you looked at and with which files.

What a machine can see becomes a case. So nobody looks for it by hand again.
