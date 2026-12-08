# Interactive mode

`supernsh-icon-generator` with no command, in a terminal, opens a full-screen editor for one app's `icon-generator.json`. So does `-i`, `--interactive` or the command `interactive`. Without a terminal (stdin or stdout not a TTY, or `TERM=dumb`) nothing waits: no command prints the usage and exits 2, and `-i` exits 2 with "interactive mode needs a terminal". Scripts and CI keep calling `init`, `generate` and `check`.

```sh
supernsh-icon-generator                      # in the app directory, or anywhere below a repository of apps
supernsh-icon-generator -i --cwd native      # start from another directory
supernsh-icon-generator -i --config path/to/icon-generator.json
supernsh-icon-generator -i --graphics blocks # force half-block pictures
```

The terminal needs at least 60x20 cells. A larger terminal makes the preview larger.

## Finding the app

The commands do not search; interactive mode does:

1. `--config <file>`: that file's directory is the app; no search.
2. Otherwise the nearest directory at or above the start (`--cwd` or the current directory) holding `nsh.json` or `icon-generator.json`.
3. Otherwise a list of the directories up to 3 levels below holding `nsh.json` (skipping `node_modules`, `dist`, `build`, `target` and hidden directories, and stopping after 2,000 directories), plus "Other directory...", where you type a path with Tab completion.

The pickers show the equivalent command, `supernsh-icon-generator generate --cwd <dir>`, and Save's summary repeats it, adding `--config <file>` when the config has another name.

With no `icon-generator.json` yet, a short screen asks for the source, the background (required: a white plate under the default white mark is a blank icon) and the mark colour, the same choices as `init`. A PNG `"icon"` in `nsh.json` is offered as the source with its own colours. Nothing is written until Save.

A config that does not parse opens a screen with `parseConfig`'s messages: `r` reads the file again, `n` starts a new config (the file is replaced only on Save), `q` quits.

## The screen

A header (the config path, `modified`/`saved`/`new`, and `check:` with the result of `check` on the files on disk), the settings on the left, the preview on the right, the problems under them and a row of keys at the bottom.

The settings, in order:

| Row | Keys |
|---|---|
| Source | Enter edits the path; Tab completes it (directories, `.svg`, `.png`). The file is loaded and measured before the config takes it; a path that fails keeps the field open, with the error in the preview pane. |
| Background | ←/→ or Enter: solid, linear, radial |
| colour / stop N | Enter edits the hex; `1`..`8` pick a preset |
| angle (linear), radius and centre (radial) | ←/→ steps; Enter types a value; Del resets |
| Mark colour | ←/→ cycles white, black and a tint that stands out on the background; Space toggles `original`; Enter edits the hex; Del resets to white |
| Size, Offset x, Offset y | every platform's mark; ←/→ steps (0.01 and 0.005), Shift ten steps; Del goes back to each platform's default |
| one row per platform | `[x]` managed; Space toggles; Enter opens its rows (size, offset, and for Windows and Linux shape, inset and radius); Del removes the platform's overrides. A value marked `*` is set for that platform. A per-platform background or mark colour already in the file is shown and kept, not edited. |
| Out, nsh.json | read-only; edit the file to change them |

Values are clamped to the ranges in [config.md](config.md), so a control never makes the config invalid.

The preview draws the scenes the demo draws (Android masks and themed icons, the iOS and iPad home screens, macOS docks, Windows taskbar and Start, a Linux dash, web tabs and installs, notifications) for the managed platforms. Moving into a platform's rows shows that platform's first scene; `[` and `]` pick another and keep it. `w` switches the wallpaper between light and dark; `a` cycles four accent colours used by the themed and plate scenes.

The problems are the rules `generate` reports, predicted from the config before rendering (safe zones from the measured mark), with their ids. `p` opens the full list; there `i` ignores a warning or brings it back (it edits `"ignore"`), and Enter shows the scene of the problem's platform.

## Keys

| Key | Does |
|---|---|
| Tab, ↓ / Shift+Tab, ↑ | next / previous row |
| PgUp, PgDn, Home, End | page, first, last |
| ←, →, `-`, `+` | one step; Shift+←/→ ten steps |
| Enter | edit text, next choice, open or close a platform |
| Space | toggle |
| Del, Backspace | back to the inherited or default value |
| `1`..`8` | background preset, on a colour row |
| `[`, `]` | previous / next scene |
| `w` | light / dark wallpaper |
| `a` | next accent |
| `p` | problems list; `i` there ignores a warning |
| `s`, Ctrl+S | Save |
| `q` | quit; asks when there are unsaved changes (`s` save and quit, `d` discard, Esc stay) |
| Ctrl+C | cancels a text field or closes a dialog, else as `q`; in the quit dialog, discards and quits. A second Ctrl+C within a second ends the program at once, whatever is open, discarding unsaved changes (stderr says so). |
| `?` | help |

In a text field: Enter keeps, Esc cancels, ←/→, Home/End (Ctrl+A/Ctrl+E), Backspace, Del, Ctrl+U clears, Tab completes a path, paste works. No key uses Alt.

## Save

Save shows what changes in `icon-generator.json`, the files `generate` will write and the errors that will remain. Enter writes the config (only when it changed: Save with no changes regenerates the icons and leaves the file byte for byte, BOM included) and runs `generate`'s own code with the same files, lock, `nsh.json` patch, problems and exit code as `supernsh-icon-generator generate --cwd <dir>`. Its output is shown as the command prints it. If the config could not be written, nothing else runs and the changes stay unsaved. If `nsh.json` is missing, Save says so and writes nothing.

Exit codes: 0 after a quit, saved or not; 130 after two Ctrl+C; 2 when interactive mode could not start; 130, 143 or 129 after SIGINT, SIGTERM or SIGHUP from outside, and 149 after Ctrl+Break on Windows. The terminal is restored on every path (normal screen, cursor, echo).

## Pictures

| Terminal | Picture |
|---|---|
| kitty, Ghostty, Konsole | kitty graphics protocol (detected by its reply to a query) |
| iTerm2, WezTerm | iTerm2 inline images (`TERM_PROGRAM`, `LC_TERMINAL`) |
| VS Code with `terminal.integrated.enableImages` | iTerm2 inline images |
| everything else, and tmux, screen, Zellij | half-block characters (`▀`), truecolor where `COLORTERM` says so or on Windows, else 256 colours |

The probe is one query written at start, answered within 500 ms. `--graphics auto|kitty|iterm2|blocks` overrides it.

## Windows

Windows 10 1809 or later, or Windows Terminal: interactive mode needs a console that accepts VT input. Neither Windows Terminal nor conhost shows images, so they get half-blocks. A resize is picked up within a quarter of a second, by polling the window size. Paths may use `\` or `/`; the config stores `/`.
