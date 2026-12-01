# DemoBites recorder

**`demobite` is the part of DemoBites that runs on your machine.** It films product demos in a real browser here, on the Demo Agent's word from the app, and it records terminal sessions as demos.

```bash
npx demobite@latest
```

[DemoBites](https://www.demobites.com/) · [npm](https://www.npmjs.com/package/demobite) · [Report an issue](https://github.com/demobites/agentic-recorder/issues)

## Install and connect

The install line in the app's Terminal tab sets the machine up and pairs it with your account in one go. By hand:

```bash
npx demobite@latest     # the first run on a machine: checks and installs everything
demobite login          # link this project to your DemoBites account
demobite on             # start the listener as a login service
```

To connect, open the link printed in your terminal and approve the connection in your browser. You do not paste a password into the terminal.

From then on, bare `demobite` prints the map and whether this machine is connected:

```
demobite v1.50.4 — the DemoBites agentic recorder
  ● Connected as you@company.com (Your Name)
    - name      "your-machine"
    - product   "Your product"
    - server    app.demobites.com
    - listener  login service

Record terminal
  demobite rec              Record this terminal as a demo
  demobite stop             Finish the recording, from here or from any other terminal

Connect
  demobite login            Link this project to your DemoBites account
  demobite logout           Forget this machine's key
  demobite on               Start the listener (a login service: it wakes with the machine)
  demobite off              Stop the listener and remove the login service
  demobite status           What the listener is doing
  demobite logs             The listener's last lines
  demobite mcp              Let your coding agent manage DemoBites
  demobite repo <site>      Where the app's code lives on this machine

Setup
  demobite setup            Check and install everything (Chrome, encoder, skill)
```

## Product demos are filmed from the app

You ask for a demo in DemoBites (Demo Agent). The listener on your machine checks in every few seconds and takes the job: it opens a sign-in window if the flow needs one, plans the take with DemoBites' agent, films it in a real browser on this machine, and delivers it into your library, where it becomes an editable demo. Nothing is started from the command line, and nothing is published by filming.

`demobite on` installs the listener as a login service: it wakes with the machine and restarts if it dies. `demobite status` shows who it is connected as, the product, the server and what it is doing; `demobite logs` prints its last lines.

**In your app's repository.** `demobite repo <site>` binds the folder you run it in to a site: the planner then reads the routes, the navigation and the control labels before it plans, and the files it read are logged in each take.

## Your app login stays local

**You do not hand DemoBites your app password to record a signed-in flow.** When a demo needs a login, the app asks and a browser window opens on your machine; you sign in there, once.

The recorder uses a separate, persistent Chrome profile at `.recorder/profile/`. Your app session is saved there for later takes. It does not automatically inherit the sessions in your everyday Chrome profile.

| Data | Where it goes |
| --- | --- |
| Your app's browser session | Stays in the local recording profile; the standard local workflow does not upload that profile to DemoBites. |
| DemoBites recorder key | Saved in `.recorder/config.json` and used to authenticate recorder requests to DemoBites. This is separate from your app login. |
| Footage and recording metadata | Uploaded to DemoBites for processing, including the storyboard, narration intent, cursor events, and camera targets. |

Recording happens locally. Studio processing and editing use DemoBites online. Anything visible or typed into the recorded flow can appear in the footage or recording metadata, so use suitable demo data. 
Keep `.recorder/` and take directories out of version control. To disconnect this machine, run `demobite logout`.


## Terminal demos

A terminal session can be a demo too. `demobite rec` runs your shell inside a recorder and keeps a tape of what you type and what the terminal draws, with timestamps: bytes, never pixels, and nothing is ever re-executed. ssh, docker, tmux, vim and Claude Code are all one tape. Keystrokes typed at a password prompt are never written.

```bash
demobite rec --title "Set up the CLI"
```

Type `demobite stop` where you are recording to finish (the stop line itself is cut from the tape), or run it from any other terminal; leaving the shell (`exit` or Ctrl-D) finishes it too. The tape stays on your machine until you answer Y to "Send to DemoBites?"; DemoBites then reads it into steps, shows you one page of what to cut, fold or mask, and on your approval synthesizes the demo in its own terminal, with a copy button per command. A kept tape (`.recorder/terminal/<stamp>.json`) can be sent later with `demobite rec --send <tape>`. Sessions stop at 30 minutes. macOS and Linux today; Windows is coming. Without the installer, `npx demobite rec` does the same.


## Management from your coding agent

The package includes a DemoBites management MCP:

```bash
demobite mcp
```

Management access depends on your account and key permissions. [Management documentation](https://www.demobites.com/docs/bites/manage-from-your-agent)

## A few boundaries

- The recorder films **browser workflows** and **terminal sessions**. It does not record native desktop apps or phone screens.
- Some sites block automated browsers. A flow may need a human sign-in or verification step, and some sites may refuse recording.
- Filming does not publish anything. The delivered demo stays in your workspace; publishing is a separate action in the app.

## Repository

| Directory | Purpose |
| --- | --- |
| `launcher/` | The CLI: the map, the listener, the connection commands, MCP registration. |
| `skill/scripts/` | The camera: planning, sign-in, filming, upload. |
| `scripts/` | The terminal recorder (`rec`), the browser recording, trimming and timing calibration. |

The same package is published under three names, `demobite`, `agentic-recorder` and `demobites`, always at the same version. For publishing instructions, see [RELEASING.md](RELEASING.md).

Found something confusing? [Open an issue](https://github.com/demobites/agentic-recorder/issues). Include your operating system and recorder version. Remove keys, cookies, and private app data from logs or recordings before attaching them.

## License

The code in this repository is [MIT licensed](LICENSE). The hosted DemoBites Studio is a separate service; its source is not included here.

Built and maintained by [DemoBites](https://www.demobites.com/).
